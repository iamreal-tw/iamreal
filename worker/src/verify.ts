import { bigintOfBytes } from "iamreal-protocol/bytes.ts";
import { CIRCUITS, type CircuitName } from "iamreal-protocol/circuits.ts";
import { TOM256_SCALAR_MODULUS } from "iamreal-protocol/field.ts";
import type { IssuerName } from "./issuers.ts";
import { isOverloaded } from "./overloaded.ts";
import type { VerificationTiming } from "./submit-timing.ts";

export interface ProofVerifier {
  /** Check the proof against the expected 32-byte big-endian public inputs.
   * A verifier outage rejects the promise so the API can distinguish it from
   * a rejected proof. Both outcomes prevent the record from being written.
   * `challenge`: the record's, which `warm` was given.
   */
  verify(circuit: string, proof: Uint8Array, publicInputs: readonly Uint8Array[], timing?: VerificationTiming, challenge?: string): Promise<boolean>;
}

/** What the API asks (api.ts): worker-verifier.ts. */
export interface WarmableVerifier extends ProofVerifier {
  /** Get ready for the proof of this challenge, of either issuer, before it is known which. */
  warm(challenge: string): Promise<void>;
}

/** The schedule that checks the verifier of a new version (verifier-check.ts), also in wrangler.jsonc ("triggers"). */
export const VERIFIER_CHECK_CRON = "* * * * *";

/** Apps from before #2049 give up after 30s. A proof verified later than that would be written when its
 * cardholder has already been told that it was not, so the answer comes first. */
export const SUBMISSION_LIMIT_MS = 25_000;

/** No object was ready in time. Nothing is wrong with the proof, and it can be sent again. */
export class VerifiersBusy extends Error {}

/** One of a few fixed words: an error's own message never goes to the log. */
export function reasonOf(error: unknown): string {
  if (isOverloaded(error)) return "overloaded";
  if (!(error instanceof Error)) return "unknown";
  // Cloudflare's own words for an object it stopped.
  if (/exceeded (?:its |the )?memory limit/i.test(error.message)) return "exceeded_memory";
  if (/exceeded (?:its |the )?CPU/i.test(error.message)) return "exceeded_cpu";
  if (error.name === "TimeoutError" || /deadline exceeded/i.test(error.message)) return "timeout";
  if (/ECONNRESET|EPIPE|network connection lost|connection (?:reset|closed)/i.test(error.message)) return "disconnected";
  return "unknown";
}

function remaining(deadline: number): number {
  const ms = deadline - Date.now();
  if (!Number.isSafeInteger(ms) || ms <= 0) throw new Error("Proof verification deadline exceeded");
  return ms;
}

// A shared operation may outlive this caller's budget. Never abort it on
// behalf of just one waiter.
export async function beforeDeadline<T>(deadline: number, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Proof verification deadline exceeded")), remaining(deadline));
  });
  try {
    const result = await Promise.race([work, timeout]);
    remaining(deadline);
    return result;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** The circuit's row, and the proof followed by the public inputs. Null if no key has to be asked: such a proof is invalid. */
export function packProof(circuit: string, proof: Uint8Array, publicInputs: readonly Uint8Array[]): { row: (typeof CIRCUITS)[CircuitName]; body: Uint8Array<ArrayBuffer> } | null {
  if (!Object.hasOwn(CIRCUITS, circuit)) return null;
  const row = CIRCUITS[circuit as CircuitName];
  if (proof.length !== row.proofLength || publicInputs.length !== row.publicInputCount) return null;
  if (publicInputs.some((input) => input.length !== 32 || bigintOfBytes(input) >= TOM256_SCALAR_MODULUS)) return null;
  const body = new Uint8Array(proof.length + 32 * publicInputs.length);
  body.set(proof);
  for (const [index, input] of publicInputs.entries()) body.set(input, proof.length + 32 * index);
  return { row, body };
}
