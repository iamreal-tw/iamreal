import { DurableObject } from "cloudflare:workers";
import { sha256Hex } from "iamreal-protocol/bytes.ts";
import type { Impact, Selection } from "./admin/account-lookup.ts";
import type { PageCard } from "./page-data.ts";
import { prefixes } from "./pages/proof.ts";
import { proofLogOf } from "./proof-log.ts";
import { now } from "#target";
import { formatDay, taiwanDay } from "iamreal-protocol/date.ts";
import { shortId } from "iamreal-protocol/scoped-id.ts";
import { appendLine } from "./append-line.ts";
import { displayStop, type DisplayStop, type OwnerChoice, type StopCategory } from "./display-policy.ts";
import { PROOF_LOG_PAGE_REVALIDATE } from "./headers.ts";

export type Evidence = { readonly category: "official_document"; readonly authority: string; readonly reference: string };

export interface Declaration {
  readonly scopedId: string;
  readonly username: string;
}

/** An official stop in effect, as the admin lists it. */
export type ActiveStop = Evidence & { readonly shortId: string; readonly ordinal: number; readonly username: string; readonly date: string; readonly stopId: string };

/** What the maintainer asks of an official stop: one to make, by what the document names, or one to lift. */
export type OfficialAsk =
  | { readonly action: "stop"; readonly shortId: string; readonly username: string; readonly ordinal: number | null; readonly evidence: Evidence }
  | { readonly action: "resume"; readonly stopId: string };
/** How the pages treat one declaration: shown, or hidden by its account owner's setting or by an official stop. */
export type Shown = "shown" | "account_owner" | "official_document";
/** What an official stop or its lifting would do, as the admin shows it before and after. */
export interface OfficialReview {
  readonly action: "stop" | "resume";
  readonly target: { readonly shortId: string; readonly ordinal: number; readonly username: string; readonly current: boolean };
  readonly evidence: Evidence;
  readonly before: Shown;
  readonly after: Shown;
  /** The line the public file gets. */
  readonly line: Audit & { readonly action: "stop" | "resume" };
  readonly version: string;
  /** For a resume, the stop it lifts. */
  readonly stopId?: string;
}
export type OfficialAnswer =
  | { readonly status: 200; readonly review: OfficialReview; readonly done?: true }
  | { readonly status: 409 | 503; readonly review: OfficialReview; readonly problem: "stale" | "not_written" }
  | { readonly status: 404 | 409; readonly problem: "no_match" | "gone" | "already_stopped" }
  | { readonly status: 409; readonly problem: "ambiguous"; readonly ordinals: readonly number[] };

const shownOf = (stop: DisplayStop | null): Shown => stop === null ? "shown" : stop === "other" ? "official_document" : "account_owner";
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
type ReplyChange = { readonly action: "apply_reply"; readonly reply: OwnerReply } & (
  { readonly choice: "clear" } | { readonly choice: "set"; readonly only: string | null }
);
type Change = { readonly action: "stop"; readonly declaration: Declaration & { readonly ordinal: number }; readonly evidence: Evidence }
  | { readonly action: "resume"; readonly stopId: string }
  | { readonly action: "set"; readonly setting: OwnerSetting; readonly expected: string | null }
  | { readonly action: "clear"; readonly settingId: string }
  | ReplyChange;
type Audit = { readonly date: string } & (
  | { readonly action: "stop" | "resume"; readonly category: StopCategory }
  | { readonly action: "set" | "clear"; readonly category: "account_owner" }
);

const KEY = "display-stops.jsonl";
const OWNER_SETTINGS_KEY = "account-owner-settings.jsonl";
const OWNER_COLUMNS = `username, only_scoped_id AS "only", source, set_at AS setAt, setting_id AS settingId,
  reply_id AS replyId, reply_username AS replyUsername, reply_text AS replyText, reply_time AS replyTime`;
const RECENT_REPLY_MS = 24 * 60 * 60 * 1000;
const OWNER_SETTINGS_RETRY_MS = 5_000;
const dateOf = (at = now().getTime()) => formatDay(taiwanDay(at));

function summary({ only, setAt }: Pick<OwnerRow, "only" | "setAt">) {
  return { only: only === null ? null : shortId(only), date: dateOf(setAt) };
}

export async function ownerCard(env: Env, username: string, shortId: string): Promise<string | null> {
  const { cards } = await proofLogOf(env).pageCards(shortId);
  const matches = cards.filter((card) => card.history.some((row) => row.platform === "threads" && row.after === username));
  return matches.length === 1 ? matches[0]!.scopedId : null;
}

export class DisplayStops extends DurableObject<Env> {
  #changing: Promise<unknown> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS display_stops (
      scoped_id TEXT NOT NULL, username TEXT NOT NULL, date TEXT NOT NULL,
      stop_id TEXT NOT NULL UNIQUE, ordinal INTEGER NOT NULL,
      category TEXT NOT NULL CHECK (category = 'official_document'),
      authority TEXT NOT NULL, reference TEXT NOT NULL,
      PRIMARY KEY (scoped_id, username)
    )`);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS owner_settings (
      username TEXT PRIMARY KEY NOT NULL, only_scoped_id TEXT,
      source TEXT NOT NULL CHECK (source IN ('reply', 'manual')), set_at INTEGER NOT NULL,
      reply_id TEXT, reply_username TEXT, reply_text TEXT, reply_time TEXT, setting_id TEXT NOT NULL UNIQUE,
      CHECK ((reply_id IS NOT NULL AND reply_username IS NOT NULL AND reply_text IS NOT NULL AND reply_time IS NOT NULL)
        OR (source = 'manual' AND reply_id IS NULL AND reply_username IS NULL AND reply_text IS NULL AND reply_time IS NULL))
    )`);
    this.removeNoteDate();
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS owner_reply_progress (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1), through INTEGER NOT NULL
    )`);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS owner_replies_seen (
      reply_id TEXT PRIMARY KEY NOT NULL, expires_at INTEGER NOT NULL
    )`);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS owner_settings_publication (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1)
    )`);
  }

  protected removeNoteDate(): void {
    const sql = this.ctx.storage.sql;
    if (sql.exec<{ name: string }>("PRAGMA table_info(owner_settings)").toArray().some(row => row.name === "note_date")) {
      sql.exec("ALTER TABLE owner_settings DROP COLUMN note_date");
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
    const owner = setting === undefined ? null : summary(setting);
    return { owner, stops };
  }

  protected get logEnv(): Env {
    return this.env;
  }

  // Read the live declarations inside the same queue as manual changes,
  // replies and document stops. Never derive impact from overview counts.
  reviewOwner(username: string, selection: Selection, expected: string | null) {
    return this.#serialize(async () => {
      const { choice } = selection;
      const only = choice === "only" ? await ownerCard(this.logEnv, username, selection.only) : null;
      const { cards } = await proofLogOf(this.logEnv).pageAccount("threads", username);
      const ids = cards.map(card => card.scopedId);
      const previous = this.#ownerSetting(username);
      const categories = ids.map(id => this.#category(id, username));
      const target = choice === "clear" ? undefined : { only };
      const labels = prefixes(ids);
      const visible = (owner: OwnerChoice | undefined) =>
        labels.filter((_, i) => displayStop(categories[i], owner, ids[i]!) === null);
      const before = {
        username, visible: visible(previous),
        setting: previous ? summary(previous) : null,
      };
      // A lost receipt still needs a current account read if the match has changed.
      const source = previous?.source ?? null;
      if (choice === "only" && only === null) return { error: "not_unique", before, source };
      const after = visible(target);
      const state = [this.logEnv.PROOF_LOG_OBJECT_NAME, username, choice, only, previous?.settingId, ids, categories];
      const version = await sha256Hex(new TextEncoder().encode(JSON.stringify(state)));
      const from = new Set(before.visible);
      const to = new Set(after);
      const impact: Impact = {
        before, source, choice, after, version, declarations: ids.length, previousAbsent: !!previous?.only && !ids.includes(previous.only),
        selected: only === null ? null : shortId(only), selectedAbsent: only !== null && !ids.includes(only),
        hidden: before.visible.filter(id => !to.has(id)),
        shown: after.filter(id => !from.has(id)),
        limited: labels.filter((_, i) => categories[i] !== undefined),
        available: previous?.only !== target?.only,
        pending: this.#ownerSettingsPending(),
      };
      if (expected === null) return { status: 200, impact };
      if (expected !== version || !impact.available) return { status: 409, impact };
      const at = now().getTime();
      const result = await this.#change(target === undefined
        ? { action: "clear", settingId: previous!.settingId }
        : { action: "set", setting: { username, only: target.only, reply: null }, expected: previous?.settingId ?? null }, at);
      if (result !== "changed") return { status: result === "unchanged" ? 409 : 503, impact };
      return { status: 200, impact: { ...impact, pending: this.#ownerSettingsPending() }, at };
    });
  }

  /**
   * Previews an official stop or its lifting, or with `expected`, the version
   * of the preview the maintainer confirmed, makes it if nothing it depends on
   * has changed since: the card and account matched, the stop, the account
   * owner's setting, and the date of the public line. Read and written in the
   * same queue as every other change of display.
   */
  reviewOfficial(ask: OfficialAsk, expected: string | null): Promise<OfficialAnswer> {
    return this.#serialize(async () => {
      const at = now().getTime();
      const sql = this.ctx.storage.sql;
      let scopedId: string, ordinal: number, username: string, evidence: Evidence, stopId: string | null = null, candidates: string[];
      let matched: PageCard | undefined;
      if (ask.action === "resume") {
        const row = sql.exec<{ scopedId: string; ordinal: number; username: string; authority: string; reference: string }>(
          "SELECT scoped_id AS scopedId, ordinal, username, authority, reference FROM display_stops WHERE stop_id = ?", ask.stopId,
        ).toArray()[0];
        if (row === undefined) return { status: 404, problem: "gone" };
        ({ scopedId, ordinal, username } = row);
        evidence = { category: "official_document", authority: row.authority, reference: row.reference };
        stopId = ask.stopId;
        candidates = [scopedId];
      } else {
        ({ username, evidence } = ask);
        const { cards } = await proofLogOf(this.logEnv).pageCards(ask.shortId);
        const declared = cards.filter(card => card.history.some(row => row.platform === "threads" && (row.before === username || row.after === username)));
        const matches = declared.filter(card => ask.ordinal === null || card.ordinal === ask.ordinal);
        if (matches.length !== 1) {
          return declared.length > 1 ? { status: 409, problem: "ambiguous", ordinals: declared.map(card => card.ordinal).sort((a, b) => a - b) } : { status: 404, problem: "no_match" };
        }
        ({ scopedId, ordinal } = matches[0]!);
        candidates = declared.map(card => card.scopedId);
        matched = matches[0]!;
        if (this.#category(scopedId, username) !== undefined) return { status: 409, problem: "already_stopped" };
      }
      const card = matched ?? (await proofLogOf(this.logEnv).pageCards(shortId(scopedId))).cards.find(card => card.scopedId === scopedId);
      const current = card?.slots.some(slot => slot.platform === "threads" && slot.current === username) ?? false;
      const owner = this.#ownerSetting(username);
      const before = shownOf(displayStop(this.#category(scopedId, username), owner, scopedId));
      const after = shownOf(displayStop(ask.action === "stop" ? "official_document" : undefined, owner, scopedId));
      const line = { date: dateOf(at), action: ask.action, category: "official_document" } as const;
      const state = [this.logEnv.PROOF_LOG_OBJECT_NAME, ask.action, scopedId, ordinal, username, evidence, stopId, candidates, current, owner?.settingId ?? null, before, line];
      const version = await sha256Hex(new TextEncoder().encode(JSON.stringify(state)));
      const review: OfficialReview = {
        action: ask.action, target: { shortId: shortId(scopedId), ordinal, username, current }, evidence, before, after, line, version,
        ...(stopId === null ? {} : { stopId }),
      };
      if (expected === null) return { status: 200, review };
      if (expected !== version) return { status: 409, review, problem: "stale" };
      const result = await this.#change(stopId === null
        ? { action: "stop", declaration: { scopedId, ordinal, username }, evidence }
        : { action: "resume", stopId }, at);
      if (result === "not_written") return { status: 503, review, problem: "not_written" };
      // The version covers every row #change reads, and the queue is this one: it cannot be unchanged here.
      if (result === "unchanged") return { status: 409, review, problem: "stale" };
      return { status: 200, review, done: true };
    });
  }

  ownerSettings() {
    return this.ctx.storage.sql.exec<Pick<OwnerRow, "username" | "only" | "source" | "setAt">>(
      'SELECT username, only_scoped_id AS "only", source, set_at AS setAt FROM owner_settings ORDER BY username',
    ).toArray().map(({ username, only, source, setAt }) => ({
      username, ...summary({ only, setAt }), source,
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

  list(): ActiveStop[] {
    const rows = this.ctx.storage.sql.exec<{
      scopedId: string; ordinal: number; username: string; date: string; stopId: string; category: StopCategory;
      authority: string; reference: string;
    }>(`SELECT scoped_id AS scopedId, ordinal, username, date, stop_id AS stopId, category, authority, reference
      FROM display_stops ORDER BY date DESC, scoped_id, username`);
    return rows.toArray().map(({ scopedId, ordinal, username, date, stopId, category, authority, reference }) => ({
      stopId, ordinal, username, date, shortId: shortId(scopedId), category, authority, reference,
    }));
  }

  change(change: Change): Promise<"changed" | "unchanged" | "not_written"> {
    return this.#serialize(() => this.#change(change));
  }

  ensureOwnerSettingsPublished(): Promise<void> {
    return this.#serialize(async () => {
      if (!this.#ownerSettingsPending() && await this.bucket.head(OWNER_SETTINGS_KEY) !== null) return;
      await this.#armAlarm(Date.now() + OWNER_SETTINGS_RETRY_MS);
      this.#markOwnerSettingsPending();
      await this.#publishOwnerSettings();
    });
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

  async #armAlarm(at: number): Promise<void> {
    const alarm = await this.ctx.storage.getAlarm();
    if (alarm === null || alarm > at) await this.ctx.storage.setAlarm(at);
  }

  #ownerSettingsPending(): boolean {
    return this.ctx.storage.sql.exec("SELECT 1 FROM owner_settings_publication").toArray().length !== 0;
  }

  #markOwnerSettingsPending(): void {
    this.ctx.storage.sql.exec("INSERT OR IGNORE INTO owner_settings_publication (singleton) VALUES (1)");
  }

  async #publishOwnerSettings(): Promise<void> {
    const sql = this.ctx.storage.sql;
    const rows = sql.exec<Pick<OwnerRow, "username" | "only" | "setAt">>(
      'SELECT username, only_scoped_id AS "only", set_at AS setAt FROM owner_settings ORDER BY username COLLATE BINARY',
    );
    const body = rows.toArray().map(({ username, only, setAt }) =>
      JSON.stringify({ platform: "threads", username, only, date: dateOf(setAt) }) + "\n").join("");
    try {
      await this.bucket.put(OWNER_SETTINGS_KEY, body, {
        httpMetadata: { cacheControl: PROOF_LOG_PAGE_REVALIDATE, contentType: "application/x-ndjson" },
      });
    } catch (error) {
      console.error(JSON.stringify({ event: "owner_settings_not_published", error: error instanceof Error ? error.name : "unknown" }));
      return;
    }
    sql.exec("DELETE FROM owner_settings_publication");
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

  #advanceReplyProgress(at: number): void {
    this.ctx.storage.sql.exec(`INSERT INTO owner_reply_progress (singleton, through) VALUES (1, ?)
      ON CONFLICT (singleton) DO UPDATE SET through = max(through, excluded.through)`, at);
  }

  #pruneReplies(): void {
    this.ctx.storage.sql.exec("DELETE FROM owner_replies_seen WHERE expires_at <= ?", Date.now());
  }

  override alarm(): Promise<void> {
    return this.#serialize(async () => {
      this.#pruneReplies();
      if (this.#ownerSettingsPending()) await this.#publishOwnerSettings();
      const { next: replyExpiry } = this.ctx.storage.sql.exec<{ next: number | null }>(
        "SELECT min(expires_at) AS next FROM owner_replies_seen",
      ).one();
      const next = this.#ownerSettingsPending()
        ? Math.min(replyExpiry ?? Infinity, Date.now() + OWNER_SETTINGS_RETRY_MS)
        : replyExpiry;
      if (next !== null) await this.ctx.storage.setAlarm(next);
    });
  }

  async #applyReply(change: ReplyChange): Promise<"changed" | "unchanged" | "not_written"> {
    const { reply } = change;
    const sql = this.ctx.storage.sql;
    const at = Date.parse(reply.time);
    this.#pruneReplies();
    const through = sql.exec<{ through: number }>("SELECT through FROM owner_reply_progress WHERE singleton = 1").toArray()[0]?.through;
    if (through !== undefined && at < through - RECENT_REPLY_MS) return "unchanged";
    if (sql.exec("SELECT 1 FROM owner_replies_seen WHERE reply_id = ?", reply.id).toArray().length !== 0) return "unchanged";

    const previous = this.#ownerSetting(reply.username);
    if (previous?.replyId === reply.id) return "unchanged";
    // The poller sends replies in time order. Without an active setting, a
    // late reply, including a timestamp tied with the cursor, must not
    // recreate a setting after a cancellation.
    const changeSetting = previous === undefined
      ? change.choice === "set" && (through === undefined || at > through)
      : at >= previous.setAt;
    const expiry = Date.now() + RECENT_REPLY_MS;
    const action = change.choice === "clear" ? "clear" : "set";
    await this.#armAlarm(changeSetting ? Date.now() + OWNER_SETTINGS_RETRY_MS : expiry);
    if (changeSetting && !(await this.#append({ date: dateOf(), action, category: "account_owner" }))) return "not_written";
    this.ctx.storage.transactionSync(() => {
      if (changeSetting) {
        if (change.choice === "clear") sql.exec("DELETE FROM owner_settings WHERE username = ?", reply.username);
        else this.#writeOwnerSetting({ username: reply.username, only: change.only, reply }, "reply", at);
        this.#markOwnerSettingsPending();
      }
      this.#advanceReplyProgress(at);
      sql.exec("INSERT INTO owner_replies_seen (reply_id, expires_at) VALUES (?, ?)", reply.id, expiry);
    });
    if (changeSetting) await this.#publishOwnerSettings();
    return changeSetting ? "changed" : "unchanged";
  }

  async #change(change: Change, at = now().getTime()): Promise<"changed" | "unchanged" | "not_written"> {
    if (change.action === "apply_reply") return this.#applyReply(change);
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
        (scoped_id, username, date, stop_id, ordinal, category, authority, reference)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, scopedId, username, date, crypto.randomUUID(), ordinal, evidence.category,
      evidence.authority, evidence.reference);
    } else if (change.action === "set") {
      const { username, only } = change.setting;
      const previous = this.#ownerSetting(username);
      if ((previous?.settingId ?? null) !== change.expected) return "unchanged";
      if (previous?.source === "manual" && previous.only === only && previous.replyId === null) return "unchanged";
      // The pending marker and the setting commit together. An alarm is
      // already waiting if this request stops before the R2 write.
      await this.#armAlarm(Date.now() + OWNER_SETTINGS_RETRY_MS);
      if (!(await this.#append({ date, action: "set", category: "account_owner" }))) return "not_written";
      this.ctx.storage.transactionSync(() => {
        this.#writeOwnerSetting(change.setting, "manual", at);
        this.#markOwnerSettingsPending();
      });
      await this.#publishOwnerSettings();
    } else {
      const previous = sql.exec("SELECT 1 FROM owner_settings WHERE setting_id = ?", change.settingId).toArray()[0];
      if (previous === undefined) return "unchanged";
      await this.#armAlarm(Date.now() + OWNER_SETTINGS_RETRY_MS);
      if (!(await this.#append({ date, action: "clear", category: "account_owner" }))) return "not_written";
      this.ctx.storage.transactionSync(() => {
        sql.exec("DELETE FROM owner_settings WHERE setting_id = ?", change.settingId);
        this.#advanceReplyProgress(at);
        this.#markOwnerSettingsPending();
      });
      await this.#publishOwnerSettings();
    }
    return "changed";
  }
}

export const displayStopsOf = (env: Env): DurableObjectStub<DisplayStops> => env.DISPLAY_STOPS.getByName("display-stops");
