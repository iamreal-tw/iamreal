import { bigintOfBytes } from "iamreal-protocol/bytes.ts";
import { CIRCUITS, type CircuitName } from "iamreal-protocol/circuits.ts";
import { TOM256_SCALAR_MODULUS } from "iamreal-protocol/field.ts";
import type { IssuerName } from "./issuers.ts";
import { SUBMIT_TIMING_HEADER, VERIFIER_COLD_HEADER, elapsedMs, readVerificationTiming, type VerificationTiming } from "./submit-timing.ts";

export interface ProofVerifier {
  /** Check the proof against the expected 32-byte big-endian public inputs.
   * A verifier outage rejects the promise so the API can distinguish it from
   * a rejected proof. Both outcomes prevent the record from being written.
   */
  verify(circuit: string, proof: Uint8Array, publicInputs: readonly Uint8Array[], timing?: VerificationTiming): Promise<boolean>;
}

export interface ContainerVerifier extends ProofVerifier {
  /** Start every instance of both issuers' verifiers without sending a proof or waiting for a verdict. */
  warm(): Promise<void>;
}

const CONTAINER_ORIGIN = "http://container";

/** One instance verifies one proof at a time. `max_instances` in wrangler.jsonc
 * must fit these for both issuers, and the one that builds the CRL trees. */
export const INSTANCES_PER_ISSUER = 4;

function instancesOf(issuer: IssuerName): string[] {
  return Array.from({ length: INSTANCES_PER_ISSUER }, (_, i) => `proof-${issuer.toLowerCase()}-${i + 1}`);
}

/** Verifications in progress from this isolate. An entry expires, because a request
 * whose client disconnects may be cancelled before it can remove its own. */
const inFlight = new Set<{ instance: string; until: number }>();
const IN_FLIGHT_MS = 60_000;

/** The instance with the fewest verifications from this isolate. Isolates do not
 * see each other's, so a tie is broken at random: a fixed order would send
 * the first proof of every isolate to the same instance. */
function pickInstance(issuer: IssuerName, except?: string): string {
  const load = new Map(instancesOf(issuer).filter((name) => name !== except).map((name) => [name, 0]));
  const now = Date.now();
  for (const entry of inFlight) {
    if (entry.until <= now) inFlight.delete(entry);
    else if (load.has(entry.instance)) load.set(entry.instance, load.get(entry.instance)! + 1);
  }
  const least = Math.min(...load.values());
  const free = [...load.keys()].filter((name) => load.get(name) === least);
  return free[Math.floor(Math.random() * free.length)]!;
}

const VALID = new TextEncoder().encode("valid\n");
const INVALID = new TextEncoder().encode("invalid\n");

export const VERDICT_BY = "X-Iamreal-Verdict-By";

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

async function readVerdict(response: Response): Promise<boolean> {
  const { body } = response;
  const deadline = response.headers.get(VERDICT_BY);
  if (body === null) throw new Error("Missing proof verification response");
  const reader = body.getReader();
  const bytes = new Uint8Array(INVALID.length);
  let size = 0;
  try {
    for (;;) {
      const read = reader.read();
      const { done, value } = await (deadline === null ? read : beforeDeadline(Number(deadline), read));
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

interface Verification {
  readonly body: Uint8Array<ArrayBuffer>;
  readonly timing?: VerificationTiming;
  /** Picks another instance of the issuer for a replay. */
  another(): string;
}

/** The verifier's private HTTP interface, reached through its Durable Object. */
export function containerVerifier(send: (request: Request, instance: string, verification?: Verification) => Promise<Response>): ContainerVerifier {
  return {
    async warm() {
      // Keep the other requests alive even if one instance fails.
      await Promise.allSettled(Object.values(CIRCUITS).flatMap((row) => instancesOf(row.issuer).map(async (instance) => {
        const request = new Request(new URL(`/warm/${row.verificationKeySha256}`, CONTAINER_ORIGIN), {
          method: "POST", redirect: "manual",
        });
        const response = await send(request, instance);
        await response.body?.cancel();
      })));
    },
    async verify(circuit, proof, publicInputs, timing) {
      if (!Object.hasOwn(CIRCUITS, circuit)) return false;
      const row = CIRCUITS[circuit as CircuitName];
      if (proof.length !== row.proofLength || publicInputs.length !== row.publicInputCount) return false;
      if (publicInputs.some((input) => input.length !== 32 || bigintOfBytes(input) >= TOM256_SCALAR_MODULUS)) return false;

      const body = new Uint8Array(proof.length + 32 * publicInputs.length);
      body.set(proof);
      for (const [index, input] of publicInputs.entries()) body.set(input, proof.length + 32 * index);
      const request = new Request(new URL(`/verify/${row.verificationKeySha256}`, CONTAINER_ORIGIN), {
        method: "POST",
        body,
        headers: { "Content-Type": "application/octet-stream" },
        redirect: "manual",
      });
      const detailed = timing !== undefined && timing.detailed !== false;
      if (detailed) request.headers.set(SUBMIT_TIMING_HEADER, "1");
      const started = detailed ? performance.now() : 0;
      const entry = { instance: pickInstance(row.issuer), until: Date.now() + IN_FLIGHT_MS };
      inFlight.add(entry);
      const another = (): string => entry.instance = pickInstance(row.issuer, entry.instance);
      let response: Response | undefined;
      try {
        response = await send(request, entry.instance, { body, timing, another });
        if (response.status !== 200) {
          await response.body?.cancel();
          throw new Error("Proof verification unavailable");
        }
        return await readVerdict(response);
      } finally {
        inFlight.delete(entry);
        if (timing !== undefined) {
          if (response?.headers.get(VERIFIER_COLD_HEADER) === "1") timing.cold = true;
          if (detailed) {
            timing.roundTripMs = elapsedMs(started);
            if (response !== undefined) readVerificationTiming(response.headers, timing);
          }
        }
      }
    },
  };
}
