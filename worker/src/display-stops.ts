import { DurableObject } from "cloudflare:workers";
import { now } from "#target";
import { formatDay, taiwanDay } from "iamreal-protocol/date.ts";
import { shortId } from "iamreal-protocol/scoped-id.ts";
import { appendLine } from "./append-line.ts";
import { displayStop, type DisplayStop, type OwnerChoice, type StopCategory } from "./display-policy.ts";
import { pollOwnerReplies, type OwnerReplyPollSettings } from "./owner-reply-poller.ts";
import { compareReplyIds } from "./owner-replies.ts";

export type Evidence =
  | { readonly category: "official_document"; readonly authority: string; readonly reference: string }
  | { readonly category: "police_report"; readonly receivingUnit: string; readonly receivedOn: string };

export interface Declaration {
  readonly scopedId: string;
  readonly username: string;
}

type Stop = Evidence & { readonly shortId: string; readonly ordinal: number; readonly username: string; readonly date: string; readonly stopId: string };
export interface OwnerReply {
  readonly username: string;
  readonly text: string;
  readonly id: string;
  readonly time: string;
}
export type OwnerSetting = OwnerChoice & {
  readonly username: string;
  readonly reply: OwnerReply | null;
};
type OwnerRow = OwnerChoice & {
  readonly username: string;
  readonly source: "reply" | "manual";
  readonly setAt: number;
  readonly replyId: string | null;
  readonly replyUsername: string | null;
  readonly replyText: string | null;
  readonly replyTime: string | null;
  readonly settingId: string;
};
type ChangeResult = "changed" | "unchanged" | "already_applied" | "not_written";

type ReplyChange = { readonly action: "apply_reply"; readonly reply: OwnerReply } & (
  { readonly choice: "clear" } | { readonly choice: "set"; readonly only: string | null }
);
type Change = { readonly action: "stop"; readonly declaration: Declaration & { readonly ordinal: number }; readonly evidence: Evidence }
  | { readonly action: "resume"; readonly stopId: string }
  | { readonly action: "set"; readonly setting: OwnerSetting }
  | { readonly action: "clear"; readonly settingId: string }
  | ReplyChange;
type Audit = { readonly date: string } & (
  | { readonly action: "stop" | "resume"; readonly category: StopCategory }
  | { readonly action: "set" | "clear"; readonly category: "account_owner" }
);

const KEY = "display-stops.jsonl";
const OWNER_COLUMNS = `username, only_scoped_id AS "only", source, set_at AS setAt, setting_id AS settingId,
  reply_id AS replyId, reply_username AS replyUsername, reply_text AS replyText, reply_time AS replyTime`;
const RECENT_REPLY_MS = 24 * 60 * 60 * 1000;
const dateOf = (at = now().getTime()) => formatDay(taiwanDay(at));

export class DisplayStops extends DurableObject<Env> {
  #changing: Promise<unknown> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS display_stops (
      scoped_id TEXT NOT NULL, username TEXT NOT NULL, date TEXT NOT NULL,
      stop_id TEXT NOT NULL UNIQUE, ordinal INTEGER NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('official_document', 'police_report')),
      authority TEXT, reference TEXT, receiving_unit TEXT, received_on TEXT,
      PRIMARY KEY (scoped_id, username),
      CHECK ((category = 'official_document' AND authority IS NOT NULL AND reference IS NOT NULL AND receiving_unit IS NULL AND received_on IS NULL)
          OR (category = 'police_report' AND authority IS NULL AND reference IS NULL AND receiving_unit IS NOT NULL AND received_on IS NOT NULL))
    )`);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS owner_settings (
      username TEXT PRIMARY KEY NOT NULL, only_scoped_id TEXT,
      source TEXT NOT NULL CHECK (source IN ('reply', 'manual')), set_at INTEGER NOT NULL,
      reply_id TEXT, reply_username TEXT, reply_text TEXT, reply_time TEXT, setting_id TEXT NOT NULL UNIQUE,
      CHECK ((reply_id IS NOT NULL AND reply_username IS NOT NULL AND reply_text IS NOT NULL AND reply_time IS NOT NULL)
        OR (source = 'manual' AND reply_id IS NULL AND reply_username IS NULL AND reply_text IS NULL AND reply_time IS NULL))
    )`);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS owner_reply_progress (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1), through INTEGER NOT NULL, ties_until INTEGER
    )`);
    if (ctx.storage.sql.exec("SELECT 1 FROM pragma_table_info('owner_reply_progress') WHERE name = 'ties_until'").toArray().length === 0) {
      ctx.storage.sql.exec("ALTER TABLE owner_reply_progress ADD COLUMN ties_until INTEGER");
    }
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS owner_replies_seen (
      reply_id TEXT PRIMARY KEY NOT NULL, expires_at INTEGER NOT NULL, applied INTEGER NOT NULL DEFAULT 0
    )`);
    if (ctx.storage.sql.exec("SELECT 1 FROM pragma_table_info('owner_replies_seen') WHERE name = 'applied'").toArray().length === 0) {
      ctx.storage.sql.exec("ALTER TABLE owner_replies_seen ADD COLUMN applied INTEGER NOT NULL DEFAULT 0");
    }
  }

  decisions(declarations: readonly Declaration[]): (DisplayStop | null)[] {
    return this.#decisions(declarations, false);
  }

  #decisions(declarations: readonly Declaration[], singleChoiceOnly: boolean): (DisplayStop | null)[] {
    const owners = new Map<string, OwnerChoice | undefined>();
    return declarations.map(({ scopedId, username }) => {
      if (!owners.has(username)) owners.set(username, this.#ownerSetting(username));
      const owner = owners.get(username);
      if (singleChoiceOnly && (owner === undefined || owner.only === null)) return null;
      return displayStop(this.#category(scopedId, username), owner, scopedId);
    });
  }

  account(username: string, scopedIds: readonly string[]) {
    const setting = this.#ownerSetting(username);
    const stops = scopedIds.map((scopedId) => displayStop(this.#category(scopedId, username), setting, scopedId));
    const owner = setting === undefined ? null : {
      only: setting.only === null ? null : shortId(setting.only),
      date: dateOf(setting.setAt),
    };
    return { owner, stops };
  }

  ownerSettings() {
    return this.ctx.storage.sql.exec<OwnerRow>(
      `SELECT ${OWNER_COLUMNS} FROM owner_settings ORDER BY username`,
    ).toArray().map(({ username, only, source, setAt, settingId, replyId, replyUsername, replyText, replyTime }) => ({
      username, only: only === null ? null : shortId(only), source, date: dateOf(setAt), settingId,
      reply: replyId === null || replyUsername === null || replyText === null || replyTime === null
        ? null : { id: replyId, username: replyUsername, text: replyText, time: replyTime },
    }));
  }

  accountsChoosingOneCard(): string[] {
    return this.ctx.storage.sql.exec<{ username: string }>(
      "SELECT username FROM owner_settings WHERE only_scoped_id IS NOT NULL",
    ).toArray().map(({ username }) => username);
  }

  countHiddenBySingleChoices(declarations: readonly Declaration[]): number {
    const stops = this.#decisions(declarations, true);
    return stops.filter((stop) => stop === "account_owner").length;
  }

  #ownerSetting(username: string): OwnerRow | undefined {
    return this.ctx.storage.sql.exec<OwnerRow>(
      `SELECT ${OWNER_COLUMNS} FROM owner_settings WHERE username = ?`, username,
    ).toArray()[0];
  }

  list(): Stop[] {
    const rows = this.ctx.storage.sql.exec<{
      scopedId: string; ordinal: number; username: string; date: string; stopId: string; category: StopCategory;
      authority: string | null; reference: string | null; receivingUnit: string | null; receivedOn: string | null;
    }>(`SELECT scoped_id AS scopedId, ordinal, username, date, stop_id AS stopId, category, authority, reference,
      receiving_unit AS receivingUnit, received_on AS receivedOn
      FROM display_stops ORDER BY date DESC, scoped_id, username`);
    return rows.toArray().map(({ scopedId, ordinal, username, date, stopId, category, authority, reference, receivingUnit, receivedOn }) => ({
      stopId, ordinal, username, date, shortId: shortId(scopedId),
      ...(category === "official_document"
        ? { category, authority: authority!, reference: reference! }
        : { category, receivingUnit: receivingUnit!, receivedOn: receivedOn! }),
    }));
  }

  change(change: Change): Promise<ChangeResult> {
    return this.#serialize(() => this.#change(change));
  }

  pollReplies(settings: OwnerReplyPollSettings, time: number) {
    return this.#serialize(() => pollOwnerReplies(this.env, this.ctx.storage, settings, time));
  }

  #serialize<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.#changing.then(operation);
    this.#changing = result.catch(() => {});
    return result;
  }

  #category(scopedId: string, username: string): StopCategory | undefined {
    return this.ctx.storage.sql.exec<{ category: StopCategory }>(
      "SELECT category FROM display_stops WHERE scoped_id = ? AND username = ?", scopedId, username,
    ).toArray()[0]?.category;
  }

  protected get bucket(): R2Bucket {
    return this.env.DATA;
  }

  async #append({ date, action, category }: Audit): Promise<boolean> {
    const failed = await appendLine(this.bucket, KEY, JSON.stringify({ date, action, category }) + "\n", {
      cacheControl: "public, max-age=60",
      contentType: "application/x-ndjson",
    });
    if (failed === null) return true;
    console.error(JSON.stringify({ event: "display_stop_not_written", action, error: failed.name }));
    return false;
  }

  #writeOwnerSetting(setting: OwnerSetting, source: OwnerRow["source"], at: number): void {
    const { username, only, reply } = setting;
    this.ctx.storage.sql.exec(`INSERT INTO owner_settings
      (username, only_scoped_id, source, set_at, reply_id, reply_username, reply_text, reply_time, setting_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (username) DO UPDATE SET
      only_scoped_id = excluded.only_scoped_id, source = excluded.source, set_at = excluded.set_at,
      reply_id = excluded.reply_id, reply_username = excluded.reply_username, reply_text = excluded.reply_text,
      reply_time = excluded.reply_time, setting_id = excluded.setting_id`,
    username, only, source, at, reply?.id ?? null, reply?.username ?? null, reply?.text ?? null, reply?.time ?? null, crypto.randomUUID());
  }

  #advanceReplyProgress(at: number, tiesUntil: number): void {
    this.ctx.storage.sql.exec(`INSERT INTO owner_reply_progress (singleton, through, ties_until) VALUES (1, ?, ?)
      ON CONFLICT (singleton) DO UPDATE SET through = excluded.through, ties_until = excluded.ties_until
      WHERE excluded.through > owner_reply_progress.through`, at, tiesUntil);
  }

  protected replyProgressTime(): number {
    return Date.now();
  }

  #pruneReplies(time = this.replyProgressTime()): void {
    this.ctx.storage.sql.exec("DELETE FROM owner_replies_seen WHERE expires_at <= ?", time);
  }

  override alarm(): Promise<void> {
    return this.#serialize(async () => {
      this.#pruneReplies();
      const { next } = this.ctx.storage.sql.exec<{ next: number | null }>("SELECT min(expires_at) AS next FROM owner_replies_seen").one();
      if (next !== null) await this.ctx.storage.setAlarm(next);
    });
  }

  async #applyReply(change: ReplyChange): Promise<ChangeResult> {
    const { reply } = change;
    const sql = this.ctx.storage.sql;
    const at = Date.parse(reply.time);
    const receivedAt = this.replyProgressTime();
    this.#pruneReplies(receivedAt);
    const seen = sql.exec<{ applied: number }>("SELECT applied FROM owner_replies_seen WHERE reply_id = ?", reply.id).toArray()[0];
    const previous = this.#ownerSetting(reply.username);
    if (seen?.applied === 1 || previous?.replyId === reply.id) return "already_applied";
    if (seen !== undefined) return "unchanged";
    const progress = sql.exec<{ through: number; tiesUntil: number | null }>(
      "SELECT through, ties_until AS tiesUntil FROM owner_reply_progress WHERE singleton = 1",
    ).toArray()[0];
    if (progress !== undefined) {
      if (at < progress.through - RECENT_REPLY_MS) return "unchanged";
      // The initial timestamp is the conservative cutoff basis for a row from before ties_until.
      const tiesUntil = progress.tiesUntil ?? progress.through + RECENT_REPLY_MS;
      // After the IDs can expire, never replay the cutoff second. A different
      // reply first seen after this window must be posted again.
      if (at === progress.through && receivedAt >= tiesUntil) return "unchanged";
    }
    if (previous === undefined && progress !== undefined && at < progress.through) return "unchanged";
    const changeSetting = previous === undefined
      ? change.choice === "set"
      : at > previous.setAt || (at === previous.setAt &&
        (previous.replyId === null || compareReplyIds(reply.id, previous.replyId) > 0));
    const expiry = receivedAt + RECENT_REPLY_MS;
    const alarm = await this.ctx.storage.getAlarm();
    if (alarm === null || alarm > expiry) await this.ctx.storage.setAlarm(expiry);
    const action = change.choice === "clear" ? "clear" : "set";
    if (changeSetting && !(await this.#append({ date: dateOf(), action, category: "account_owner" }))) return "not_written";
    this.ctx.storage.transactionSync(() => {
      if (changeSetting) {
        if (change.choice === "clear") sql.exec("DELETE FROM owner_settings WHERE username = ?", reply.username);
        else this.#writeOwnerSetting({ username: reply.username, only: change.only, reply }, "reply", at);
      }
      this.#advanceReplyProgress(at, expiry);
      sql.exec("INSERT INTO owner_replies_seen (reply_id, expires_at, applied) VALUES (?, ?, ?)", reply.id, expiry, changeSetting ? 1 : 0);
    });
    return changeSetting ? "changed" : "unchanged";
  }

  async #change(change: Change): Promise<ChangeResult> {
    if (change.action === "apply_reply") return this.#applyReply(change);
    const at = now().getTime();
    const date = dateOf(at);
    const sql = this.ctx.storage.sql;
    if (change.action === "resume") {
      // A form rendered for an earlier stop cannot resume a new one for the same declaration.
      const previous = sql.exec<{ category: StopCategory }>("SELECT category FROM display_stops WHERE stop_id = ?", change.stopId).toArray()[0];
      if (previous === undefined) return "unchanged";
      if (!(await this.#append({ date, action: "resume", category: previous.category }))) return "not_written";
      sql.exec("DELETE FROM display_stops WHERE stop_id = ?", change.stopId);
    } else if (change.action === "stop") {
      const { scopedId, ordinal, username } = change.declaration;
      if (this.#category(scopedId, username) !== undefined) return "unchanged";
      const { evidence } = change;
      if (!(await this.#append({ date, action: "stop", category: evidence.category }))) return "not_written";
      sql.exec(`INSERT INTO display_stops
        (scoped_id, username, date, stop_id, ordinal, category, authority, reference, receiving_unit, received_on)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, scopedId, username, date, crypto.randomUUID(), ordinal, evidence.category,
      evidence.category === "official_document" ? evidence.authority : null,
      evidence.category === "official_document" ? evidence.reference : null,
      evidence.category === "police_report" ? evidence.receivingUnit : null,
      evidence.category === "police_report" ? evidence.receivedOn : null);
    } else if (change.action === "set") {
      const { username, only, reply } = change.setting;
      const previous = this.#ownerSetting(username);
      if (previous?.source === "manual" && previous.only === only && previous.replyId === (reply?.id ?? null) &&
          previous.replyTime === (reply?.time ?? null) && previous.replyText === (reply?.text ?? null)) return "unchanged";
      if (!(await this.#append({ date, action: "set", category: "account_owner" }))) return "not_written";
      this.#writeOwnerSetting(change.setting, "manual", reply === null ? at : Date.parse(reply.time));
    } else {
      const previous = sql.exec("SELECT 1 FROM owner_settings WHERE setting_id = ?", change.settingId).toArray()[0];
      if (previous === undefined) return "unchanged";
      if (!(await this.#append({ date, action: "clear", category: "account_owner" }))) return "not_written";
      this.ctx.storage.transactionSync(() => {
        sql.exec("DELETE FROM owner_settings WHERE setting_id = ?", change.settingId);
        this.#advanceReplyProgress(at, this.replyProgressTime() + RECENT_REPLY_MS);
      });
    }
    return "changed";
  }
}

export const displayStopsOf = (env: Env): DurableObjectStub<DisplayStops> => env.DISPLAY_STOPS.getByName("display-stops");
