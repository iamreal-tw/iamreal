/** The verifier gave no verdict and must not be used again. `cause` is what happened. */
export class VerifierFault extends Error {}

export interface Verifier {
  readonly exports: WebAssembly.Exports;
  verify(proof: Uint8Array, inputs: Uint8Array): "valid" | "invalid";
}

export function openVerifier(
  module: WebAssembly.Module,
  circuit: string,
  key: Uint8Array | Iterable<Uint8Array> | AsyncIterable<Uint8Array>,
  entry?: string,
): Promise<Verifier>;
