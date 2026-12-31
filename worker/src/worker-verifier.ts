import { DurableObject } from "cloudflare:workers";
import { KEYS, WASM } from "#verifier-modules";
import { decodeBase32Strict } from "iamreal-protocol/base32.ts";
import { CIRCUITS, CIRCUIT_NAMES, type CircuitName } from "iamreal-protocol/circuits.ts";
import type { ProofLog as ProofLogKind } from "iamreal-protocol/scope.ts";
import { isolateName } from "./isolate.ts";
import { circuitsTaken, dateOfChallenge } from "./record-circuits.ts";
import { type VerifierAttempt, elapsedMs } from "./submit-timing.ts";
import { SUBMISSION_LIMIT_MS, VerifiersBusy, type WarmableVerifier, beforeDeadline, packProof, reasonOf } from "./verify.ts";
import { type KeyVerifier, Fault, openVerifier } from "./verifier-wasm.ts";

/** Longer than the slowest verification seen on Cloudflare, the key's loading included (13 s),
 * and short enough for a second object to verify within the submission's own limit. */
const FIRST_ATTEMPT_MS = 15_000;

/** The keys this isolate has loaded, by the published key's SHA-256. Not kept by the object: Cloudflare makes
 * an object anew within seconds while its isolate stays, and loading takes seconds. Objects may share an
 * isolate, but only a finished verifier is shared: a load in progress ends with the object that began it.
 * Exported for the test build, which empties it. */
export const loaded = new Map<string, KeyVerifier>();

/** One key of each issuer fits in an isolate (docs/proof-verification.md). Two of one issuer, with the files of
 * all, may not. So once an issuer has several circuits an isolate keeps one key, that of the last proof. */
const ONE_KEY = CIRCUIT_NAMES.length > new Set(CIRCUIT_NAMES.map((name) => CIRCUITS[name].issuer)).size;
/** Which loads wait for one another: those of the same key, or all if the isolate keeps one. */
const slotOf = (circuit: string): string => ONE_KEY ? "" : circuit;

/** By `slotOf`, a load in progress, with how many pieces of the key it has read and when it read the last. It keeps this isolate's other objects from
 * loading the same key: two instances of it may be more memory than an isolate has. They look again every
 * `LOOK_AGAIN_MS`, because an object cannot wait for another's promise. The object that loads may have been
 * stopped, so one that saw no new piece in `LOOKS` looks takes over. Looks and not a time: nobody looks, and
 * nothing is read, while a proof is verified in this isolate. Only a load that read nothing for `ABANDONED_MS`,
 * longer than any computation here, is one stopped long ago, which nobody need look at. */
interface Load { pieces: number; at: number }
const loading = new Map<string, Load>();
const ABANDONED_MS = 60_000;
const LOOK_AGAIN_MS = 50;
const LOOKS = 100;

/** `reason`, a fixed word for the log, if there is no verdict. `cold`: the key was loaded for this. */
export interface WorkerVerdict {
  readonly verdict: "valid" | "invalid" | null;
  readonly reason?: string;
  readonly cold: boolean;
  /** The version of the Worker whose code verified: after a deploy an object may run the one before for minutes. */
  readonly version: string;
  /** isolate.ts */
  readonly isolate: string;
}

/**
 * Verifies one proof at a time with the key of one circuit. An object of its
 * own, because verifying is seconds of computation in which its isolate does
 * nothing else: the proof log's object must not wait for it (ADR-0023).
 */
export class WorkerVerifier extends DurableObject<Env> {
  #last: Promise<unknown> = Promise.resolve();
  #warming: Promise<string | null> | undefined;

  /** Loads the key if this isolate does not have it. Null, or why it could not. */
  async warm(circuit: string): Promise<string | null> {
    if (loaded.has(circuit)) return null;
    // Every challenge asks: one load at a time for all of them, or loads that fail would queue up before a proof.
    this.#warming ??= this.#inTurn(async () => {
      try {
        await this.#key(circuit);
        return null;
      } catch (error) {
        return faultReason(error);
      }
    }).finally(() => { this.#warming = undefined; });
    // The load is worth finishing even if the request that asked for it is gone.
    this.ctx.waitUntil(this.#warming);
    return this.#warming;
  }

  /** For the timing log of the test site (isolate.ts). */
  isolate(): string {
    return isolateName();
  }

  /** `deadline`: when the caller stops waiting. A proof whose turn comes later is not verified. */
  async verify(circuit: string, proof: Uint8Array, publicInputs: Uint8Array, deadline: number): Promise<WorkerVerdict> {
    const by = { version: this.env.CF_VERSION_METADATA.id, isolate: isolateName() };
    return this.#inTurn(async () => {
      const cold = !loaded.has(circuit);
      let verifier: KeyVerifier | undefined;
      try {
        if (Date.now() < deadline) verifier = await this.#key(circuit);
        if (verifier === undefined || Date.now() >= deadline) return { verdict: null, reason: "timeout", cold, ...by };
        return { verdict: verifier.verify(proof, publicInputs) ? "valid" : "invalid", cold, ...by };
      } catch (error) {
        // The next proof gets a new instance. Another object of this isolate may have replaced it already.
        if (loaded.get(circuit) === verifier) loaded.delete(circuit);
        return { verdict: null, reason: faultReason(error), cold, ...by };
      }
    });
  }

  async #key(circuit: string): Promise<KeyVerifier> {
    const slot = slotOf(circuit);
    let other: Load | undefined;
    for (let looks = 0; !loaded.has(circuit) && (other = loading.get(slot)) !== undefined && Date.now() - other.at < ABANDONED_MS && looks < LOOKS; looks++) {
      const pieces = other.pieces;
      await scheduler.wait(LOOK_AGAIN_MS);
      if (loading.get(slot) !== other || other.pieces !== pieces) looks = -1;
    }
    const ready = loaded.get(circuit);
    if (ready !== undefined) return ready;
    const load: Load = { pieces: 0, at: Date.now() };
    loading.set(slot, load);
    // Before the new one takes its memory.
    if (ONE_KEY) loaded.clear();
    try {
      const verifier = await this.open(circuit, () => { load.pieces++; load.at = Date.now(); });
      // Again: a load that was taken over may have ended meanwhile.
      if (ONE_KEY) loaded.clear();
      loaded.set(circuit, verifier);
      return verifier;
    } finally {
      if (loading.get(slot) === load) loading.delete(slot);
    }
  }

  /** `onPiece` is called for each piece of the key read. */
  protected open(circuit: string, onPiece: () => void): Promise<KeyVerifier> {
    const key = Object.hasOwn(KEYS, circuit) ? KEYS[circuit] : undefined;
    if (WASM === null || key === undefined) throw new Fault("key_stream");
    return openVerifier(WASM, circuit, counted(new Response(key).body!.pipeThrough(new DecompressionStream("gzip")), onPiece));
  }

  #inTurn<T>(work: () => Promise<T>): Promise<T> {
    // The wait lets the answer before this one leave, and the clock, which stands still while a proof is verified, move on.
    const turn = this.#last.then(() => scheduler.wait(0)).then(work);
    this.#last = turn.catch(() => {});
    return turn;
  }
}

async function* counted(file: AsyncIterable<Uint8Array>, onPiece: () => void): AsyncGenerator<Uint8Array> {
  for await (const piece of file) {
    onPiece();
    yield piece;
  }
}

const faultReason = (error: unknown): string => error instanceof Fault ? error.reason : reasonOf(error);

/**
 * The object for a challenge's proof, the same in every isolate, so that `warm` makes ready the one `verify`
 * asks. What follows the date in a challenge is 16 random bytes (spec/challenge.md), so the proofs are spread
 * evenly. The first object if there is no challenge (verifier-check.ts).
 */
function objectFor(circuit: CircuitName, count: number, challenge = ""): string {
  const random = decodeBase32Strict(challenge.slice(11), 16);
  return nameOf(circuit, random === null ? 0 : random[0]! % count);
}

/** Verifications in progress from this isolate, which are not seen by others. An entry expires,
 * because a request whose client disconnects may be cancelled before it can remove its own. */
const inFlight = new Set<{ readonly name: string; until: number }>();

/**
 * Another object than `failed`, if there is one: any of those with the fewest verifications from this isolate,
 * so that the proofs of isolates that do not see one another and gave up on the same object do not all go to
 * the same next one.
 */
function anotherObject(circuit: CircuitName, count: number, failed: string): string {
  const names = Array.from({ length: count }, (_, i) => nameOf(circuit, i));
  const load = new Map(names.filter((name) => name !== failed || count === 1).map((name) => [name, 0]));
  const now = Date.now();
  for (const entry of inFlight) {
    if (entry.until <= now) inFlight.delete(entry);
    else if (load.has(entry.name)) load.set(entry.name, load.get(entry.name)! + 1);
  }
  const least = Math.min(...load.values());
  const idle = [...load.keys()].filter((name) => load.get(name) === least);
  return idle[Math.floor(Math.random() * idle.length)]!;
}

/** "g3-1" for the issuer's first circuit, "g3v2-1" for its second: an object has the key of one circuit. The rows of
 * the table keep their order, because a new one goes after them. */
function nameOf(circuit: CircuitName, index: number): string {
  const { issuer } = CIRCUITS[circuit];
  const version = CIRCUIT_NAMES.filter((name) => CIRCUITS[name].issuer === issuer).indexOf(circuit) + 1;
  return `${issuer.toLowerCase()}${version === 1 ? "" : `v${version}`}-${index + 1}`;
}

/** The verifiers that are Durable Objects of this Worker: `WORKER_VERIFIERS_PER_ISSUER` (wrangler.jsonc) for each circuit. */
export function workerVerifierOf(env: Env): WarmableVerifier {
  const count = (): number => {
    const perIssuer: string = env.WORKER_VERIFIERS_PER_ISSUER;
    if (!/^[1-9]$/.test(perIssuer)) throw new Error("WORKER_VERIFIERS_PER_ISSUER is not 1 to 9");
    return Number(perIssuer);
  };
  // An object stays where it is first made.
  const objectOf = (name: string) => env.WORKER_VERIFIER.getByName(name, { locationHint: "apac" });
  return {
    async warm(challenge) {
      const perIssuer = count();
      // A challenge is issued only with a right PROOF_LOG_KIND (settings.ts).
      await Promise.allSettled(circuitsTaken(env.PROOF_LOG_KIND as ProofLogKind, dateOfChallenge(challenge)).map(async (circuit) => {
        const instance = objectFor(circuit, perIssuer, challenge);
        const reason = await objectOf(instance).warm(CIRCUITS[circuit].verificationKeySha256).catch(reasonOf);
        if (reason !== null) console.error(JSON.stringify({ event: "verifier_not_warm", instance, reason }));
      }));
    },
    async verify(circuit, proof, publicInputs, timing = {}, challenge) {
      const packed = packProof(circuit, proof, publicInputs);
      if (packed === null) return false;
      const { row, body } = packed;
      // packProof found it in the table.
      const circuitName = circuit as CircuitName;
      const perIssuer = count();
      const started = performance.now();
      const limit = Date.now() + SUBMISSION_LIMIT_MS;
      const attempts: VerifierAttempt[] = timing.attempts = [];
      let failure: Error | undefined;
      let name: string | undefined;
      for (const deadline of [Math.min(limit, Date.now() + FIRST_ATTEMPT_MS), limit]) {
        name = name === undefined ? objectFor(circuitName, perIssuer, challenge) : anotherObject(circuitName, perIssuer, name);
        const entry = { name, until: deadline };
        inFlight.add(entry);
        const asked = performance.now();
        const object = objectOf(name);
        // Asked before the proof is given: an object that is stopped, or takes too long, does not say it afterwards.
        let isolate: string | undefined;
        if (timing.detailed) void object.isolate().then((name) => { isolate = name; }, () => {});
        let reason: string;
        try {
          const answer = await beforeDeadline(deadline, object.verify(row.verificationKeySha256, body.subarray(0, proof.length), body.subarray(proof.length), deadline));
          if (answer.cold) timing.cold = true;
          isolate = answer.isolate;
          if (answer.verdict !== null) {
            timing.version = answer.version;
            timing.isolate = answer.isolate;
            return answer.verdict === "valid";
          }
          reason = answer.reason ?? "unknown";
        } catch (error) {
          reason = reasonOf(error);
        } finally {
          inFlight.delete(entry);
          timing.waitedMs = Math.round(asked - started);
          timing.roundTripMs = elapsedMs(asked);
        }
        // The object is still at work on this proof, or on those before it.
        if (reason === "timeout") inFlight.add({ name, until: Date.now() + FIRST_ATTEMPT_MS });
        attempts.push({ instance: name, stage: "verify", reason, ...(timing.detailed && isolate !== undefined && { isolate }) });
        // Too many proofs at once is not a failure of the verifier.
        if (reason !== "timeout" && reason !== "overloaded") failure ??= new Error(`Proof verification unavailable: ${reason}`);
      }
      throw failure ?? new VerifiersBusy();
    },
  };
}
