// Whether the verifier in the Worker (worker-verifier.ts) works where it is
// deployed: each version, once, verifies a valid proof of each circuit and the
// same with one bit changed, the test cards' of spec/vectors/spartan-verify/.
// It does so on both sites, whichever verifier the site's proofs go to, so
// that it is known to work before the setting is changed to it. The result is
// a file of the public data, which a deploy waits for (test/verifier-check.ts).
import { VALID_PROOFS } from "#verifier-modules";
import { now } from "#target";
import { CIRCUITS, CIRCUIT_NAMES, type CircuitName } from "iamreal-protocol/circuits.ts";
import { workerVerifierOf } from "./worker-verifier.ts";

export const VERIFIER_CHECK_KEY = "verifier/check.json";

/** `null`: there was no verdict. */
export interface VerifierCheck {
  /** The Worker's version, as Cloudflare names it. */
  readonly version: string;
  readonly checked: string;
  readonly passed: boolean;
  readonly proofs: readonly { readonly issuer: string; readonly valid: boolean | null; readonly changed: boolean | null }[];
}

/** Run every minute. Does nothing if this version has passed. */
export async function checkVerifier(env: Env): Promise<void> {
  const version = env.CF_VERSION_METADATA.id;
  const last = await env.DATA.get(VERIFIER_CHECK_KEY);
  const before = last === null ? null : await last.json<Partial<VerifierCheck>>().catch(() => null);
  if (before?.version === version && before.passed === true) return;

  const verifier = workerVerifierOf(env);
  const verdict = async (circuit: CircuitName, proof: Uint8Array, publicInputs: Uint8Array): Promise<boolean | null> => {
    const inputs = Array.from({ length: publicInputs.length / 32 }, (_, i) => publicInputs.subarray(32 * i, 32 * i + 32));
    return await verifier.verify(circuit, proof, inputs).catch(() => null);
  };
  const proofs = await Promise.all(CIRCUIT_NAMES.map(async (circuit) => {
    const vector = VALID_PROOFS[circuit];
    const { issuer } = CIRCUITS[circuit];
    if (vector === undefined) return { issuer, valid: null, changed: null };
    const proof = new Uint8Array(vector.proof);
    const publicInputs = new Uint8Array(vector.publicInputs);
    const other = proof.slice();
    other[other.length - 1]! ^= 1;
    return { issuer, valid: await verdict(circuit, proof, publicInputs), changed: await verdict(circuit, other, publicInputs) };
  }));
  const passed = proofs.every(({ valid, changed }) => valid === true && changed === false);
  const check: VerifierCheck = { version, checked: now().toISOString(), passed, proofs };
  if (!passed) console.error(JSON.stringify({ event: "verifier_check_failed", ...check }));
  await env.DATA.put(VERIFIER_CHECK_KEY, `${JSON.stringify(check)}\n`, { httpMetadata: { cacheControl: "no-cache", contentType: "application/json" } });
}
