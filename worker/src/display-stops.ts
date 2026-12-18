import { DurableObject } from "cloudflare:workers";
import { sha256Hex } from "iamreal-protocol/bytes.ts";
import type { Impact, Selection } from "./admin/account-lookup.ts";
import { prefixes } from "./pages/proof.ts";
import { proofLogOf } from "./proof-log.ts";
import { now } from "#target";
import { formatDay, taiwanDay } from "iamreal-protocol/date.ts";
import { shortId } from "iamreal-protocol/scoped-id.ts";
import { appendLine } from "./append-line.ts";
import { PROOF_LOG_PAGE_REVALIDATE } from "./headers.ts";

/** An account owner's choice: no card may show the account, or only the one named. */
export type OwnerChoice = { readonly only: string | null };

/**
 * Whether an account owner's choice keeps the account off a card's pages. It
 * decides display only: the proof log and its published files never ask it.
 */
export const hiddenOn = (card: string, owner: OwnerChoice | undefined): boolean => owner !== undefined && owner.only !== card;

export interface Declaration {
  readonly scopedId: string;
  readonly username: string;
}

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
type Change = { readonly action: "set"; readonly setting: OwnerSetting; readonly expected: string | null }
  | { readonly action: "clear"; readonly settingId: string }
  | ReplyChange;
type Audit = { readonly date: string; readonly action: "set" | "clear" };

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
    // What was kept of the stops by official document (#1946): nothing reads it.
    ctx.storage.sql.exec("DROP TABLE IF EXISTS display_stops");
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

  /** Whether each declaration's account is hidden on its card, by the account owner's setting. */
  hidden(declarations: readonly Declaration[]): boolean[] {
    const owners = new Map<string, OwnerChoice | undefined>();
    return declarations.map(({ scopedId, username }) => {
      if (!owners.has(username)) owners.set(username, this.#ownerSetting(username));
      return hiddenOn(scopedId, owners.get(username));
    });
  }

  account(username: string, scopedIds: readonly string[]) {
    const setting = this.#ownerSetting(username);
    const owner = setting === undefined ? null : summary(setting);
    return { owner, hidden: scopedIds.map((scopedId) => hiddenOn(scopedId, setting)) };
  }

  protected get logEnv(): Env {
    return this.env;
  }

  // Read the live declarations inside the same queue as manual changes
  // and replies. Never derive impact from overview counts.
  reviewOwner(username: string, selection: Selection, expected: string | null) {
    return this.#serialize(async () => {
      const { choice } = selection;
      const only = choice === "only" ? await ownerCard(this.logEnv, username, selection.only) : null;
      const { cards } = await proofLogOf(this.logEnv).pageAccount("threads", username);
      const ids = cards.map(card => card.scopedId);
      const previous = this.#ownerSetting(username);
      const target = choice === "clear" ? undefined : { only };
      const labels = prefixes(ids);
      const visible = (owner: OwnerChoice | undefined) =>
        labels.filter((_, i) => !hiddenOn(ids[i]!, owner));
      const before = {
        username, visible: visible(previous),
        setting: previous ? summary(previous) : null,
      };
      // A lost receipt still needs a current account read if the match has changed.
      const source = previous?.source ?? null;
      if (choice === "only" && only === null) return { error: "not_unique", before, source };
      const after = visible(target);
      const state = [this.logEnv.PROOF_LOG_OBJECT_NAME, username, choice, only, previous?.settingId, ids];
      const version = await sha256Hex(new TextEncoder().encode(JSON.stringify(state)));
      const from = new Set(before.visible);
      const to = new Set(after);
      const impact: Impact = {
        before, source, choice, after, version, declarations: ids.length, previousAbsent: !!previous?.only && !ids.includes(previous.only),
        selected: only === null ? null : shortId(only), selectedAbsent: only !== null && !ids.includes(only),
        hidden: before.visible.filter(id => !to.has(id)),
        shown: after.filter(id => !from.has(id)),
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

  // A restart also invalidates a snapshot in progress.
  #displayVersion = crypto.randomUUID();

  displayVersion(): string {
    return this.#displayVersion;
  }

  /** The same full IDs used by hidden(), without private details or abbreviated IDs. */
  displayChoices() {
    const owners = this.ctx.storage.sql.exec<Pick<OwnerRow, "username" | "only">>(
      'SELECT username, only_scoped_id AS "only" FROM owner_settings ORDER BY username',
    ).toArray();
    return { owners, version: this.#displayVersion };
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

  /** Of the declarations of accounts whose owner allows one card, how many are hidden. */
  countHiddenBySingleChoices(declarations: readonly Declaration[]): number {
    const choosing = new Set(this.accountsChoosingOneCard());
    return this.hidden(declarations.filter(({ username }) => choosing.has(username))).filter(Boolean).length;
  }

  #ownerSetting(username: string): OwnerRow | undefined {
    return this.ctx.storage.sql.exec<OwnerRow>(
      `SELECT ${OWNER_COLUMNS} FROM owner_settings WHERE username = ?`, username,
    ).toArray()[0];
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
    this.#displayVersion = crypto.randomUUID();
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

  async #append({ date, action }: Audit): Promise<boolean> {
    const failed = await appendLine(this.bucket, KEY, JSON.stringify({ date, action, category: "account_owner" }) + "\n", {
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
    if (changeSetting && !(await this.#append({ date: dateOf(), action }))) return "not_written";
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
    if (change.action === "set") {
      const { username, only } = change.setting;
      const previous = this.#ownerSetting(username);
      if ((previous?.settingId ?? null) !== change.expected) return "unchanged";
      if (previous?.source === "manual" && previous.only === only && previous.replyId === null) return "unchanged";
      // The pending marker and the setting commit together. An alarm is
      // already waiting if this request stops before the R2 write.
      await this.#armAlarm(Date.now() + OWNER_SETTINGS_RETRY_MS);
      if (!(await this.#append({ date, action: "set" }))) return "not_written";
      this.ctx.storage.transactionSync(() => {
        this.#writeOwnerSetting(change.setting, "manual", at);
        this.#markOwnerSettingsPending();
      });
      await this.#publishOwnerSettings();
    } else {
      const previous = sql.exec("SELECT 1 FROM owner_settings WHERE setting_id = ?", change.settingId).toArray()[0];
      if (previous === undefined) return "unchanged";
      await this.#armAlarm(Date.now() + OWNER_SETTINGS_RETRY_MS);
      if (!(await this.#append({ date, action: "clear" }))) return "not_written";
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
