// The admin's switch that stops taking card proofs (ADR-0041, "停止和恢復收過卡";
// README.md, "停止和恢復收過卡"): one object for the environment, which
// keeps whether the maintainer stopped taking card proofs from the admin
// (src/admin/). A deploy does not change what an object stores, so a deploy
// does not resume what the admin stopped, as it does the setting
// CARD_PROOFS_PAUSED. Taking card proofs is stopped while either of the two
// says so (api.ts, `cardProofsPaused`).
//
// - Every change of the switch adds a line to a public file of the data
//   bucket, PAUSES_KEY: when (UTC), stopped or resumed, and the reason the
//   maintainer wrote. The line is written first, and the switch changes only
//   once it is: no change happens without its line. A write that fails or
//   whose answer does not come may have been done all the same, so the file
//   is read again: if the line is its last, the switch changes. Only when the
//   write is done after that reading too (the bucket answers neither in time)
//   can the file have a line for a change that did not happen; the
//   maintainer tries again, and the later of two lines alike is when it did.
// - The file is only added to: it is written only over the object that was
//   read, with the old lines as they were (`onlyIf`).
// - Changes are one at a time (`#turning`); reading the switch does not wait
//   for one.
// - It is another object than the proof log's, whose name changes when the
//   test log is cleared (README.md, "清空測試的證明紀錄"), and than the
//   others, which keep nothing (starts.ts, counts.ts).
import { DurableObject } from "cloudflare:workers";
import { now } from "#target";

/** The name of the one object (`idFromName`). */
export const CARD_PROOFS_SWITCH_OBJECT = "card-proofs";

/** The public file of the data bucket the lines go in (docs/api/card-proof.md, "Public files"). */
export const PAUSES_KEY = "card-proof-pauses.jsonl";
/** Its `Cache-Control`: a minute, as the other files the Worker writes again (proof-log-files.ts, CACHE_DAILY). */
export const PAUSES_CACHE = "public, max-age=60";
/** Its `Content-Type`, as the proof log's files of lines of JSON (proof-log-files.ts, TYPE_JSON_LINES). */
export const PAUSES_TYPE = "application/x-ndjson";

/** The most characters (Unicode code points) of a reason. */
export const REASON_MOST = 200;

/** What a change is: to stop taking card proofs, or to take them again. */
export type Turn = "pause" | "resume";

/**
 * What a change came to: `turned`, the line written and the switch changed;
 * `unchanged`, the switch was that way already and nothing was written;
 * `not_written`, the line could not be written and the switch is as it was.
 */
export type Turned = "turned" | "unchanged" | "not_written";

/** Whether `reason` is one to write: 1 to REASON_MOST characters, not only white space. */
export const isReason = (reason: string): boolean => reason.trim() !== "" && [...reason].length <= REASON_MOST;

/** How long a read or a write of the bucket is waited for. */
const BUCKET_MS = 10_000;

const STORED = "paused";

export class CardProofsSwitch extends DurableObject<Env> {
  #paused = false;
  /** The change that runs now, which the next waits for. */
  #turning: Promise<unknown> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      this.#paused = (await ctx.storage.get<boolean>(STORED)) === true;
    });
  }

  /** The data bucket the public file is in: the test build's is one whose writes it can make fail. */
  protected get bucket(): R2Bucket {
    return this.env.DATA;
  }

  /** Whether the admin's switch stops taking card proofs. */
  paused(): boolean {
    return this.#paused;
  }

  /** Changes the switch, with its line in the public file first (see above); `reason` is one `isReason` takes. */
  turn(action: Turn, reason: string): Promise<Turned> {
    const done = this.#turning.then(() => this.#turn(action, reason));
    this.#turning = done.catch(() => {});
    return done;
  }

  async #turn(action: Turn, reason: string): Promise<Turned> {
    if (!isReason(reason)) throw new Error("not a reason");
    const paused = action === "pause";
    if (paused === this.#paused) return "unchanged";
    const line = `${JSON.stringify({ time: now().toISOString().slice(0, 19) + "Z", action, reason })}\n`;
    try {
      const old = await inTime(this.bucket.get(PAUSES_KEY));
      const before = old === null ? "" : await inTime(old.text());
      // Written only over the object that was read, or only if there is still none.
      const onlyIf = old === null ? new Headers({ "If-None-Match": "*" }) : { etagMatches: old.etag };
      const written = await inTime(this.bucket.put(PAUSES_KEY, before + line, { httpMetadata: { cacheControl: PAUSES_CACHE, contentType: PAUSES_TYPE }, onlyIf }));
      if (written === null) throw new Error("the file changed in between");
    } catch (e) {
      if (!(await this.#endsWith(line))) {
        console.error(JSON.stringify({ event: "card_proof_pause_not_written", action, error: e instanceof Error ? e.name : "unknown" }));
        return "not_written";
      }
    }
    await this.ctx.storage.put(STORED, paused);
    this.#paused = paused;
    console.log(JSON.stringify({ event: paused ? "card_proofs_paused" : "card_proofs_resumed", by: "admin" }));
    return "turned";
  }

  /** Whether the public file ends with `line`: false when it does not, or cannot be read. */
  async #endsWith(line: string): Promise<boolean> {
    try {
      const file = await inTime(this.bucket.get(PAUSES_KEY));
      return file !== null && (await inTime(file.text())).endsWith(line);
    } catch {
      return false;
    }
  }
}

/** `work`, or an error if it does not end in BUCKET_MS. */
async function inTime<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("no answer in time")), BUCKET_MS)))]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** The one object of the environment. */
export const cardProofsSwitchOf = (env: Env): DurableObjectStub<CardProofsSwitch> => env.CARD_PROOFS_SWITCH.get(env.CARD_PROOFS_SWITCH.idFromName(CARD_PROOFS_SWITCH_OBJECT));
