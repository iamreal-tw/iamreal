// A verifier of verifier/spartan-verify-stream with one key, and in one fixed
// word why there is none or it gave no verdict. The rules that keep a wrong
// key or a broken instance from ever answering are that package's
// (wasm/verifier.mjs); here every way it can fail becomes a `Fault`, so that
// none is taken for "invalid".
import { type Verifier, openVerifier as openStream } from "../../verifier/spartan-verify-stream/wasm/verifier.mjs";

/** `key_stream`: the key's file could not be read. `key_rejected`: it is not the pinned key.
 * `key_fault`: the key could not be read while verifying. `wasm_trap`: the module aborted. */
export type FaultReason = "key_stream" | "key_rejected" | "key_fault" | "wasm_trap" | "out_of_memory";

export class Fault extends Error {
  readonly reason: FaultReason;
  constructor(reason: FaultReason) {
    super(reason);
    this.reason = reason;
  }
}

export interface KeyVerifier {
  /** Whether the proof verifies for the public inputs. Throws a `Fault` if there is no verdict, now and ever after. */
  verify(proof: Uint8Array, publicInputs: Uint8Array): boolean;
}

function reasonOf(error: unknown, otherwise: FaultReason): FaultReason {
  if (error instanceof Fault) return error.reason;
  // A RangeError is a stack overflow inside the module.
  if (error instanceof WebAssembly.RuntimeError || error instanceof RangeError) return "wasm_trap";
  return error instanceof Error && error.message.startsWith("out of memory") ? "out_of_memory" : otherwise;
}

async function* pieces(file: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array> {
  try {
    yield* file;
  } catch {
    throw new Fault("key_stream");
  }
}

/** Reads the key `circuit` (the published key's SHA-256, 64 hex digits) from `file` into a new instance of the module. `open` is for the tests. */
export async function openVerifier(module: WebAssembly.Module, circuit: string, file: AsyncIterable<Uint8Array>, open: (...args: Parameters<typeof openStream>) => Promise<Verifier> = openStream): Promise<KeyVerifier> {
  const verifier = await open(module, circuit, pieces(file)).catch((error: unknown) => {
    throw new Fault(reasonOf(error, "key_rejected"));
  });
  return {
    verify(proof, publicInputs) {
      let verdict: string;
      try {
        verdict = verifier.verify(proof, publicInputs);
      } catch (error) {
        // Without a cause the module did not abort: it had no memory for the proof.
        throw new Fault(reasonOf((error as Error).cause ?? error, "key_fault"));
      }
      if (verdict !== "valid" && verdict !== "invalid") throw new Fault("key_fault");
      return verdict === "valid";
    },
  };
}
