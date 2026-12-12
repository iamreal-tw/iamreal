import { sameOriginFetch } from "../../src/api.ts";
import type { CircuitName } from "../../src/issuers.ts";
import { CIRCUITS, fetchChecked } from "../../src/prover/artifacts.ts";
import { reactorModule } from "../../src/prover/engine.ts";
import type { ProofRequest } from "../../src/prover/proof-worker.ts";
import type { WitnessRequest } from "../../src/prover/witness-worker.ts";
import { workerCall, workerSession } from "../../src/prover/worker-call.ts";

async function proveFakeCardWitnessTwice(name: CircuitName, inputs: Record<string, unknown>, fields: string[]) {
  const signal = AbortSignal.timeout(180_000);
  const circuit = CIRCUITS[name];
  const module = await reactorModule(sameOriginFetch);
  const wasm = await fetchChecked(sameOriginFetch, circuit.path, circuit.sha256);
  const witness = await workerCall<Uint8Array<ArrayBuffer>>(
    () => new Worker(new URL("../../src/prover/witness-worker.ts", import.meta.url), { type: "module" }),
    { wasm, inputs } satisfies WitnessRequest, [], signal,
  );
  const expected = fields.map(field => BigInt(`0x${field}`));
  const prove = async () => {
    // Each prepare instantiates the release module in its own proof worker.
    const worker = workerSession(
      () => new Worker(new URL("../../src/prover/proof-worker.ts", import.meta.url), { type: "module" }),
      signal,
    );
    try {
      const prepare: ProofRequest = { prepare: { name, module, dataOrigin: "", cache: "default" } };
      await worker.call<null>(prepare, [], () => {});
      // Transfer a copy because the real worker consumes and wipes its witness.
      const copy = witness.slice();
      const request: ProofRequest = { prove: { witness: copy, expected } };
      return await worker.call<Uint8Array>(request, [copy.buffer]);
    } finally {
      worker.close();
    }
  };
  // Keep the two large WASM heaps from being live at the same time.
  const first = await prove();
  const second = await prove();
  return [Array.from(first), Array.from(second)];
}

Object.assign(window, { proveFakeCardWitnessTwice });
