import type { Fetch } from "../api.ts";
import type { CircuitName } from "../issuers.ts";
import { CIRCUITS, fetchChecked } from "./artifacts.ts";
import type { ProofRequest } from "./proof-worker.ts";
import type { ProofResult, Prover, ThreadMode } from "./prover.ts";
import { REACTOR_PATH } from "./wasm.ts";
import type { WitnessRequest } from "./witness-worker.ts";
import { workerCall, workerSession } from "./worker-call.ts";

interface EngineOptions {
  fetch: Fetch;
  dataOrigin: string;
  onTiming?: (step: string, ms: number) => void;
}

let reactor: Promise<WebAssembly.Module> | undefined;

/** Only the compiled module is shared. Each job gets its own linear memory. */
export function reactorModule(fetch: Fetch): Promise<WebAssembly.Module> {
  reactor ??= WebAssembly.compileStreaming(fetch(REACTOR_PATH)).catch((error) => {
    reactor = undefined;
    throw error;
  });
  return reactor;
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

  async loadKey(name: CircuitName, signal: AbortSignal): Promise<void> {
    const module = await reactorModule(this.opts.fetch);
    const worker = workerSession(
      () => new Worker(new URL("./proof-worker.ts", import.meta.url), { type: "module" }),
      signal,
    );
    try {
      await this.time("key", worker.call<null>({ prepare: { name, module, dataOrigin: this.opts.dataOrigin } } satisfies ProofRequest));
      this.keys.set(signal, { name, worker });
    } catch (error) {
      worker.close();
      throw error;
    }
  }

  async prove(name: CircuitName, inputs: Record<string, unknown>, expected: bigint[], signal: AbortSignal): Promise<ProofResult> {
    const prepared = this.keys.get(signal);
    if (!prepared || prepared.name !== name) throw new Error("proving key not ready");
    this.keys.delete(signal);
    const { worker } = prepared;
    let witness: Uint8Array<ArrayBuffer> | undefined;
    try {
      const wasm = await this.circuit(name);
      witness = await this.time("witness", workerCall<Uint8Array<ArrayBuffer>>(
        () => new Worker(new URL("./witness-worker.ts", import.meta.url), { type: "module" }),
        { wasm, inputs } satisfies WitnessRequest, [], signal,
      ));
      // The witness worker is gone before Spartan2 allocates its working memory.
      const proof = await this.time("prove", worker.call<Uint8Array>(
        { prove: { witness, expected } } satisfies ProofRequest, [witness.buffer],
      ));
      // WASM compares the witness's public wires before it proves.
      return { proof, publicInputs: expected };
    } finally {
      worker.close();
      if (witness?.byteLength) witness.fill(0);
    }
  }

}

/** The page uses one engine for its checked circuit assets. */
export function proofEngine(opts: EngineOptions): Prover {
  return new Engine(opts);
}
