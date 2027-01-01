// Whether the verifier in the Worker (worker-verifier.ts) works where it is
// deployed: each version, once, verifies a valid proof of each circuit and the
// same with one bit changed, the test cards' of spec/vectors/spartan-verify/.
// The result is a file of the public data: the test site's deploy waits for it,
// and after a production deploy the maintainer does (scripts/wait-for-verifier-check.ts).
import { VALID_PROOFS } from "#verifier-modules";
import { now } from "#target";
import { CIRCUITS, CIRCUIT_NAMES, type CircuitName } from "iamreal-protocol/circuits.ts";
import type { VerificationTiming, VerifierAttempt } from "./submit-timing.ts";
import { VERIFIER_CHECK_KEY, type VerifierCheck } from "./verifier-check-file.ts";
import { workerVerifierOf } from "./worker-verifier.ts";

/** A version that does not pass is not checked for ever. Several minutes, because an object may still run the version before for five. */
const MAX_TRIES = 10;

/** Run every minute. Does nothing if this version has passed, or failed `MAX_TRIES` times. */
export async function checkVerifier(env: Env): Promise<void> {
  const version = env.CF_VERSION_METADATA.id;
  const last = await env.DATA.get(VERIFIER_CHECK_KEY);
  const before = last === null ? null : await last.json<Partial<VerifierCheck>>().catch(() => null);
  const tries = before?.version === version ? before.tries ?? 0 : 0;
  if (before?.version === version && (before.passed === true || tries >= MAX_TRIES)) return;

  const verifier = workerVerifierOf(env);
  // Why there was no verdict, or not at once: for the log, not for the file.
  const attempts: VerifierAttempt[] = [];
  const verdict = async (circuit: CircuitName, proof: Uint8Array, publicInputs: Uint8Array): Promise<boolean | null> => {
    const inputs = Array.from({ length: publicInputs.length / 32 }, (_, i) => publicInputs.subarray(32 * i, 32 * i + 32));
    const timing: VerificationTiming = {};
    try {
      const valid = await verifier.verify(circuit, proof, inputs, timing);
      // The verdict of another version's code says nothing about this one.
      if (timing.version === version) return valid;
      attempts.push({ instance: "", stage: "verify", reason: "other_version" });
      return null;
    } catch {
      return null;
    } finally {
      attempts.push(...timing.attempts ?? []);
    }
  };
  // One at a time. Objects that share an isolate verify in turn, and of proofs sent at once the last would
  // wait past its limit for those before it. Sent alone, a proof's limit covers only its own verification.
  const proofs: VerifierCheck["proofs"][number][] = [];
  for (const circuit of CIRCUIT_NAMES) {
    const vector = VALID_PROOFS[circuit];
    const { issuer } = CIRCUITS[circuit];
    if (vector === undefined) {
      proofs.push({ issuer, valid: null, changed: null });
      continue;
    }
    const proof = new Uint8Array(vector.proof);
    const publicInputs = new Uint8Array(vector.publicInputs);
    const other = proof.slice();
    other[other.length - 1]! ^= 1;
    proofs.push({ issuer, valid: await verdict(circuit, proof, publicInputs), changed: await verdict(circuit, other, publicInputs) });
  }
  const passed = proofs.every(({ valid, changed }) => valid === true && changed === false);
  const check: VerifierCheck = { version, checked: now().toISOString(), passed, tries: tries + 1, proofs };
  if (!passed) console.error(JSON.stringify({ event: "verifier_check_failed", ...check, attempts }));
  await env.DATA.put(VERIFIER_CHECK_KEY, `${JSON.stringify(check)}\n`, { httpMetadata: { cacheControl: "no-cache", contentType: "application/json" } });
}
