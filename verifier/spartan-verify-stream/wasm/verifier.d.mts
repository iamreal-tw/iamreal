/** The verifier gave no verdict and must not be used again. `cause` is what happened. */
export class VerifierFault extends Error {}

export interface Verifier {
  readonly memoryBytes: number;
  verify(proof: Uint8Array, inputs: Uint8Array): "valid" | "invalid";
}

type Key = Uint8Array | Iterable<Uint8Array> | AsyncIterable<Uint8Array>;

export function openVerifier(module: WebAssembly.Module, circuit: string, key: Key): Promise<Verifier>;

export function openForTests(module: WebAssembly.Module, circuit: string, key: Key, entry?: string): Promise<{ verifier: Verifier; entries: WebAssembly.Exports }>;
