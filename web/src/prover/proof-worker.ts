import { bytesOfHex, concatBytes } from "iamreal-protocol/bytes.ts";
import { fieldBytes } from "iamreal-protocol/field.ts";
import { dataOriginFetch, FILE_TIMEOUT_MS } from "../api.ts";
import type { CircuitName } from "../issuers.ts";
import { ArtifactError, CIRCUITS, provingKeyPath } from "./artifacts.ts";
import type { KeyDownloadProgress } from "./prover.ts";
import { copyInto, type Reactor, startReactor } from "./wasm.ts";
import type { Reply } from "./worker-call.ts";

/**
 * About how long the worker reads the key before it returns to its event
 * loop. Chunks that are ready are read one after another as microtasks, and
 * nothing else runs meanwhile, not even the worker's own shutdown. When the
 * page is left or terminates the worker, Chrome waits 2 seconds, then
 * interrupts the script, and Chrome 158 sometimes crashes the tab when it
 * does (#2133).
 */
const READ_SLICE_MS = 50;

const turns = new MessageChannel();
/** One turn of the event loop. A message, not a timer: Chrome holds a timer about 200 ms while the tab is in the background. */
function eventLoopTurn(): Promise<void> {
  return new Promise((resolve) => {
    turns.port1.onmessage = () => resolve();
    turns.port2.postMessage(null);
  });
}

export type KeyCache = "default" | "reload";

export type ProofRequest =
  | { prepare: { name: CircuitName; module: WebAssembly.Module; dataOrigin: string; cache: KeyCache } }
  | { prove: { witness: Uint8Array<ArrayBuffer>; expected: bigint[] } };

let prepared: { name: CircuitName; reactor: Reactor } | undefined;

async function downloadKey(reactor: Reactor, name: CircuitName, origin: string, cache: KeyCache): Promise<void> {
  const path = provingKeyPath(name);
  const { keyBytes } = CIRCUITS[name];
  try {
    const report = (progress: KeyDownloadProgress): void => self.postMessage({ progress });
    const response = await dataOriginFetch(origin, { cache })(path, { method: "GET", signal: AbortSignal.timeout(FILE_TIMEOUT_MS) });
    if (!response.ok || !response.body) throw new Error("missing key");
    const length = Number(response.headers.get("Content-Length"));
    const encoding = response.headers.get("Content-Encoding");
    // Fetch decodes a transport encoding before handing us the bytes.
    let total = (!encoding || encoding === "identity") && Number.isSafeInteger(length) && length > 0 ? length : null;
    let receivedBytes = 0;
    let lastReported = 0;
    report({ received: 0, total });
    const compressed = response.body.pipeThrough(new TransformStream<Uint8Array<ArrayBuffer>, BufferSource>({
      transform(chunk, controller) {
        receivedBytes += chunk.byteLength;
        if (total !== null && receivedBytes > total) total = null;
        if (receivedBytes - lastReported >= 1_000_000) {
          lastReported = receivedBytes;
          report({ received: receivedBytes, total });
        }
        controller.enqueue(chunk);
      },
      flush() {
        report({ received: receivedBytes, total: total === receivedBytes ? total : null });
      },
    }));
    const reader = compressed.pipeThrough(new DecompressionStream("gzip")).getReader();
    try {
      const key = reactor.key_alloc(keyBytes) >>> 0;
      let received = 0;
      let sliceStart = performance.now();
      for (;;) {
        if (performance.now() - sliceStart > READ_SLICE_MS) {
          await eventLoopTurn();
          sliceStart = performance.now();
        }
        const { value, done } = await reader.read();
        if (done) break;
        if (value.length > keyBytes - received) throw new ArtifactError(path, "oversized key", true);
        new Uint8Array(reactor.memory.buffer, key + received, value.length).set(value);
        if (!reactor.key_update(value.length)) throw new Error("could not hash key chunk");
        received += value.length;
        // Tree workers are live during this download. Release each decompressed
        // buffer as soon as WASM has consumed it, where transfer is available.
        const buffer = value.buffer;
        if ("transfer" in buffer && typeof buffer.transfer === "function") buffer.transfer(0);
      }
      if (received !== keyBytes) throw new ArtifactError(path, "truncated key", true);
      const digest = copyInto(reactor, bytesOfHex(CIRCUITS[name].keySha256));
      if (!reactor.key_check(digest)) throw new ArtifactError(path, "proving key digest differs", true);
    } finally {
      void reader.cancel().catch(() => {});
    }
  } catch (error) {
    if (error instanceof ArtifactError) throw error;
    throw new ArtifactError(path, "could not load proving key");
  }
}

self.onmessage = async ({ data }: MessageEvent<ProofRequest>) => {
  const send = (reply: Reply<Uint8Array | null>, transfer: Transferable[] = []) => self.postMessage(reply, { transfer });
  if ("prepare" in data) {
    const { name, module, dataOrigin, cache } = data.prepare;
    try {
      const reactor = await startReactor(module);
      await downloadKey(reactor, name, dataOrigin, cache);
      prepared = { name, reactor };
      send({ result: null });
    } catch (error) {
      send(error instanceof ArtifactError ? { error: true, artifact: error.path, ...(error.integrity && { integrity: true }) } : { error: true });
    }
    return;
  }

  const { witness, expected } = data.prove;
  try {
    if (!prepared) throw new Error("key not ready");
    const { name, reactor } = prepared;
    prepared = undefined;
    const circuit = CIRCUITS[name];
    if (witness.length % 32 || expected.length !== circuit.publicInputCount) throw new Error("incomplete assignment");
    const assignment = copyInto(reactor, witness);
    witness.fill(0);
    const publicInputs = copyInto(reactor, concatBytes(...expected.map(fieldBytes)));
    const proofPtr = reactor.prove_checked(circuit.bits, assignment, witness.length / 32, publicInputs, expected.length) >>> 0;
    if (!proofPtr) throw new Error("prover rejected assignment");
    const proof = new Uint8Array(reactor.memory.buffer, proofPtr, circuit.proofLength).slice();
    send({ result: proof }, [proof.buffer]);
  } catch {
    send({ error: true });
  } finally {
    witness.fill(0);
  }
};
