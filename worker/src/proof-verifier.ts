import { proofVerifierOf } from "./proof-container.ts";
import type { WarmableVerifier } from "./verify.ts";
import { workerVerifierOf } from "./worker-verifier.ts";

export type VerifierPath = "container" | "worker";

/** The setting `PROOF_VERIFIER` (wrangler.jsonc). Any other value is a mistake: no proof is verified rather than guess. */
export function verifierPathOf(env: Env): VerifierPath {
  const path: string = env.PROOF_VERIFIER;
  if (path !== "container" && path !== "worker") throw new Error("PROOF_VERIFIER is neither container nor worker");
  return path;
}

/** What verifies the proofs of this site. The setting is read only when a proof is, so that a wrong one leaves the rest of the API working. */
export function verifierOf(env: Env): WarmableVerifier {
  const chosen = (): WarmableVerifier => verifierPathOf(env) === "worker" ? workerVerifierOf(env) : proofVerifierOf(env);
  return {
    async warm(challenge) {
      await chosen().warm(challenge);
    },
    async verify(...proof) {
      return await chosen().verify(...proof);
    },
  };
}
