// The files of the proof verifier that are uploaded with the Worker, as
// modules: scripts/verifier-modules.ts makes them in generated/verifier/,
// which is not in the repository, and the check of a deploy build runs them
// (scripts/deploy-build-checks.ts, `checkVerifierModules`). The rest of src/
// imports this as `#verifier-modules` (package.json, "imports"). Most builds
// of the tests have test-build/no-verifier-modules.ts in its place, because
// making the files takes the rebuilt verification keys.
import wasm from "../generated/verifier/spartan_verify_stream.wasm";
import g2 from "../generated/verifier/0831e66d3a9f7dc9f553648a8659349a8caaf9a019bbb5a0fbb54fc650d4a9b1.irvk.gz.bin";
import g3 from "../generated/verifier/fa82b2729940f12b6a59c5029260243e41bf76dc381a89f1be6c84da0a07fd35.irvk.gz.bin";
import g2Proof from "../generated/verifier/g2-valid.proof.bin";
import g2Inputs from "../generated/verifier/g2-public-inputs.bin";
import g3Proof from "../generated/verifier/g3-valid.proof.bin";
import g3Inputs from "../generated/verifier/g3-public-inputs.bin";

export const WASM: WebAssembly.Module | null = wasm;

/** By the SHA-256 of the published key: the same key in its compact form, gzipped. */
export const KEYS: Readonly<Record<string, ArrayBuffer>> = {
  "0831e66d3a9f7dc9f553648a8659349a8caaf9a019bbb5a0fbb54fc650d4a9b1": g2,
  "fa82b2729940f12b6a59c5029260243e41bf76dc381a89f1be6c84da0a07fd35": g3,
};

/** A valid proof of a test card for each circuit (spec/vectors/spartan-verify/), for verifier-check.ts. */
export const VALID_PROOFS: Readonly<Record<string, { readonly proof: ArrayBuffer; readonly publicInputs: ArrayBuffer }>> = {
  card_proof_rs2048: { proof: g2Proof, publicInputs: g2Inputs },
  card_proof_rs4096: { proof: g3Proof, publicInputs: g3Inputs },
};
