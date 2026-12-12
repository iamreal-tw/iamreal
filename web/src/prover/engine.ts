import { bigintOfBytes } from "iamreal-protocol/bytes.ts";
import type { Fetch } from "../api.ts";
import type { CircuitName } from "../issuers.ts";
import { ArtifactError, CIRCUITS, fetchChecked } from "./artifacts.ts";
import type { KeyCache, ProofRequest } from "./proof-worker.ts";
import type { KeyDownloadProgress, ProofResult, Prover, ThreadMode } from "./prover.ts";
import { copyInto, REACTOR_PATH, startReactor } from "./wasm.ts";
import type { WitnessRequest } from "./witness-worker.ts";
import { workerCall, workerSession } from "./worker-call.ts";

interface EngineOptions {
  fetch: Fetch;
  dataOrigin: string;
  onTiming?: (step: string, ms: number) => void;
}

let reactor: Promise<WebAssembly.Module> | undefined;
declare const __REACTOR_SHA256__: string;

/** Only the compiled module is shared. Each job gets its own linear memory. */
export function reactorModule(fetch: Fetch): Promise<WebAssembly.Module> {
  reactor ??= fetchChecked(fetch, REACTOR_PATH, __REACTOR_SHA256__)
    .then((bytes) => WebAssembly.compile(bytes as BufferSource))
    .catch((error) => {
      reactor = undefined;
      throw error;
    });
  return reactor;
}

async function proofPublicInputs(module: WebAssembly.Module, proof: Uint8Array, name: CircuitName): Promise<bigint[]> {
  const { proofLength, publicInputCount } = CIRCUITS[name];
  if (proof.length !== proofLength) return [];
  // Use a fresh instance after closing the proving worker. The page reads
  // the bytes it will send, without trusting side data from the worker.
  const reactor = await startReactor(module);
  const input = copyInto(reactor, proof);
  const out = reactor.alloc(publicInputCount * 32) >>> 0;
  if (!reactor.proof_public_inputs(input, proof.length, out, publicInputCount)) return [];
  const bytes = new Uint8Array(reactor.memory.buffer, out, publicInputCount * 32);
  return Array.from({ length: publicInputCount }, (_, i) => bigintOfBytes(bytes.subarray(i * 32, (i + 1) * 32)));
}

class Engine implements Prover {
  private readonly opts: EngineOptions;
  private readonly keys = new WeakMap<AbortSignal, { name: CircuitName; worker: ReturnType<typeof workerSession> }>();
  private readonly circuits = new Map<CircuitName, Promise<Uint8Array>>();

  constructor(opts: EngineOptions) {
    this.opts = opts;
  }

  private async time<T>(step: string, promise: Promise<T>): Promise<T> {
    const start = performance.now();
    const result = await promise;
    this.opts.onTiming?.(step, performance.now() - start);
    return result;
  }

  async ready(): Promise<ThreadMode> {
    await reactorModule(this.opts.fetch);
    return { threads: 1 };
  }

  private circuit(name: CircuitName): Promise<Uint8Array> {
    let wasm = this.circuits.get(name);
    if (!wasm) {
      const { path, sha256 } = CIRCUITS[name];
      wasm = this.time(`circuit_${name}`, fetchChecked(this.opts.fetch, path, sha256)).catch((error) => {
        this.circuits.delete(name);
        throw error;
      });
      this.circuits.set(name, wasm);
    }
    return wasm;
  }

  async preloadCircuit(name: CircuitName): Promise<void> {
    await this.circuit(name);
  }

  async loadKey(name: CircuitName, signal: AbortSignal, onDownload?: (progress: KeyDownloadProgress) => void): Promise<void> {
    const module = await reactorModule(this.opts.fetch);
    const prepare = async (cache: KeyCache) => {
      const worker = workerSession(
        () => new Worker(new URL("./proof-worker.ts", import.meta.url), { type: "module" }),
        signal,
      );
      try {
        const request: ProofRequest = { prepare: { name, module, dataOrigin: this.opts.dataOrigin, cache } };
        await worker.call<null, KeyDownloadProgress>(request, [], (progress) => onDownload?.(progress));
        return worker;
      } catch (error) {
        worker.close();
        throw error;
      }
    };
    const worker = await this.time("key", prepare("default").catch((error: unknown) => {
      if (!(error instanceof ArtifactError) || !error.integrity) throw error;
      // Retry once in a fresh worker, after releasing the rejected key's memory.
      signal.throwIfAborted();
      onDownload?.({ received: 0, total: null });
      return prepare("reload");
    }));
    this.keys.set(signal, { name, worker });
  }

  async prove(name: CircuitName, inputs: Record<string, unknown>, expected: bigint[], signal: AbortSignal, onWitnessReady?: () => void): Promise<ProofResult> {
    const prepared = this.keys.get(signal);
    if (!prepared || prepared.name !== name) throw new Error("proving key not ready");
    this.keys.delete(signal);
    const { worker } = prepared;
    let witness: Uint8Array<ArrayBuffer> | undefined;
    let proof: Uint8Array;
    try {
      const wasm = await this.circuit(name);
      witness = await this.time("witness", workerCall<Uint8Array<ArrayBuffer>>(
        () => new Worker(new URL("./witness-worker.ts", import.meta.url), { type: "module" }),
        { wasm, inputs } satisfies WitnessRequest, [], signal,
      ));
      // The witness worker is gone before Spartan2 allocates its working memory.
      signal.throwIfAborted();
      onWitnessReady?.();
      proof = await this.time("prove", worker.call<Uint8Array>(
        { prove: { witness, expected } } satisfies ProofRequest, [witness.buffer],
      ));
    } finally {
      worker.close();
      if (witness?.byteLength) witness.fill(0);
    }
    signal.throwIfAborted();
    const module = await reactorModule(this.opts.fetch);
    signal.throwIfAborted();
    return { proof, publicInputs: await proofPublicInputs(module, proof, name) };
  }

}

/** The page uses one engine for its checked circuit assets. */
export function proofEngine(opts: EngineOptions): Prover {
  return new Engine(opts);
}
