// The admin's switch that stops taking card proofs (ADR-0041, "停止和恢復收過卡";
// README.md, "停止和恢復收過卡"): one object for the environment, which
// keeps whether the maintainer stopped taking card proofs from the admin
// (src/admin/). A deploy does not change what an object stores, so a deploy
// does not resume what the admin stopped, as it does the setting
// CARD_PROOFS_PAUSED. Taking card proofs is stopped while either of the two
// says so (api.ts, `cardProofPauseReason`).
//
// - Every change of the switch adds a line to a public file of the data
//   bucket, PAUSES_KEY: when (UTC), stopped or resumed, and the reason the
//   maintainer wrote. The line is written first, and the switch changes only
//   once it is: no change happens without its line, and the file is only
//   added to (append-line.ts says how, and what becomes of a write whose
//   answer does not come).
// - Changes are one at a time (`#turning`); reading the switch does not wait
//   for one.
// - It is another object than the proof log's, whose name changes when the
//   test log is cleared (README.md, "清空測試的證明紀錄"), and than the
//   others, which keep nothing (starts.ts, counts.ts).
import { DurableObject } from "cloudflare:workers";
import { now } from "#target";
import { appendLine } from "./append-line.ts";
import type { PauseReason } from "./settings.ts";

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

const STORED = "paused";
/** The reason it was stopped for, kept beside it while it is stopped. */
const STORED_REASON = "reason";

const STORED_PAUSE_REASON = "pause_reason";

export interface CardProofsSwitchState {
  readonly paused: boolean;
  readonly reason: string | null;
  readonly pauseReason: PauseReason | null;
}

export class CardProofsSwitch extends DurableObject<Env> {
  #pauseReason: PauseReason | null = null;
  /** The reason it was stopped for; null while it is not, or if it was stopped before the reason was kept here. */
  #reason: string | null = null;
  /** The change that runs now, which the next waits for. */
  #turning: Promise<unknown> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      if ((await ctx.storage.get<boolean>(STORED)) === true) {
        this.#pauseReason = (await ctx.storage.get<PauseReason>(STORED_PAUSE_REASON)) ?? "maintenance";
        this.#reason = (await ctx.storage.get<string>(STORED_REASON)) ?? null;
      }
    });
  }

  /** The data bucket the public file is in: the test build's is one whose writes it can make fail. */
  protected get bucket(): R2Bucket {
    return this.env.DATA;
  }

  /** Why the admin's switch stops taking card proofs, or null while open. */
  pauseReason(): PauseReason | null {
    return this.#pauseReason;
  }

  /** Whether it stops, and the reason the maintainer wrote: what the admin's overview shows. */
  state(): CardProofsSwitchState {
    return { paused: this.#pauseReason !== null, pauseReason: this.#pauseReason, reason: this.#reason };
  }

  /** Changes the switch, with its line in the public file first (see above); `reason` is one `isReason` takes. */
  turn(action: Turn, reason: string, pauseReason: PauseReason): Promise<Turned> {
    const done = this.#turning.then(() => this.#turn(action, reason, pauseReason));
    this.#turning = done.catch(() => {});
    return done;
  }

  async #turn(action: Turn, reason: string, pauseReason: PauseReason): Promise<Turned> {
    if (!isReason(reason)) throw new Error("not a reason");
    const paused = action === "pause";
    if (paused === (this.#pauseReason !== null)) return "unchanged";
    const line = `${JSON.stringify({ time: now().toISOString().slice(0, 19) + "Z", action, reason })}\n`;
    const failed = await appendLine(this.bucket, PAUSES_KEY, line, { cacheControl: PAUSES_CACHE, contentType: PAUSES_TYPE });
    if (failed !== null) {
      console.error(JSON.stringify({ event: "card_proof_pause_not_written", action, error: failed.name }));
      return "not_written";
    }
    // One write ties the two reasons to the same stop.
    const next = paused ? pauseReason : null;
    await this.ctx.storage.put({ [STORED]: paused, [STORED_REASON]: paused ? reason : null, [STORED_PAUSE_REASON]: next });
    this.#pauseReason = next;
    this.#reason = paused ? reason : null;
    console.log(JSON.stringify({ event: paused ? "card_proofs_paused" : "card_proofs_resumed", by: "admin" }));
    return "turned";
  }
}

/** The one object of the environment. */
export const cardProofsSwitchOf = (env: Env): DurableObjectStub<CardProofsSwitch> => env.CARD_PROOFS_SWITCH.get(env.CARD_PROOFS_SWITCH.idFromName(CARD_PROOFS_SWITCH_OBJECT));
