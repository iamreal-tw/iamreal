// The files of the proof verifier, and the wasm that builds the CRLs' trees, that are uploaded with the Worker, as
// modules: scripts/verifier-modules.ts makes them in generated/verifier/,
// which is not in the repository, and the check of a deploy build runs them
// (scripts/deploy-build-checks.ts, `checkVerifierModules`). The rest of src/
// imports this as `#verifier-modules` (package.json, "imports"). Most builds
// of the tests have no-verifier-modules.ts in its place, because
// making the files takes the rebuilt verification keys.
import wasm from "../generated/verifier/spartan_verify_stream.wasm";
import treeWasm from "../generated/verifier/crl_tree_step.wasm";
import g2 from "../generated/verifier/0831e66d3a9f7dc9f553648a8659349a8caaf9a019bbb5a0fbb54fc650d4a9b1.irvk.gz.bin";
import g3 from "../generated/verifier/fa82b2729940f12b6a59c5029260243e41bf76dc381a89f1be6c84da0a07fd35.irvk.gz.bin";
import g2v2 from "../generated/verifier/c2327a0a2c7f809a0a9bbb86b9b85a85562f402e9f2daa21d285ea7d5bbcdc46.irvk.gz.bin";
import g3v2 from "../generated/verifier/dd276c343353ae942b78e34f468cf2cc2a037991d15f71476109e53e8a61306a.irvk.gz.bin";
import g2Proof from "../generated/verifier/g2-valid.proof.bin";
import g2Inputs from "../generated/verifier/g2-public-inputs.bin";
import g3Proof from "../generated/verifier/g3-valid.proof.bin";
import g3Inputs from "../generated/verifier/g3-public-inputs.bin";
import g2v2Proof from "../generated/verifier/g2v2-valid.proof.bin";
import g2v2Inputs from "../generated/verifier/g2v2-public-inputs.bin";
import g3v2Proof from "../generated/verifier/g3v2-valid.proof.bin";
import g3v2Inputs from "../generated/verifier/g3v2-public-inputs.bin";

export const WASM: WebAssembly.Module | null = wasm;

/** device-core/checks/examples/crl-tree-step.rs, for crl-tree-wasm.ts. */
export const TREE_WASM: WebAssembly.Module | null = treeWasm;

/** By the SHA-256 of the published key: the same key in its compact form, gzipped. */
export const KEYS: Readonly<Record<string, ArrayBuffer>> = {
  "0831e66d3a9f7dc9f553648a8659349a8caaf9a019bbb5a0fbb54fc650d4a9b1": g2,
  "fa82b2729940f12b6a59c5029260243e41bf76dc381a89f1be6c84da0a07fd35": g3,
  "c2327a0a2c7f809a0a9bbb86b9b85a85562f402e9f2daa21d285ea7d5bbcdc46": g2v2,
  "dd276c343353ae942b78e34f468cf2cc2a037991d15f71476109e53e8a61306a": g3v2,
};

/** A valid proof of a test card for each circuit (spec/vectors/spartan-verify/), for verifier-check.ts. */
export const VALID_PROOFS: Readonly<Record<string, { readonly proof: ArrayBuffer; readonly publicInputs: ArrayBuffer }>> = {
  card_proof_rs2048: { proof: g2Proof, publicInputs: g2Inputs },
  card_proof_rs4096: { proof: g3Proof, publicInputs: g3Inputs },
  card_proof_rs2048_v2: { proof: g2v2Proof, publicInputs: g2v2Inputs },
  card_proof_rs4096_v2: { proof: g3v2Proof, publicInputs: g3v2Inputs },
};
