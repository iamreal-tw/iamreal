// The WebAssembly build of verifier/spartan-verify-stream, as an object that
// verifies proofs with one key. The module checks the key itself (its length
// and SHA-256, on the bytes it goes on to read) and gives no verifier for any
// other: so there is no `KeyVerifier` without the pinned key in its memory.
//
// Whatever is not one of the module's two verdicts is a `VerifierFault`, never
// "invalid": the key could not be read, or the module aborted, and nothing is
// known about the proof. The memory is not to be trusted then, so the object
// answers nothing afterwards.

/** A fixed word for the log. */
export type FaultReason = "wasm_start" | "wasm_trap" | "out_of_memory" | "key_unknown" | "key_stream" | "key_length" | "key_rejected" | "key_fault";

export class VerifierFault extends Error {
  readonly reason: FaultReason;
  constructor(reason: FaultReason) {
    super(reason);
    this.reason = reason;
  }
}

/** The module's functions. Pointers and lengths are bytes of its memory. */
interface Exports {
  readonly memory: WebAssembly.Memory;
  /** 0 if there is no memory. */
  sv_alloc(length: number): number;
  sv_free(pointer: number, length: number): void;
  /** The length of the key file of the circuit (32 bytes, the published key's SHA-256), or 0 if there is none. */
  sv_key_len(circuit: number): number;
  /** Takes the key's memory, whatever comes of it. 0 if it is not the circuit's key. */
  sv_key_open(circuit: number, key: number, length: number): number;
  /** 1 valid, 0 invalid. Anything else: the key could not be read. */
  sv_verify(verifier: number, proof: number, proofLength: number, inputs: number, inputsLength: number): number;
}

export interface KeyVerifier {
  /** Whether the proof verifies for the public inputs. Throws a `VerifierFault` if there is no verdict, now and ever after. */
  verify(proof: Uint8Array, publicInputs: Uint8Array): boolean;
}

/** The few WASI functions Rust's standard library asks for. A module that imports any other does not start. */
function wasi(memory: () => WebAssembly.Memory): Record<string, (...args: never[]) => number> {
  const view = () => new DataView(memory().buffer);
  return {
    clock_time_get(_id: number, _precision: bigint, out: number) {
      view().setBigUint64(out, BigInt(Date.now()) * 1_000_000n, true);
      return 0;
    },
    random_get(pointer: number, length: number) {
      crypto.getRandomValues(new Uint8Array(memory().buffer, pointer, length));
      return 0;
    },
    environ_sizes_get(count: number, size: number) {
      view().setUint32(count, 0, true);
      view().setUint32(size, 0, true);
      return 0;
    },
    environ_get: () => 0,
    // What a panic prints goes nowhere: it may hold parts of a proof.
    fd_write(_fd: number, vectors: number, count: number, written: number) {
      let total = 0;
      for (let i = 0; i < count; i++) total += view().getUint32(vectors + i * 8 + 4, true);
      view().setUint32(written, total, true);
      return 0;
    },
    proc_exit() {
      throw new VerifierFault("wasm_trap");
    },
    sched_yield: () => 0,
  };
}

/** Runs one of the module's functions. Whatever it throws, a stack overflow included, ends the instance. */
function run<T>(work: () => T): T {
  try {
    return work();
  } catch {
    throw new VerifierFault("wasm_trap");
  }
}

/** Reads the key `circuit` (the published key's SHA-256, 64 hex digits) from `file` into a new instance of the module. */
export async function openVerifier(module: WebAssembly.Module, circuit: string, file: ReadableStream<Uint8Array>): Promise<KeyVerifier> {
  let x: Exports;
  try {
    const instance: WebAssembly.Instance = await WebAssembly.instantiate(module, { wasi_snapshot_preview1: wasi(() => x.memory) });
    x = instance.exports as unknown as Exports;
  } catch {
    throw new VerifierFault("wasm_start");
  }
  // A view made before the memory grew has no bytes any more, so each use makes its own.
  const bytes = (pointer: number, length: number) => new Uint8Array(x.memory.buffer, pointer, length);
  const alloc = (length: number): number => {
    const pointer = run(() => x.sv_alloc(length));
    if (pointer === 0) throw new VerifierFault("out_of_memory");
    return pointer;
  };

  const name = alloc(32);
  bytes(name, 32).set(Uint8Array.from(circuit.match(/../g)!, (byte) => Number.parseInt(byte, 16)));
  const length = run(() => x.sv_key_len(name));
  if (length === 0) throw new VerifierFault("key_unknown");
  const key = alloc(length);
  let at = 0;
  const reader = file.getReader();
  for (;;) {
    const { done, value } = await reader.read().catch(() => { throw new VerifierFault("key_stream"); });
    if (done) break;
    if (value.length > length - at) {
      void reader.cancel().catch(() => {});
      throw new VerifierFault("key_length");
    }
    bytes(key + at, value.length).set(value);
    at += value.length;
  }
  if (at !== length) throw new VerifierFault("key_length");
  const verifier = run(() => x.sv_key_open(name, key, length));
  if (verifier === 0) throw new VerifierFault("key_rejected");

  let fault: VerifierFault | undefined;
  return {
    verify(proof, publicInputs) {
      if (fault !== undefined) throw fault;
      try {
        const size = proof.length + publicInputs.length;
        const input = alloc(size);
        bytes(input, size).set(proof);
        bytes(input + proof.length, publicInputs.length).set(publicInputs);
        const verdict = run(() => x.sv_verify(verifier, input, proof.length, input + proof.length, publicInputs.length));
        if (verdict !== 0 && verdict !== 1) throw new VerifierFault("key_fault");
        run(() => x.sv_free(input, size));
        return verdict === 1;
      } catch (error) {
        throw fault = error instanceof VerifierFault ? error : new VerifierFault("wasm_trap");
      }
    },
  };
}
