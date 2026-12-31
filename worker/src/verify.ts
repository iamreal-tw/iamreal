import { bigintOfBytes } from "iamreal-protocol/bytes.ts";
import { CIRCUITS, type CircuitName } from "iamreal-protocol/circuits.ts";
import { TOM256_SCALAR_MODULUS } from "iamreal-protocol/field.ts";
import { isOverloaded } from "./overloaded.ts";
import { SUBMIT_TIMING_HEADER, VERIFIER_COLD_HEADER, elapsedMs, readVerificationTiming, type VerificationTiming, type VerifierAttempt } from "./submit-timing.ts";

export interface ProofVerifier {
  /** Check the proof against the expected 32-byte big-endian public inputs.
   * A verifier outage rejects the promise so the API can distinguish it from
   * a rejected proof. Both outcomes prevent the record from being written.
   * `challenge`: the record's, which `warm` was given.
   */
  verify(circuit: string, proof: Uint8Array, publicInputs: readonly Uint8Array[], timing?: VerificationTiming, challenge?: string): Promise<boolean>;
}

/** What the API asks (api.ts). Which one it is: proof-verifier.ts. */
export interface WarmableVerifier extends ProofVerifier {
  /** Get ready for the proof of this challenge, of any circuit it may use, before it is known which. */
  warm(challenge: string): Promise<void>;
}

export interface ContainerVerifier extends WarmableVerifier {
  /** Start each circuit's first instance if need be, and its next only when that one cannot start or has a proof in hand. */
  warm(): Promise<void>;
  /** Start the first `perCircuit` of each circuit's instances if they are not running (wrangler.jsonc, `VERIFIERS_KEPT_AWAKE`). */
  keepAwake(perCircuit: number): Promise<void>;
}

export const CONTAINER_ORIGIN = "http://container";

/** Each issuer's instances, in the order they are asked. `max_instances` in wrangler.jsonc
 * must fit these for both issuers, and the one that builds the CRL trees. */
export const INSTANCE_ROLES = ["primary", "standby"] as const;

/**
 * The instances a circuit's proofs go to, in the order they are asked: its issuer's, both. An instance holds one key
 * and takes seconds to load another, so while new records may use two circuits of an issuer (`taken`), each has an
 * instance of its own, the newer the primary, and there is no second one to ask. Three at once would share.
 */
function instancesOf(circuit: CircuitName, taken: readonly CircuitName[]): string[] {
  const { issuer } = CIRCUITS[circuit];
  const newestFirst = taken.filter((name) => CIRCUITS[name].issuer === issuer).reverse();
  const place = newestFirst.indexOf(circuit);
  const roles = newestFirst.length < 2 || place < 0 ? INSTANCE_ROLES : [INSTANCE_ROLES[Math.min(place, INSTANCE_ROLES.length - 1)]!];
  return roles.map((role) => `proof-${issuer.toLowerCase()}-${role}`);
}

/** The schedule of `keepAwake`, also in wrangler.jsonc ("triggers"). More often than the containers' idle timeout. */
export const KEEP_AWAKE_CRON = "* * * * *";

/** Apps from before #2049 give up after 30s. A proof verified later than that would be written when its
 * cardholder has already been told that it was not, so the answer comes first. */
export const SUBMISSION_LIMIT_MS = 25_000;
/** Longer than an object takes to say it is not ready, or to have a proof verified (proof-container.ts). */
const ATTEMPT_LIMIT_MS = 20_000;
const BETWEEN_ROUNDS_MS = 500;
/** How long a challenge watches a primary start, to see whether it fails. Its background work ends 30s after its answer. */
const START_WATCH_MS = 20_000;
/** Two for each of an issuer's instances. An instance that is not ready, or is busy, has not failed. */
const MAX_FAILURES = 4;

/** No instance was ready in time. Nothing is wrong with the proof, and it can be sent again. */
export class VerifiersBusy extends Error {}

/** Why an instance gave no verdict, with a 503 if it was not given the proof and a 502 if it was (or has no container at all). */
export const UNAVAILABLE_HEADER = "X-Iamreal-Verifier-Unavailable";

/** One of a few fixed words: an error's own message never goes to the log. */
export function reasonOf(error: unknown): string {
  if (isOverloaded(error)) return "overloaded";
  if (!(error instanceof Error)) return "unknown";
  // Cloudflare's own words for an object it stopped.
  if (/exceeded (?:its |the )?memory limit/i.test(error.message)) return "exceeded_memory";
  if (/exceeded (?:its |the )?CPU/i.test(error.message)) return "exceeded_cpu";
  if (error.name === "TimeoutError" || /deadline exceeded/i.test(error.message)) return "timeout";
  if (/no container instance/i.test(error.message)) return "no_instance";
  if (/container is not running/i.test(error.message)) return "not_running";
  if (/not listening|taking too long to accept|ECONNREFUSED|connection refused/i.test(error.message)) return "not_listening";
  if (/ECONNRESET|EPIPE|network connection lost|connection (?:reset|closed)/i.test(error.message)) return "disconnected";
  return "unknown";
}

const VALID = new TextEncoder().encode("valid\n");
const INVALID = new TextEncoder().encode("invalid\n");

export function remaining(deadline: number): number {
  const ms = deadline - Date.now();
  if (!Number.isSafeInteger(ms) || ms <= 0) throw new Error("Proof Container deadline exceeded");
  return ms;
}

// A shared operation may outlive this caller's budget. Never abort it on
// behalf of just one waiter.
export async function beforeDeadline<T>(deadline: number, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Proof Container deadline exceeded")), remaining(deadline));
  });
  try {
    const result = await Promise.race([work, timeout]);
    remaining(deadline);
    return result;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function readVerdict(response: Response, deadline: number): Promise<boolean> {
  const { body } = response;
  if (body === null) throw new Error("Missing proof verification response");
  const reader = body.getReader();
  const bytes = new Uint8Array(INVALID.length);
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await beforeDeadline(deadline, reader.read());
      if (done) break;
      if (value.length > bytes.length - size) {
        throw new Error("Oversized proof verification response");
      }
      bytes.set(value, size);
      size += value.length;
    }
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  if (size === VALID.length && VALID.every((byte, i) => byte === bytes[i])) return true;
  if (size === INVALID.length && INVALID.every((byte, i) => byte === bytes[i])) return false;
  throw new Error("Unexpected proof verification response");
}

/** The circuit's row, and the proof followed by the public inputs. Null if no key has to be asked: such a proof is invalid. */
export function packProof(circuit: string, proof: Uint8Array, publicInputs: readonly Uint8Array[]): { name: CircuitName; row: (typeof CIRCUITS)[CircuitName]; body: Uint8Array<ArrayBuffer> } | null {
  if (!Object.hasOwn(CIRCUITS, circuit)) return null;
  const name = circuit as CircuitName;
  const row = CIRCUITS[name];
  if (proof.length !== row.proofLength || publicInputs.length !== row.publicInputCount) return null;
  if (publicInputs.some((input) => input.length !== 32 || bigintOfBytes(input) >= TOM256_SCALAR_MODULUS)) return null;
  const body = new Uint8Array(proof.length + 32 * publicInputs.length);
  body.set(proof);
  for (const [index, input] of publicInputs.entries()) body.set(input, proof.length + 32 * index);
  return { name, row, body };
}

/** The verifier's private HTTP interface, reached through its Durable Objects. `taken`: the circuits new records may use now. */
export function containerVerifier(send: (request: Request, instance: string) => Promise<Response>, taken: () => readonly CircuitName[]): ContainerVerifier {
  /** Starts the instance if need be. Null if it is ready, or why it is not. */
  async function wake(instance: string, digest: string): Promise<string | null> {
    try {
      const response = await send(new Request(new URL(`/warm/${digest}`, CONTAINER_ORIGIN), { method: "POST", redirect: "manual" }), instance);
      await response.body?.cancel();
      return response.status === 204 ? null : response.headers.get(UNAVAILABLE_HEADER) ?? `http_${response.status}`;
    } catch (error) {
      return reasonOf(error);
    }
  }

  return {
    async warm() {
      const circuits = taken();
      await Promise.all(circuits.map(async (circuit) => {
        const { verificationKeySha256 } = CIRCUITS[circuit];
        for (const instance of instancesOf(circuit, circuits)) {
          const limit = Date.now() + START_WATCH_MS;
          let reason = await wake(instance, verificationKeySha256);
          while (reason === "loading" && Date.now() < limit) {
            await new Promise((resolve) => setTimeout(resolve, BETWEEN_ROUNDS_MS));
            reason = await wake(instance, verificationKeySha256);
          }
          if (reason === null || reason === "loading") return;
        }
      }));
    },
    async keepAwake(perCircuit) {
      const circuits = taken();
      await Promise.all(circuits.flatMap((circuit) => instancesOf(circuit, circuits).slice(0, perCircuit).map(async (instance) => {
        const reason = await wake(instance, CIRCUITS[circuit].verificationKeySha256);
        if (reason !== null && reason !== "busy") console.error(JSON.stringify({ event: "verifier_not_ready", instance, reason }));
      })));
    },
    async verify(circuit, proof, publicInputs, timing = {}) {
      const packed = packProof(circuit, proof, publicInputs);
      if (packed === null) return false;
      const { name, row, body } = packed;
      const instances = instancesOf(name, taken());
      const headers = new Headers({ "Content-Type": "application/octet-stream" });
      if (timing.detailed) headers.set(SUBMIT_TIMING_HEADER, "1");

      const limit = Date.now() + SUBMISSION_LIMIT_MS;
      const started = performance.now();
      const attempts: VerifierAttempt[] = timing.attempts = [];
      const noteAttempt = (attempt: VerifierAttempt) => {
        const last = attempts.filter(({ instance }) => instance === attempt.instance).at(-1);
        // An instance may be asked many times while its key loads.
        if (last?.stage !== attempt.stage || last.reason !== attempt.reason) attempts.push(attempt);
      };
      let failure: unknown = new Error("Proof verification unavailable");
      let failures = 0;
      // An instance takes the proof only if it is ready, and otherwise soon says that it is not.
      // So whichever is ready first verifies it, and the primary if both are.
      for (;;) {
        for (const instance of instances) {
          const deadline = Math.min(limit, Date.now() + ATTEMPT_LIMIT_MS);
          if (deadline <= Date.now()) throw new VerifiersBusy();
          const asked = performance.now();
          let stage: VerifierAttempt["stage"] = "stub";
          try {
            const response = await beforeDeadline(deadline, send(new Request(new URL(`/verify/${row.verificationKeySha256}`, CONTAINER_ORIGIN), {
              method: "POST", body, headers, redirect: "manual", signal: AbortSignal.timeout(remaining(deadline)),
            }), instance));
            const reason = response.headers.get(UNAVAILABLE_HEADER);
            if (response.status === 503 && reason !== null) {
              await response.body?.cancel();
              noteAttempt({ instance, stage: "ready", reason });
              if (reason !== "busy") timing.cold = true;
              continue;
            }
            stage = "verify";
            timing.status = response.status;
            if (response.headers.get(VERIFIER_COLD_HEADER) === "1") timing.cold = true;
            if (timing.detailed) readVerificationTiming(response.headers, timing);
            if (response.status === 200) return await readVerdict(response, deadline);
            await response.body?.cancel();
            noteAttempt({ instance, stage, reason: reason ?? `http_${response.status}` });
          } catch (error) {
            failure = error;
            noteAttempt({ instance, stage, reason: reasonOf(error) });
          } finally {
            if (timing.detailed) {
              timing.waitedMs = Math.round(asked - started);
              timing.roundTripMs = elapsedMs(asked);
            }
          }
          if (++failures === MAX_FAILURES) throw failure;
        }
        await new Promise((resolve) => setTimeout(resolve, BETWEEN_ROUNDS_MS));
      }
    },
  };
}
