import { DurableObject } from "cloudflare:workers";
import { now } from "#target";
import { formatDay, taiwanDay } from "iamreal-protocol/date.ts";
import { shortId } from "iamreal-protocol/scoped-id.ts";
import { appendLine } from "./append-line.ts";
import { displayStop, type DisplayStop, type OwnerChoice, type StopCategory } from "./display-policy.ts";

export type Evidence =
  | { readonly category: "official_document"; readonly authority: string; readonly reference: string }
  | { readonly category: "police_report"; readonly receivingUnit: string; readonly receivedOn: string };

export interface Declaration {
  readonly scopedId: string;
  readonly username: string;
}

type Stop = Evidence & { readonly shortId: string; readonly ordinal: number; readonly username: string; readonly date: string; readonly stopId: string };
export type OwnerSetting = OwnerChoice & { readonly username: string; readonly repliedOn: string; readonly replyUrl: string };
type StoredOwnerSetting = OwnerSetting & { readonly settingId: string };
type Change = { readonly action: "stop"; readonly declaration: Declaration & { readonly ordinal: number }; readonly evidence: Evidence }
  | { readonly action: "resume"; readonly stopId: string }
  | { readonly action: "set"; readonly setting: OwnerSetting }
  | { readonly action: "clear"; readonly settingId: string };
type Audit = { readonly date: string } & (
  | { readonly action: "stop" | "resume"; readonly category: StopCategory }
  | { readonly action: "set" | "clear"; readonly category: "account_owner" }
);

const KEY = "display-stops.jsonl";
const OWNER_COLUMNS = 'username, only_scoped_id AS "only", replied_on AS repliedOn, reply_url AS replyUrl, setting_id AS settingId';
const dateOf = () => formatDay(taiwanDay(now().getTime()));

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
      replied_on TEXT NOT NULL, reply_url TEXT NOT NULL, setting_id TEXT NOT NULL UNIQUE
    )`);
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
      repliedOn: setting.repliedOn,
      replyUrl: setting.replyUrl,
    };
    return { owner, stops };
  }

  ownerSettings() {
    return this.ctx.storage.sql.exec<StoredOwnerSetting>(
      `SELECT ${OWNER_COLUMNS} FROM owner_settings ORDER BY username`,
    ).toArray().map((setting) => ({ ...setting, only: setting.only === null ? null : shortId(setting.only) }));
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

  #ownerSetting(username: string): StoredOwnerSetting | undefined {
    return this.ctx.storage.sql.exec<StoredOwnerSetting>(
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

  change(change: Change): Promise<"changed" | "unchanged" | "not_written"> {
    const result = this.#changing.then(() => this.#change(change));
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

  async #change(change: Change): Promise<"changed" | "unchanged" | "not_written"> {
    const date = dateOf();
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
      const { username, only, repliedOn, replyUrl } = change.setting;
      const previous = this.#ownerSetting(username);
      if (previous && (repliedOn < previous.repliedOn || (only === previous.only && repliedOn === previous.repliedOn && replyUrl === previous.replyUrl))) return "unchanged";
      if (!(await this.#append({ date, action: "set", category: "account_owner" }))) return "not_written";
      sql.exec(`INSERT INTO owner_settings (username, only_scoped_id, replied_on, reply_url, setting_id)
        VALUES (?, ?, ?, ?, ?) ON CONFLICT (username) DO UPDATE SET only_scoped_id = excluded.only_scoped_id,
        replied_on = excluded.replied_on, reply_url = excluded.reply_url, setting_id = excluded.setting_id`,
      username, only, repliedOn, replyUrl, crypto.randomUUID());
    } else {
      const previous = sql.exec("SELECT 1 FROM owner_settings WHERE setting_id = ?", change.settingId).toArray()[0];
      if (previous === undefined) return "unchanged";
      if (!(await this.#append({ date, action: "clear", category: "account_owner" }))) return "not_written";
      sql.exec("DELETE FROM owner_settings WHERE setting_id = ?", change.settingId);
    }
    return "changed";
  }
}

export const displayStopsOf = (env: Env): DurableObjectStub<DisplayStops> => env.DISPLAY_STOPS.getByName("display-stops");
