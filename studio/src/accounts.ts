// The object that keeps the designers' accounts (README.md, "帳號、驗證碼、
// 登入狀態"): one object for the environment, its state in SQLite, which
// nothing reads but this Worker. The tables include:
//
// - `accounts`: email, confirmed Threads username, creation time and
//   designer number. Older accounts keep their previous registration data.
// - `threads_confirmations`: Threads confirmation codes and request times; the
//   code is cleared when a request is decided or another claim wins. An
//   approved change keeps its confirmation time until publication settles.
// - `codes`: hash, expiry and failed tries for an email's one-time code,
//   along with the Threads username from a new registration.
// - `disabled`: the emails whose accounts a maintainer disabled, each as a
//   hash, with when. The account itself is deleted: the hash is all that stays, so that the email logs in no
//   more and signs up no more. It is not made with a day or a secret:
//   whoever reads this storage can tell whether an email they know of was
//   disabled, and that is all (README.md says so).
// - `kept`: the UTC hour in which a work review notice was last attempted.
// - `sessions`: a login, as the hash of the cookie's token, with its email
//   and when it runs out (SESSION_MS after the login).
// - `sends`: how many mails of a code were sent in a day (Taiwan's), to one
//   email, from one network and in all; the email and the network as hashes
//   made with the day,
//   and no day but today's (`#sweep`). How many pictures an account uploaded
//   in the day is counted here too, by its designer number.
// - `works`: the works (#769; work.ts), the listed ones too (#771), each with
//   the designer number of its account, what its designer said of it, how
//   well the words can be read on it, and its way through review (#770;
//   SUBMISSION_COLUMNS).
// - `series`: the series works were saved into, each with its designer
//   number and its name, and the code the back end gave it once a work of it
//   is listed (#771), for as long as a work is in it.
// - `pictures`: the pictures of the works (work.ts, `Pictures`), in parts of
//   PART_BYTES, as a row holds 2 MB at the most. Of a listed work the whole
//   picture is deleted: it is in the public data.
//
// The works are in this object and in no bucket: there is no address they
// could be read at without the Worker, and an account that is disabled, or
// a work that is deleted, goes with its pictures in one transaction. A
// method of them takes the token of a session and answers only for the works
// of the account it logs in; but the ones the review pages ask (`inReview`,
// `pictureInReview`, `approveWork`, `returnWork`, `toList`, `wasListed`,
// `notListed`), which take none and answer only for works in review or approved.
//
// Only hashes of email codes and session tokens are kept. A token is 32 random bytes: its
// hash tells nothing. A code is six digits: whoever reads this storage can
// try the million of them against the hash, within the ten minutes the code
// lasts; the hash keeps a code out of what a listing of the table shows, and
// that is all it does (README.md says so).
//
// The time is the caller's (`time`, milliseconds), from the Worker's clock.
// Only the alarm goes by the object's own: it is set for the next midnight
// in Taiwan by the real time (an alarm rings by no other), and sweeps then.
import { SHADE_LEVELS, storedShade } from "../../worker/src/face-shade.ts";
import { DurableObject } from "cloudflare:workers";
import { now } from "#target";
import { sendMail } from "./mail.ts";
import { generatedDesigner } from "../../worker/src/generated-id.ts";
import type { Account, Listed, Listing, NewOnes, PendingConfirmation, Signup, ThreadsConfirmation, ThreadsRegistration } from "./account.ts";
import type { CodeLimits, StudioSetting } from "./setting.ts";
import { type AppearanceContrasts, type Approval, type InReview, type PictureKind, type Pictures, type Series, type SeriesChoice, UPLOADS_PER_DAY, type UploadRefusal, WORKS_MOST, WORKS_MOST_ALL, type Work, type WorkFields, type WorkState, appearanceOf, mayChange, missingOf } from "./work.ts";
import { hex, TERMS_SHA256 } from "./terms.ts";
import { SERIES_NAME_MOST, isSeriesCode, isWords } from "../../worker/src/face-list.ts";
import { confirmThreads } from "./threads.ts";
import type { AskedByStudio, DesignerThreadsChange, ListingQuery, Publication, PublicationQuery, RelistGrant, Rename, Organize, PublicSeries, ReviewCounts, StudioWork } from "../../worker/src/studio-listing.ts";
import type { DraftUploadResult } from "./uploads.ts";

/** How long a code lasts: 10 minutes. */
export const CODE_MS = 10 * 60 * 1000;
/** How many wrong tries a code has: at the fifth it is gone. */
export const CODE_TRIES = 5;
/** How long a login lasts: 30 days. */
export const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
/**
 * What came of asking for a code: over one of the day's limits, and nothing
 * is to be sent; a code, to be mailed; or, for an email with no account that
 * did not come from the sign-up form, the mail that says it is not
 * registered; or, for an email whose account was disabled, the mail that
 * says so, from either form. A mail goes out every way but the first, so
 * that the answer and the time it takes say nothing of whether the email
 * has an account, or had one that was disabled.
 */
export type CodeAsked = { readonly kind: "limited" } | { readonly kind: "code"; readonly code: string } | { readonly kind: "not_registered" } | { readonly kind: "disabled" };

export type EmailCodeAsked = "gone" | "email_taken" | "limited" | { readonly code: string };
export type EmailChanged = "gone" | "email_taken" | "code" | { readonly previousEmail: string };

/** The key in `sends` of how many pictures a designer uploaded. */
const uploadsOf = (designer: string): string => `uploads:${designer}`;

/** The most bytes of a picture in one row: 1 MiB. */
const PART_BYTES = 1024 * 1024;

const sha256 = async (text: string): Promise<string> => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));

/** The hash a code is kept as: of the email and the code, so that one hash is not every email's. */
const codeHash = (email: string, code: string): Promise<string> => sha256(`studio-code\n${email}\n${code}`);
/** The hash a session's token is kept as. */
const tokenHash = (token: string): Promise<string> => sha256(`studio-session\n${token}`);

/** The hash a disabled email is kept as. */
const disabledHash = (email: string): Promise<string> => sha256(`studio-disabled\n${email}`);

/** Whether two hashes are the same, in the same time whichever digit differs. */
function sameHash(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Six random digits, each code as likely as any other. */
function newCode(): string {
  const one = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(one);
    // 4,294,000,000 is the largest multiple of a million a Uint32 holds: a value from there on would make the low codes likelier.
    if (one[0]! < 4_294_000_000) return String(one[0]! % 1_000_000).padStart(6, "0");
  }
}

/** A new session's token: 32 random bytes, as base64url. */
function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const DAY_MS = 24 * 60 * 60 * 1000;
const THREADS_CODE_MS = 7 * DAY_MS;
const THREADS_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** The alphabet has 32 characters, so every character is equally likely. */
function newThreadsCode(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (byte) => THREADS_ALPHABET[byte % THREADS_ALPHABET.length]).join("");
}

const TAIWAN_MS = 8 * 60 * 60 * 1000;

/** The first midnight in Taiwan after `time`. */
const nextMidnight = (time: number): number => (Math.floor((time + TAIWAN_MS) / DAY_MS) + 1) * DAY_MS - TAIWAN_MS;

/** The day of a time in Taiwan (UTC+8, no summer time), `YYYY-MM-DD`: the day the limits of mails count by, so that 明天 on the page is the designer's tomorrow. */
const dayOf = (time: number): string => new Date(time + TAIWAN_MS).toISOString().slice(0, 10);

interface WorkRow extends Record<string, SqlStorageValue> {
  id: string;
  name: string;
  ink: string;
  shade: number;
  subjects: string;
  contrasts: string;
  appearance_contrasts: string | null;
  picture_version: number;
  revision: number;
  state: string;
  submitted: number | null;
  terms: string | null;
  reason: string | null;
  reason_rules: string | null;
  takedown_for: string | null;
  listed: number | null;
  listed_code: string | null;
  picture: string | null;
  series: string | null;
  series_name: string | null;
  series_label: string | null;
}

const workOfRow = (r: WorkRow): Work => ({
  id: r.id,
  name: r.name,
  ink: r.ink as Work["ink"],
  shade: storedShade(r.shade) ?? "none",
  subjects: JSON.parse(r.subjects) as Work["subjects"],
  contrasts: JSON.parse(r.contrasts) as Work["contrasts"],
  appearanceContrasts: r.appearance_contrasts === null ? undefined : JSON.parse(r.appearance_contrasts) as AppearanceContrasts,
  revision: r.revision,
  pictureVersion: r.picture_version,
  state: r.state as WorkState,
  series: r.series === null || r.series_name === null ? null : {
    id: r.series, name: r.series_name,
    ...(r.series_label && r.series_label !== r.series_name ? { label: r.series_label } : {}),
  },
  submitted: r.submitted,
  terms: r.terms,
  reason: r.reason,
  reasonRules: r.reason_rules === null ? [] : JSON.parse(r.reason_rules) as readonly string[],
  ...(r.takedown_for === null ? {} : { takedownFor: r.takedown_for }),
  listed: r.listed === null || r.listed_code === null || r.picture === null ? null : { at: r.listed, code: r.listed_code, picture: r.picture },
});
type SeriesProblem = "series" | "series_duplicate" | "series_pending";

/** What `workOfRow` reads, of WORK_TABLES. Only the public code of a listed face is read for its designer. */
const SERIES_LABEL = "CASE WHEN s.code IS NOT NULL AND EXISTS (SELECT 1 FROM series t WHERE t.designer = s.designer AND t.name = s.name AND t.id != s.id) THEN s.name || '（' || s.code || '）' ELSE s.name END";
const WORK_COLUMNS = "w.id AS id, w.name AS name, w.ink AS ink, w.shade AS shade, w.subjects AS subjects, w.contrasts AS contrasts, w.appearance_contrasts AS appearance_contrasts, w.picture_version AS picture_version, w.revision AS revision, w.state AS state, w.submitted AS submitted, w.terms AS terms, w.reason AS reason, w.reason_rules AS reason_rules, w.takedown_for AS takedown_for, w.listed AS listed, CASE WHEN w.state = 'listed' THEN w.code END AS listed_code, w.picture AS picture, w.series AS series, s.name AS series_name, " + SERIES_LABEL + " AS series_label";
const WORK_TABLES = "works w LEFT JOIN series s ON s.id = w.series";

/** What submitting a work came to: `locked` for one that is submitted already, `changed` for one that is not the one the page showed, `missing` for one that lacks something (work.ts, `missingOf`). */
export type Submitted = "submitted" | "locked" | "changed" | "missing";

/**
 * What is kept of a work's way through review, each a column of `works`:
 * its state; the series it was submitted into; when its designer submitted
 * it, which is when they agreed to the terms, and which terms those were
 * (terms.ts); whether a mail told the maintainers of it; why it was
 * returned; what a maintainer said when it was approved, its subjects
 * apart, which take the place of the designer's; and when the back end
 * listed it and where its picture is in the public data (#771). `code` is
 * the face's from then on, whoever made it.
 */
export const SUBMISSION_COLUMNS = { state: "TEXT NOT NULL DEFAULT 'draft'", series: "TEXT", submitted: "INTEGER", terms: "TEXT", told: "INTEGER NOT NULL DEFAULT 0", reason: "TEXT", reason_rules: "TEXT", takedown_for: "TEXT", code: "TEXT", listed: "INTEGER", picture: "TEXT" } as const;

type ThreadsChange = { email: string } | "saved" | "confirmation_updated" | "gone" | "threads_taken" | "no_proof" | "proof_unavailable" | "change_pending" | "change_choose_other" | "change_stale" | "change_unavailable";

type ThreadsChangeForm = "request" | "renew" | "cancel";
type ThreadsPublication = "changed" | "no_proof" | "change_unavailable";

/** Private inventory for the local rehearsal only. No designer, email or
 * draft contents leave the accounts object. A withdrawal kept submitted. */
export type LegacyWork = {
  id: string;
  revision: number;
  state: WorkState | "withdrawn";
  code: string | null;
  takedown_for: string | null;
};

export function legacyInventory(sql: SqlStorage): LegacyWork[] {
  return sql.exec<LegacyWork>(`SELECT id, revision, code, takedown_for,
    CASE WHEN state = 'draft' AND submitted IS NOT NULL THEN 'withdrawn' ELSE state END AS state
    FROM works ORDER BY id`).toArray();
}

/** No migration on startup. Only the test build exposes this operation.
 * Compare the revision again after the lookup, including for owner edits. */
export function returnLegacyDraft(sql: SqlStorage, work: LegacyWork): boolean {
  const state = work.state === "withdrawn" ? "draft" : work.state;
  return sql.exec(`UPDATE works SET state = 'draft', submitted = NULL, terms = NULL, code = NULL, revision = revision + 1
    WHERE id = ? AND revision = ? AND state = ? AND submitted IS NOT NULL AND listed IS NULL`,
    work.id, work.revision, state).rowsWritten === 1;
}

export class Accounts extends DurableObject<Env> {
  // Keep each designer’s updates in order across the service call and account disabling.
  #accountChanges = new Map<string, Promise<unknown>>();

  #oneAccountChange<T>(designer: string, change: () => Promise<T>): Promise<T> {
    const done = (this.#accountChanges.get(designer) ?? Promise.resolve()).then(change);
    const settled = done.catch(() => {});
    this.#accountChanges.set(designer, settled);
    void settled.then(() => {
      if (this.#accountChanges.get(designer) === settled) this.#accountChanges.delete(designer);
    });
    return done;
  }

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const sql = ctx.storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS accounts (email TEXT PRIMARY KEY, name TEXT NOT NULL, link TEXT NOT NULL, state TEXT NOT NULL, created INTEGER NOT NULL) WITHOUT ROWID");
    sql.exec("CREATE TABLE IF NOT EXISTS codes (email TEXT PRIMARY KEY, hash TEXT NOT NULL, expires INTEGER NOT NULL, tries INTEGER NOT NULL, name TEXT, link TEXT) WITHOUT ROWID");
    sql.exec("CREATE TABLE IF NOT EXISTS email_changes (designer TEXT PRIMARY KEY, email TEXT NOT NULL, hash TEXT NOT NULL, expires INTEGER NOT NULL, tries INTEGER NOT NULL) WITHOUT ROWID");
    sql.exec("CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, email TEXT NOT NULL, expires INTEGER NOT NULL) WITHOUT ROWID");
    sql.exec("CREATE INDEX IF NOT EXISTS sessions_email ON sessions (email)");
    sql.exec("CREATE TABLE IF NOT EXISTS unresolved_threads (threads TEXT PRIMARY KEY, designer TEXT NOT NULL) WITHOUT ROWID");
    sql.exec("CREATE TABLE IF NOT EXISTS sends (day TEXT NOT NULL, key TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, key)) WITHOUT ROWID");
    sql.exec("CREATE TABLE IF NOT EXISTS disabled (hash TEXT PRIMARY KEY, at INTEGER NOT NULL) WITHOUT ROWID");
    sql.exec("CREATE TABLE IF NOT EXISTS kept (name TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID");
    sql.exec(`CREATE TABLE IF NOT EXISTS publications (
      operation TEXT PRIMARY KEY, work TEXT NOT NULL, revision INTEGER NOT NULL, confirmed INTEGER NOT NULL,
      terms TEXT NOT NULL, snapshot TEXT NOT NULL, result TEXT NOT NULL, UNIQUE(work, revision)
    ) WITHOUT ROWID`);
    sql.exec("CREATE TABLE IF NOT EXISTS works (id TEXT PRIMARY KEY, designer TEXT NOT NULL, made INTEGER NOT NULL, name TEXT NOT NULL, ink TEXT NOT NULL, shade INTEGER NOT NULL, subjects TEXT NOT NULL, contrasts TEXT NOT NULL, revision INTEGER NOT NULL) WITHOUT ROWID");
    sql.exec("CREATE INDEX IF NOT EXISTS works_designer ON works (designer)");
    sql.exec(`CREATE TABLE IF NOT EXISTS draft_uploads (
      designer TEXT NOT NULL, operation TEXT NOT NULL, work TEXT UNIQUE, PRIMARY KEY (designer, operation)
    ) WITHOUT ROWID`);
    sql.exec("CREATE TABLE IF NOT EXISTS series (id TEXT PRIMARY KEY, designer TEXT NOT NULL, name TEXT NOT NULL) WITHOUT ROWID");
    sql.exec("CREATE TABLE IF NOT EXISTS pictures (work TEXT NOT NULL, kind TEXT NOT NULL, part INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY (work, kind, part))");
    if (sql.exec("SELECT 1 FROM pragma_table_info('works') WHERE name = 'organizing'").toArray().length === 0) sql.exec("ALTER TABLE works ADD COLUMN organizing TEXT");
    if (sql.exec("SELECT 1 FROM pragma_table_info('works') WHERE name = 'renaming'").toArray().length === 0) sql.exec("ALTER TABLE works ADD COLUMN renaming TEXT");
    if (sql.exec("SELECT 1 FROM pragma_table_info('works') WHERE name = 'appearance_contrasts'").toArray().length === 0) sql.exec("ALTER TABLE works ADD COLUMN appearance_contrasts TEXT");
    if (sql.exec("SELECT 1 FROM pragma_table_info('works') WHERE name = 'picture_version'").toArray().length === 0) sql.exec("ALTER TABLE works ADD COLUMN picture_version INTEGER NOT NULL DEFAULT 1");
    // Version the image and invalidate its measurements even on releases that predate comparison.
    sql.exec("CREATE TRIGGER IF NOT EXISTS clear_appearance_contrasts AFTER DELETE ON pictures WHEN OLD.kind = 'whole' AND OLD.part = 0 BEGIN UPDATE works SET appearance_contrasts = NULL, picture_version = picture_version + 1 WHERE id = OLD.work; END");
    // An object made before the review pages has accounts without `told`: none of them was told of.
    if (sql.exec("SELECT 1 FROM pragma_table_info('accounts') WHERE name = 'told'").toArray().length === 0) sql.exec("ALTER TABLE accounts ADD COLUMN told INTEGER NOT NULL DEFAULT 0");
    this.numberAccounts();
    // Keep old account and code columns so the migration never drops existing data.
    for (const table of ["accounts", "codes"]) {
      if (sql.exec(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = 'threads'`).toArray().length === 0) sql.exec(`ALTER TABLE ${table} ADD COLUMN threads TEXT`);
    }
    if (sql.exec("SELECT 1 FROM pragma_table_info('accounts') WHERE name = 'pending_threads'").toArray().length === 0) sql.exec("ALTER TABLE accounts ADD COLUMN pending_threads TEXT");
    sql.exec("CREATE UNIQUE INDEX IF NOT EXISTS accounts_pending_threads ON accounts (pending_threads)");
    if (sql.exec("SELECT 1 FROM pragma_table_info('accounts') WHERE name = 'threads_revision'").toArray().length === 0) sql.exec("ALTER TABLE accounts ADD COLUMN threads_revision INTEGER NOT NULL DEFAULT 0");
    this.migrateThreadsConfirmation();
    this.migrateContactNotice();
    this.submittable();
  }

  /** Tracks whether the current notice was shown to an existing account. */
  protected migrateContactNotice(): void {
    const sql = this.ctx.storage.sql;
    if (sql.exec("SELECT 1 FROM pragma_table_info('accounts') WHERE name = 'contact_notice_shown'").toArray().length === 0) {
      sql.exec("ALTER TABLE accounts ADD COLUMN contact_notice_shown INTEGER NOT NULL DEFAULT 0");
    }
  }

  /** Existing Threads names become requests; designer numbers, sessions and works stay intact. */
  migrateThreadsConfirmation(): void {
    const sql = this.ctx.storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS threads_confirmations (designer TEXT NOT NULL, threads TEXT NOT NULL, code TEXT, requested INTEGER NOT NULL, outcome TEXT, confirmed INTEGER, PRIMARY KEY (designer, threads), UNIQUE (threads, code)) WITHOUT ROWID");
    this.ctx.storage.transactionSync(() => {
      if (sql.exec("SELECT 1 FROM pragma_table_info('threads_confirmations') WHERE name = 'confirmed'").toArray().length === 0) {
        sql.exec("ALTER TABLE threads_confirmations ADD COLUMN confirmed INTEGER");
      }
      if (sql.exec("SELECT 1 FROM pragma_table_info('accounts') WHERE name = 'threads_confirmed'").toArray().length !== 0) return;
      sql.exec("ALTER TABLE accounts ADD COLUMN threads_confirmed INTEGER");
      sql.exec("DROP INDEX IF EXISTS accounts_threads");
      sql.exec("CREATE UNIQUE INDEX accounts_confirmed_threads ON accounts (threads) WHERE threads_confirmed IS NOT NULL");
      const time = now().getTime();
      for (const row of sql.exec<{ designer: string; threads: string }>("SELECT designer, threads FROM accounts WHERE threads IS NOT NULL").toArray()) {
        this.#issueThreadsCode(row.designer, row.threads, time);
      }
    });
  }

  #issueThreadsCode(designer: string, threads: string, time: number): void {
    const sql = this.ctx.storage.sql;
    let code: string;
    do {
      code = newThreadsCode();
    } while (sql.exec("SELECT 1 FROM threads_confirmations WHERE threads = ? AND code = ?", threads, code).toArray().length !== 0);
    sql.exec(
      `INSERT INTO threads_confirmations (designer, threads, code, requested) VALUES (?, ?, ?, ?)
       ON CONFLICT (designer, threads) DO UPDATE SET code = excluded.code, requested = excluded.requested, outcome = NULL, confirmed = NULL`,
      designer, threads, code, time,
    );
  }

  #threadsRequest(designer: string, threads: string): { code: string | null; requested: number; outcome: string | null; confirmed: number | null } | undefined {
    return this.ctx.storage.sql.exec<{ code: string | null; requested: number; outcome: string | null; confirmed: number | null }>(
      "SELECT code, requested, outcome, confirmed FROM threads_confirmations WHERE designer = ? AND threads = ?",
      designer, threads,
    ).toArray()[0];
  }

  #threadsConfirmationStatus(designer: string, threads: string, time: number): ThreadsRegistration {
    const row = this.#threadsRequest(designer, threads);
    if (row?.outcome === "rejected") return { status: "rejected" };
    if (row?.outcome === "taken" || this.#threadsConfirmedByAnother(threads, designer)) return { status: "taken" };
    if (this.#threadsReservedByAnother(threads, designer)) return { status: "reserved" };
    if (row?.code == null || row.requested + THREADS_CODE_MS <= time) return { status: "expired" };
    return { status: "waiting", code: row.code };
  }

  #matchesThreadsRequest({ designer, threads, requested, code }: ThreadsConfirmation, time: number): boolean {
    const row = this.#threadsRequest(designer, threads);
    if (row?.code == null || row.requested !== requested || row.requested + THREADS_CODE_MS <= time) return false;
    const encode = new TextEncoder();
    return crypto.subtle.timingSafeEqual(encode.encode(row.code), encode.encode(code));
  }

  #invalidateThreadsCode(designer: string, threads: string, outcome: "rejected" | null): void {
    const sql = this.ctx.storage.sql;
    if (outcome === null) sql.exec("DELETE FROM threads_confirmations WHERE designer = ? AND threads = ?", designer, threads);
    else sql.exec("UPDATE threads_confirmations SET code = NULL, outcome = ? WHERE designer = ? AND threads = ?", outcome, designer, threads);
  }

  async renewThreadsCode(token: string, time: number): Promise<boolean> {
    const session = await tokenHash(token);
    const sql = this.ctx.storage.sql;
    const account = sql.exec<{ designer: string; threads: string }>(
      `SELECT a.designer, a.threads FROM sessions s JOIN accounts a ON a.email = s.email
       WHERE s.hash = ? AND s.expires > ? AND a.threads IS NOT NULL AND a.threads_confirmed IS NULL`, session, time,
    ).toArray()[0];
    if (account === undefined) return false;
    const { designer, threads } = account;
    const { status } = this.#threadsConfirmationStatus(designer, threads, time);
    if (status !== "waiting" && status !== "expired") return false;
    this.#issueThreadsCode(designer, threads, time);
    return true;
  }

  async threadsConfirmationRequests(time: number): Promise<PendingConfirmation[]> {
    return this.ctx.storage.sql.exec<PendingConfirmation & Record<string, SqlStorageValue>>(
      `SELECT c.designer, c.threads, c.code, c.requested, CASE WHEN a.threads_confirmed IS NOT NULL THEN a.threads END AS previous FROM threads_confirmations c
       JOIN accounts a ON a.designer = c.designer
       AND ((a.threads_confirmed IS NULL AND a.threads = c.threads) OR (a.threads_confirmed IS NOT NULL AND a.threads <> c.threads AND (a.pending_threads IS NULL OR a.pending_threads = c.threads)))
       WHERE c.code IS NOT NULL AND c.requested > ? ORDER BY c.requested, c.designer`, time - THREADS_CODE_MS,
    ).toArray().filter(({ designer, threads }) => !this.#threadsTaken(threads, designer));
  }

  /** Both decisions apply only to the request and code the maintainer saw. */
  async decideThreadsConfirmation(request: ThreadsConfirmation, confirmed: boolean): Promise<{ email: string } | null | Exclude<ThreadsPublication, "changed">> {
    const sql = this.ctx.storage.sql;
    const { designer, threads } = request;
    return this.#oneAccountChange(designer, async () => {
      const time = now().getTime();
      const account = this.ctx.storage.transactionSync(() => {
        const account = sql.exec<{ email: string; threads: string; threads_confirmed: number | null; pending_threads: string | null }>(
          "SELECT email, threads, threads_confirmed, pending_threads FROM accounts WHERE designer = ?", designer,
        ).toArray()[0];
        if (account === undefined || this.#threadsTaken(threads, designer) || !this.#matchesThreadsRequest(request, time)) return null;
        const changing = account.threads_confirmed !== null;
        if (changing) {
          if (account.threads === threads || (account.pending_threads !== null && account.pending_threads !== threads)) return null;
        } else if (account.threads !== threads) {
          return null;
        }
        if (changing && this.#hasCompetingUnresolvedName(designer, threads)) return null;
        if (!confirmed) {
          this.#invalidateThreadsCode(designer, threads, "rejected");
        } else if (changing) {
          // Reserve only after the maintainer has confirmed the current code.
          sql.exec("UPDATE accounts SET pending_threads = ? WHERE designer = ?", threads, designer);
          sql.exec("UPDATE threads_confirmations SET code = NULL, confirmed = ? WHERE designer = ? AND threads = ?", time, designer, threads);
        } else {
          sql.exec("UPDATE accounts SET threads_confirmed = ? WHERE designer = ?", time, designer);
          this.#threadsClaimed(designer, threads);
        }
        return { email: account.email, publish: confirmed && changing, alreadyPending: account.pending_threads !== null };
      });
      if (account === null) return null;
      if (account.publish) {
        const result = await this.#publishThreadsChange(designer, threads, time, account.alreadyPending);
        if (result !== "changed") return result;
      }
      return { email: account.email };
    });
  }

  #threadsClaimed(designer: string, threads: string): void {
    this.#invalidateThreadsCode(designer, threads, null);
    // Losing requests must stay invalid even when the winner later frees the name.
    this.ctx.storage.sql.exec("UPDATE threads_confirmations SET code = NULL, outcome = 'taken' WHERE threads = ? AND code IS NOT NULL", threads);
  }

  /** An object made before works were submitted (#770), or listed (#771), has works without what is kept of that: each is a draft, or not listed. Public for the test build's door to it. */
  submittable(): void {
    const sql = this.ctx.storage.sql;
    const has = new Set(sql.exec<{ name: string }>("SELECT name FROM pragma_table_info('works')").toArray().map((c) => c.name));
    for (const [name, type] of Object.entries(SUBMISSION_COLUMNS)) if (!has.has(name)) sql.exec(`ALTER TABLE works ADD COLUMN ${name} ${type}`);
    // The code the back end gives a series (#771): none has one before a work of it is listed.
    if (sql.exec("SELECT 1 FROM pragma_table_info('series') WHERE name = 'code'").toArray().length === 0) sql.exec("ALTER TABLE series ADD COLUMN code TEXT");
    // Historical public series may share a name. Preserve their private keys and all references.
    if (sql.exec("SELECT 1 FROM pragma_index_list('series') WHERE origin = 'u'").toArray().length) {
      this.ctx.storage.transactionSync(() => {
        sql.exec("CREATE TABLE series_by_id (id TEXT PRIMARY KEY, designer TEXT NOT NULL, name TEXT NOT NULL, code TEXT) WITHOUT ROWID");
        sql.exec("INSERT INTO series_by_id SELECT id, designer, name, code FROM series");
        sql.exec("DROP TABLE series");
        sql.exec("ALTER TABLE series_by_id RENAME TO series");
      });
    }
  }

  /** An object made before designer numbers (#919) has accounts without one: each gets its own. Public for the test build's door to it. */
  numberAccounts(): void {
    const sql = this.ctx.storage.sql;
    if (sql.exec("SELECT 1 FROM pragma_table_info('accounts') WHERE name = 'designer'").toArray().length === 0) sql.exec("ALTER TABLE accounts ADD COLUMN designer TEXT");
    sql.exec("CREATE UNIQUE INDEX IF NOT EXISTS accounts_designer ON accounts (designer)");
    for (const { email } of sql.exec<{ email: string }>("SELECT email FROM accounts WHERE designer IS NULL").toArray()) sql.exec("UPDATE accounts SET designer = ? WHERE email = ?", this.#newDesigner(), email);
  }

  /** A designer number no account has now. One that an account deleted since had is not known here any more; that the 36^8 of them give it again is not looked for. */
  #newDesigner(): string {
    for (;;) {
      const designer = generatedDesigner();
      if (this.ctx.storage.sql.exec("SELECT 1 FROM accounts WHERE designer = ?", designer).toArray().length === 0) return designer;
    }
  }

  async #codeCounts(email: string, network: string | null, day: string, limits: CodeLimits): Promise<[string, number][]> {
    return [
      [`email:${await sha256(`studio-email\n${day}\n${email}`)}`, limits.perEmail],
      ...(network === null ? [] : ([[`network:${await sha256(`studio-network\n${day}\n${network}`)}`, limits.perNetwork]] as [string, number][])),
      ["all", limits.all],
    ];
  }

  #spendCode(day: string, counted: readonly [string, number][]): boolean {
    const sql = this.ctx.storage.sql;
    for (const [key, most] of counted) {
      const sent = sql.exec<{ n: number }>("SELECT n FROM sends WHERE day = ? AND key = ?", day, key).toArray()[0]?.n ?? 0;
      if (sent >= most) return false;
    }
    for (const [key] of counted) sql.exec("INSERT INTO sends (day, key, n) VALUES (?, ?, 1) ON CONFLICT (day, key) DO UPDATE SET n = n + 1", day, key);
    return true;
  }

  /**
   * Asks for a code for `email` (already in its one spelling), from
   * `network` (null for a request that is not counted by network), with what
   * the sign-up form said or null from the login form. Counts the mail
   * against the day's three limits first; over one, nothing is counted or
   * kept. A new code takes the place of the email's earlier one. What the
   * sign-up form said is kept with the code only when the email has no
   * account: an account's name is not changed by signing up again. An
   * email whose account was disabled gets no code, from either form, and
   * nothing of the form is kept: the mail that says so is counted as any.
   */
  async askCode(email: string, network: string | null, signup: Signup | null, time: number, limits: CodeLimits): Promise<CodeAsked> {
    const sql = this.ctx.storage.sql;
    const day = dayOf(time);
    const counted = await this.#codeCounts(email, network, day, limits);
    const code = newCode();
    const hash = await codeHash(email, code);
    const disabled = await disabledHash(email);
    await this.#sweepDaily();

    this.#sweep(time);
    if (!this.#spendCode(day, counted)) return { kind: "limited" };
    if (sql.exec("SELECT 1 FROM disabled WHERE hash = ?", disabled).toArray().length > 0) {
      sql.exec("DELETE FROM codes WHERE email = ?", email);
      return { kind: "disabled" };
    }
    const registered = sql.exec("SELECT 1 FROM accounts WHERE email = ?", email).toArray().length > 0;
    if (!registered && signup === null) {
      // What a sign-up form said of this email goes with its code: whoever asks to log in is not held to what another typed.
      sql.exec("DELETE FROM codes WHERE email = ?", email);
      return { kind: "not_registered" };
    }
    const kept = registered ? null : signup;
    sql.exec("INSERT OR REPLACE INTO codes (email, hash, expires, tries, threads) VALUES (?, ?, ?, 0, ?)", email, hash, time + CODE_MS, kept?.threads ?? null);
    return { kind: "code", code };
  }

  /** Forgets `code` of `email`: its mail could not be sent. The mail stays counted. Only that code: one asked for since, whose mail went, stays. */
  async dropCode(email: string, code: string): Promise<void> {
    this.ctx.storage.sql.exec("DELETE FROM codes WHERE email = ? AND hash = ?", email, await codeHash(email, code));
  }

  /** A correct code logs in once and creates an account only from the sign-up it belongs to. */
  async tryCode(email: string, code: string, signup: Signup | null, time: number, notice: { shownAtSignup: boolean; showAtLogin: boolean }): Promise<{ token: string; registered: boolean; showContactNotice: boolean } | "contact_notice" | null> {
    const sql = this.ctx.storage.sql;
    const tried = await codeHash(email, code);
    const token = newToken();
    const session = await tokenHash(token);

    this.#sweep(time);
    const row = sql.exec<{ hash: string; tries: number; threads: string | null }>(
      "SELECT hash, tries, threads FROM codes WHERE email = ?", email,
    ).toArray()[0];
    if (row === undefined) return null;
    if (!sameHash(row.hash, tried)) {
      if (row.tries + 1 >= CODE_TRIES) sql.exec("DELETE FROM codes WHERE email = ?", email);
      else sql.exec("UPDATE codes SET tries = tries + 1 WHERE email = ?", email);
      return null;
    }
    const account = sql.exec<{ contact_notice_shown: number }>("SELECT contact_notice_shown FROM accounts WHERE email = ?", email).toArray()[0];
    return this.ctx.storage.transactionSync(() => {
      if (account === undefined) {
        if (signup === null || signup.threads !== row.threads) return null;
        if (!notice.shownAtSignup) return "contact_notice";
        const designer = this.#newDesigner();
        sql.exec("INSERT INTO accounts (email, name, link, state, created, told, designer, threads, contact_notice_shown) VALUES (?, '', '', 'approved', ?, 0, ?, ?, 1)", email, time, designer, signup.threads);
        this.#issueThreadsCode(designer, signup.threads, time);
      }
      const showContactNotice = notice.showAtLogin && account?.contact_notice_shown === 0;
      if (showContactNotice) sql.exec("UPDATE accounts SET contact_notice_shown = 1 WHERE email = ?", email);
      sql.exec("DELETE FROM codes WHERE email = ?", email);
      sql.exec("INSERT INTO sessions (hash, email, expires) VALUES (?, ?, ?)", session, email, time + SESSION_MS);
      return { token, registered: account === undefined, showContactNotice };
    });
  }

  /** Email changes share send limits and expiry with login, with their own code and a confirmed account. */
  async askEmailChange(token: string, email: string, network: string | null, time: number, limits: CodeLimits): Promise<EmailCodeAsked> {
    const session = await tokenHash(token);
    const code = newCode();
    const day = dayOf(time);
    const [counted, hash, disabled] = await Promise.all([
      this.#codeCounts(email, network, day, limits),
      codeHash(email, code),
      disabledHash(email),
    ]);
    await this.#sweepDaily();
    const account = this.#sessionIdentity(session, time);
    if (account === null) return "gone";
    this.#sweep(time);
    if (!this.#spendCode(day, counted)) return "limited";
    if (this.#emailUnavailable(email, disabled)) return "email_taken";
    this.ctx.storage.sql.exec("INSERT OR REPLACE INTO email_changes (designer, email, hash, expires, tries) VALUES (?, ?, ?, ?, 0)", account.designer, email, hash, time + CODE_MS);
    return { code };
  }

  async dropEmailChange(token: string, email: string, code: string, time: number): Promise<void> {
    const [session, hash] = await Promise.all([tokenHash(token), codeHash(email, code)]);
    const account = this.#sessionIdentity(session, time);
    if (account !== null) this.ctx.storage.sql.exec("DELETE FROM email_changes WHERE designer = ? AND email = ? AND hash = ?", account.designer, email, hash);
  }

  #sessionIdentity(session: string, time: number, confirmed = true): { email: string; designer: string } | null {
    return this.ctx.storage.sql.exec<{ email: string; designer: string }>(
      "SELECT a.email, a.designer FROM sessions s JOIN accounts a ON a.email = s.email WHERE s.hash = ? AND s.expires > ? AND (? = 0 OR a.threads_confirmed IS NOT NULL)",
      session, time, Number(confirmed),
    ).toArray()[0] ?? null;
  }

  #emailUnavailable(email: string, hash: string): boolean {
    return this.ctx.storage.sql.exec("SELECT 1 FROM accounts WHERE email = ? UNION ALL SELECT 1 FROM disabled WHERE hash = ? LIMIT 1", email, hash).toArray().length > 0;
  }

  /** Moves the existing account in one transaction. Only the session making the change survives. */
  async changeEmail(token: string, email: string, code: string, time: number): Promise<EmailChanged> {
    const [session, tried, disabled] = await Promise.all([tokenHash(token), codeHash(email, code), disabledHash(email)]);
    const account = this.#sessionIdentity(session, time);
    if (account === null) return "gone";
    return this.#oneAccountChange(account.designer, async () => this.ctx.storage.transactionSync<EmailChanged>(() => {
      if (this.#sessionIdentity(session, time)?.email !== account.email) return "gone";
      const sql = this.ctx.storage.sql;
      const row = sql.exec<{ hash: string; tries: number }>(
        "SELECT hash, tries FROM email_changes WHERE designer = ? AND email = ? AND expires > ?", account.designer, email, time,
      ).toArray()[0];
      if (row === undefined) return "code";
      if (!sameHash(row.hash, tried)) {
        if (row.tries + 1 >= CODE_TRIES) sql.exec("DELETE FROM email_changes WHERE designer = ?", account.designer);
        else sql.exec("UPDATE email_changes SET tries = tries + 1 WHERE designer = ?", account.designer);
        return "code";
      }
      sql.exec("DELETE FROM email_changes WHERE designer = ?", account.designer);
      if (this.#emailUnavailable(email, disabled)) return "email_taken";
      sql.exec("UPDATE accounts SET email = ? WHERE designer = ?", email, account.designer);
      sql.exec("UPDATE sessions SET email = ? WHERE hash = ?", email, session);
      sql.exec("DELETE FROM sessions WHERE email = ?", account.email);
      sql.exec("DELETE FROM codes WHERE email IN (?, ?)", account.email, email);
      return { previousEmail: account.email };
    }));
  }

  #threadsConfirmedByAnother(threads: string, designer: string | null): boolean {
    return this.ctx.storage.sql.exec(
      "SELECT 1 FROM accounts WHERE threads = ? AND threads_confirmed IS NOT NULL AND designer IS NOT ?", threads, designer,
    ).toArray().length !== 0;
  }

  #threadsReservedByAnother(threads: string, designer: string | null): boolean {
    return this.ctx.storage.sql.exec(
      `SELECT 1 FROM accounts WHERE pending_threads = ?1 AND designer IS NOT ?2
       UNION ALL SELECT 1 FROM unresolved_threads WHERE threads = ?1 AND designer IS NOT ?2 LIMIT 1`, threads, designer,
    ).toArray().length !== 0;
  }

  #threadsTaken(threads: string, designer: string | null = null): boolean {
    return this.#threadsConfirmedByAnother(threads, designer) || this.#threadsReservedByAnother(threads, designer);
  }

  /** The account a non-expired session logs in. */
  async accountOf(token: string, time: number): Promise<Account | Listed | null> {
    const account = this.ctx.storage.sql.exec<{ email: string; threads: string | null; pending_threads: string | null; threads_revision: number; threads_confirmed: number | null; designer: string }>(
      `SELECT a.email, a.threads, a.pending_threads, a.threads_revision, a.threads_confirmed, a.designer FROM sessions s JOIN accounts a ON a.email = s.email WHERE s.hash = ? AND s.expires > ?`,
      await tokenHash(token), time,
    ).toArray()[0];
    if (account === undefined) return null;
    const { email, threads, pending_threads, threads_revision } = account;
    if (threads !== null && account.threads_confirmed === null) return { email, threads, registration: this.#threadsConfirmationStatus(account.designer, threads, time) };
    const pending = pending_threads === null ? undefined : {
      threads: pending_threads,
      confirmed: this.#threadsRequest(account.designer, pending_threads)?.confirmed != null,
    };
    const change = threads === null || pending?.confirmed ? undefined : this.#threadsChangeRequest(account.designer, threads);
    return {
      email, threads, designer: account.designer, threadsRevision: threads_revision,
      ...(pending === undefined ? {} : { pendingThreads: pending }),
      ...(change === undefined ? {} : { threadsChange: { threads: change, confirmation: this.#threadsConfirmationStatus(account.designer, change, time) } }),
    };
  }

  /** Completes a legacy account once, preserving its designer number and works. */
  async completeThreads(token: string, threads: string): Promise<"saved" | "gone"> {
    const hash = await tokenHash(token);
    const sql = this.ctx.storage.sql;
    const account = sql.exec<{ email: string; designer: string }>(
      "SELECT a.email, a.designer FROM sessions s JOIN accounts a ON a.email = s.email WHERE s.hash = ? AND s.expires > ? AND a.threads IS NULL",
      hash, now().getTime(),
    ).toArray()[0];
    if (account === undefined) return "gone";
    this.ctx.storage.transactionSync(() => {
      sql.exec("UPDATE accounts SET threads = ? WHERE email = ?", threads, account.email);
      this.#issueThreadsCode(account.designer, threads, now().getTime());
    });
    return "saved";
  }

  #threadsChangeRequest(designer: string, current: string): string | undefined {
    return this.ctx.storage.sql.exec<{ threads: string }>(
      "SELECT threads FROM threads_confirmations WHERE designer = ? AND threads <> ?", designer, current,
    ).toArray()[0]?.threads;
  }

  /** Request, replace or cancel a confirmation, or resume a write that already started. */
  async changeThreads(token: string, threads: string, revision: number, action: ThreadsChangeForm): Promise<ThreadsChange> {
    const hash = await tokenHash(token);
    const sql = this.ctx.storage.sql;
    const current = () => sql.exec<{ email: string; designer: string; threads: string; pending_threads: string | null; threads_revision: number }>(
      "SELECT a.email, a.designer, a.threads, a.pending_threads, a.threads_revision FROM sessions s JOIN accounts a ON a.email = s.email WHERE s.hash = ? AND s.expires > ? AND a.threads_confirmed IS NOT NULL",
      hash, now().getTime(),
    ).toArray()[0];
    const designer = current()?.designer;
    if (designer === undefined) return "gone";
    return this.#oneAccountChange(designer, async () => {
      const account = current();
      if (account === undefined) return "gone";
      if (revision !== account.threads_revision) return "change_stale";
      if (account.pending_threads !== null) {
        if (threads !== account.pending_threads) return "change_pending";
        const confirmed = this.#threadsRequest(designer, threads)?.confirmed;
        if (confirmed != null) {
          if (action !== "request") return "change_pending";
          const result = await this.#publishThreadsChange(designer, threads, confirmed, true);
          return result === "changed" ? { email: account.email } : result;
        }
        // A reservation from before DM confirmation still protects the uncertain write.
        // Require a code for that same name before asking the back end to reconcile it.
      }

      const previous = this.#threadsChangeRequest(designer, account.threads);
      if (action !== "request" && previous !== threads) return "change_stale";
      if (action !== "cancel") {
        if (threads === account.threads) return "saved";
        if (action === "request" && account.pending_threads === null) {
          const problem = await confirmThreads(this.env, threads);
          if (problem !== null) return problem;
          // The session may have ended and another account may have taken the name during the proof check.
          if (current() === undefined) return "gone";
        }
        if (this.#threadsTaken(threads, designer)) return "threads_taken";
        if (this.#hasCompetingUnresolvedName(designer, threads)) return "change_choose_other";
        // A defeated request stays invalid. A new request may be made after cancellation.
        if (action === "renew" && this.#threadsRequest(designer, threads)?.outcome !== null) return "change_stale";
      }

      this.ctx.storage.transactionSync(() => {
        if (previous !== undefined && (action === "cancel" || previous !== threads)) {
          this.#invalidateThreadsCode(designer, previous, null);
        }
        if (action !== "cancel") this.#issueThreadsCode(designer, threads, now().getTime());
        sql.exec("UPDATE accounts SET threads_revision = threads_revision + 1 WHERE designer = ?", designer);
      });
      return "confirmation_updated";
    });
  }

  #hasCompetingUnresolvedName(designer: string, threads: string): boolean {
    // A name already in the public file can be confirmed without writing. The file's
    // ETag would still allow a late write of another unresolved name in that case.
    return this.ctx.storage.sql.exec(
      `SELECT 1 FROM unresolved_threads WHERE designer = ?1 AND threads <> ?2
       AND EXISTS (SELECT 1 FROM unresolved_threads WHERE designer = ?1 AND threads = ?2) LIMIT 1`,
      designer, threads,
    ).toArray().length !== 0;
  }

  /** The reservation survives an uncertain reply so a retry can only publish the same name. */
  async #publishThreadsChange(designer: string, threads: string, confirmed: number, alreadyPending: boolean): Promise<ThreadsPublication> {
    let result: DesignerThreadsChange;
    try {
      result = await (this.env.BACK_END as unknown as AskedByStudio).changeDesignerThreads(designer, threads);
    } catch {
      return "change_unavailable";
    }
    if (result === "not_written") return "change_unavailable";
    const sql = this.ctx.storage.sql;
    this.ctx.storage.transactionSync(() => {
      if (result === "no_proof") {
        // An earlier bucket write could still arrive. Keep its name reserved until a later change is confirmed.
        if (alreadyPending) sql.exec("INSERT OR IGNORE INTO unresolved_threads (threads, designer) VALUES (?, ?)", threads, designer);
        this.#invalidateThreadsCode(designer, threads, null);
      } else {
        sql.exec("DELETE FROM unresolved_threads WHERE designer = ?", designer);
        this.#threadsClaimed(designer, threads);
      }
      sql.exec(
        "UPDATE accounts SET threads = COALESCE(?, threads), threads_confirmed = COALESCE(?, threads_confirmed), pending_threads = NULL, threads_revision = threads_revision + 1 WHERE designer = ?",
        result === "saved" ? threads : null, result === "saved" ? confirmed : null, designer,
      );
    });
    return result === "no_proof" ? "no_proof" : "changed";
  }

  /** Ends the session of a token: the cookie logs in no more, wherever a copy of it is. */
  async logout(token: string): Promise<void> {
    this.ctx.storage.sql.exec("DELETE FROM sessions WHERE hash = ?", await tokenHash(token));
  }

  /** The designer number of the confirmed account whose session has this hash, or null. */
  #confirmed(session: string, time: number): string | null {
    return this.#sessionIdentity(session, time)?.designer ?? null;
  }

  /** The works of a session's account, the newest first; none without a session of a confirmed one. */
  async works(token: string, time: number): Promise<Work[]> {
    const designer = this.#confirmed(await tokenHash(token), time);
    return this.ctx.storage.sql.exec<WorkRow>(`SELECT ${WORK_COLUMNS} FROM ${WORK_TABLES} WHERE w.designer = ? ORDER BY w.made DESC, w.id`, designer).toArray().map(workOfRow);
  }

  /** The work of this ID, if it is one of the session's account; null for any other, whether it is there or not. */
  async work(token: string, id: string, time: number): Promise<Work | null> {
    return this.#ownedWork(this.#confirmed(await tokenHash(token), time), id);
  }

  #ownedWork(designer: string | null, id: string): Work | null {
    const row = this.ctx.storage.sql.exec<WorkRow>(`SELECT ${WORK_COLUMNS} FROM ${WORK_TABLES} WHERE w.id = ? AND w.designer = ?`, id, designer).toArray()[0];
    return row === undefined ? null : workOfRow(row);
  }

  /** One immutable approval or receipt, scoped to the confirmed session
   * or to the Access-protected review page. Nothing of a draft crosses. */
  async listingQuery(id: string, viewer: { token: string; time: number } | "review"): Promise<ListingQuery | null> {
    const owner = viewer === "review" ? null : this.#confirmed(await tokenHash(viewer.token), viewer.time);
    if (owner === null && viewer !== "review") return null;
    const row = this.ctx.storage.sql.exec<{
      designer: string; code: string | null; state: string; listed: number | null; picture: string | null;
    }>(`SELECT w.designer, w.code, w.state, w.listed, w.picture FROM works w JOIN accounts a ON a.designer = w.designer
       WHERE w.id = ?1 AND (?2 IS NULL OR w.designer = ?2) AND a.threads IS NOT NULL AND a.threads_confirmed IS NOT NULL
       AND w.state IN ('approved', 'listed')`, id, owner).toArray()[0];
    if (!row) return null;
    const { designer, code } = row;
    if (row.state === "approved") {
      const sha256 = hex(await crypto.subtle.digest("SHA-256", this.#picture(id, "whole") as Uint8Array<ArrayBuffer>));
      return { id, designer, code, sha256, at: null };
    }
    const sha256 = /^faces\/([0-9a-f]{64})\.png$/.exec(row.picture ?? "")?.[1];
    if (!sha256 || code === null || row.listed === null) return null;
    return { id, designer, code, sha256, at: new Date(row.listed).toISOString().replace(".000Z", "Z") };
  }

  /** A work as `work` gives it, with one of its pictures. */
  async picture(token: string, id: string, kind: PictureKind, time: number): Promise<{ work: Work; bytes: Uint8Array } | null> {
    const work = this.#ownedWork(this.#confirmed(await tokenHash(token), time), id);
    return work === null ? null : { work, bytes: this.#picture(id, kind) };
  }

  /** A picture of a work, put together of its parts. */
  #picture(id: string, kind: PictureKind): Uint8Array {
    const parts = this.ctx.storage.sql.exec<{ bytes: ArrayBuffer }>("SELECT bytes FROM pictures WHERE work = ? AND kind = ? ORDER BY part", id, kind).toArray();
    const bytes = new Uint8Array(parts.reduce((n, p) => n + p.bytes.byteLength, 0));
    let at = 0;
    for (const part of parts) {
      bytes.set(new Uint8Array(part.bytes), at);
      at += part.bytes.byteLength;
    }
    return bytes;
  }

  #draftRoom(designer: string): { own: number; studio: number } {
    const { own, total } = this.ctx.storage.sql.exec<{ own: number; total: number }>(
      "SELECT COUNT(CASE WHEN designer = ? THEN 1 END) AS own, COUNT(*) AS total FROM works WHERE state != 'listed'",
      designer,
    ).one();
    return { own: WORKS_MOST - own, studio: WORKS_MOST_ALL - total };
  }

  /** Why another draft would not fit. Previously published works do not count. */
  #noRoom(designer: string): UploadRefusal | null {
    const { own, studio } = this.#draftRoom(designer);
    return own <= 0 ? "works" : studio <= 0 ? "studio_full" : null;
  }

  #uploadsToday(designer: string, time: number): number {
    return this.ctx.storage.sql.exec<{ n: number }>("SELECT n FROM sends WHERE day = ? AND key = ?", dayOf(time), uploadsOf(designer)).toArray()[0]?.n ?? 0;
  }

  #draftUploadResult(designer: string, operation: string | null): DraftUploadResult | null {
    if (operation === null) return null;
    const row = this.ctx.storage.sql.exec<{ id: string | null }>(
      "SELECT w.id FROM draft_uploads u LEFT JOIN works w ON w.id = u.work AND w.designer = u.designer WHERE u.designer = ? AND u.operation = ?",
      designer, operation,
    ).toArray()[0];
    // A late retry must not bring back a draft the designer deleted.
    return row === undefined ? null : row.id === null ? { deleted: true } : { id: row.id };
  }

  async draftUploadStatus(token: string, time: number, operation: string | null) {
    const designer = this.#confirmed(await tokenHash(token), time);
    if (designer === null) return null;
    const { own, studio } = this.#draftRoom(designer);
    return {
      drafts: Math.max(0, Math.min(own, studio)),
      today: Math.max(0, UPLOADS_PER_DAY - this.#uploadsToday(designer, time)),
      result: this.#draftUploadResult(designer, operation),
    };
  }

  /**
   * Whether the session's account may upload a picture now, for a work more
   * (`another`) or for one it has: null if it may, and the upload is counted
   * in the day's then, before the file is read, so that one that is not
   * taken counts too. Without a session of a confirmed account: `works`.
   */
  async mayUpload(token: string, another: boolean, time: number, operation: string | null): Promise<DraftUploadResult | UploadRefusal | null> {
    const designer = this.#confirmed(await tokenHash(token), time);
    if (designer === null) return "works";
    const refusal = this.#uploadStatus(designer, another, time, operation);
    if (refusal !== null) return refusal;
    this.#countUpload(designer, time);
    return null;
  }

  /** Preflight for a copy without consuming quota before the draft commits. */
  async checkDraftCopy(token: string, time: number, operation: string): Promise<DraftUploadResult | UploadRefusal | "changed" | null> {
    const designer = this.#confirmed(await tokenHash(token), time);
    return designer === null ? "changed" : this.#uploadStatus(designer, true, time, operation);
  }

  #uploadStatus(designer: string, another: boolean, time: number, operation: string | null): DraftUploadResult | UploadRefusal | null {
    const result = this.#draftUploadResult(designer, operation);
    if (result !== null) return result;
    const full = another ? this.#noRoom(designer) : null;
    if (full !== null) return full;
    return this.#uploadsToday(designer, time) >= UPLOADS_PER_DAY ? "uploads" : null;
  }

  #countUpload(designer: string, time: number): void {
    this.ctx.storage.sql.exec("INSERT INTO sends (day, key, n) VALUES (?, ?, 1) ON CONFLICT (day, key) DO UPDATE SET n = n + 1", dayOf(time), uploadsOf(designer));
  }

  #keepPictures(id: string, pictures: Pictures): void {
    const sql = this.ctx.storage.sql;
    sql.exec("DELETE FROM pictures WHERE work = ?", id);
    for (const [kind, bytes] of Object.entries(pictures) as [PictureKind, Uint8Array][]) {
      for (let part = 0; part * PART_BYTES < bytes.length; part++) sql.exec("INSERT INTO pictures (work, kind, part, bytes) VALUES (?, ?, ?, ?)", id, kind, part, bytes.slice(part * PART_BYTES, (part + 1) * PART_BYTES).buffer);
    }
  }

  /** Adds a work to the session's account and gives its ID, or why it may have none more: looked at again here, as two uploads may have come at once. */
  async addWork(token: string, fields: WorkFields, measurements: AppearanceContrasts, pictures: Pictures, time: number, operation: string | null, choice?: SeriesChoice | { kind: "copy"; source: Pick<Work, "id" | "listed"> }): Promise<DraftUploadResult | UploadRefusal | SeriesProblem | "changed"> {
    const session = await tokenHash(token);
    const id = hex(crypto.getRandomValues(new Uint8Array(16)).buffer);
    return this.ctx.storage.transactionSync(() => {
      const designer = this.#confirmed(session, time);
      if (designer === null) return "works";
      const result = this.#draftUploadResult(designer, operation);
      if (result !== null) return result;
      const full = this.#noRoom(designer);
      if (full !== null) return full;
      let series: string | null | undefined = null;
      if (choice?.kind === "copy") {
        const { source } = choice;
        const work = this.#ownedWork(designer, source.id);
        if (work?.state !== "listed" || !source.listed || work.listed?.code !== source.listed.code) return "changed";
        if (this.#uploadsToday(designer, time) >= UPLOADS_PER_DAY) return "uploads";
        // A copy has no client upload to count in advance. Debit only the draft that commits.
        this.#countUpload(designer, time);
      } else if (choice) {
        series = this.#seriesId(designer, choice);
      }
      if (series === undefined) return "series";
      if (series === "series_duplicate" || series === "series_pending") return series;
      this.ctx.storage.sql.exec("INSERT INTO works (id, designer, made, name, ink, shade, subjects, contrasts, appearance_contrasts, series, revision) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)", id, designer, time, fields.name, fields.ink, SHADE_LEVELS[fields.shade].storedCode, JSON.stringify(fields.subjects), JSON.stringify(measurements[appearanceOf(fields)]), JSON.stringify(measurements), series);
      this.#keepPictures(id, pictures);
      if (operation !== null) this.ctx.storage.sql.exec(
        "INSERT INTO draft_uploads (designer, operation, work) VALUES (?, ?, ?)", designer, operation, id,
      );
      return { id };
    });
  }

  /**
   * Writes a work of the session's account again: its fields, what was
   * measured of them, and new pictures if there are any. Only if it is still
   * the one it was made of (`of.revision`): what was measured is of that
   * one's picture and words. And only if its designer may change it
   * (work.ts, `mayChange`). If a series was chosen, keeps it in the same
   * transaction; an unavailable series leaves the entire work unchanged.
   */
  async changeWork(token: string, of: Work, fields: WorkFields, measurements: AppearanceContrasts, pictures: Pictures | null, time: number, choice?: SeriesChoice): Promise<Work | "changed" | SeriesProblem> {
    const session = await tokenHash(token);
    return this.ctx.storage.transactionSync(() => {
      const designer = this.#confirmed(session, time);
      if (designer === null) return "changed";
      const sql = this.ctx.storage.sql;
      const series = choice === undefined ? of.series?.id ?? null : this.#seriesId(designer, choice);
      if (series === undefined) return "series";
      if (series === "series_duplicate" || series === "series_pending") return series;
      const { rowsWritten } = sql.exec(
        "UPDATE works SET name = ?, ink = ?, shade = ?, subjects = ?, contrasts = ?, series = ?, revision = revision + 1 WHERE id = ? AND designer = ? AND revision = ? AND state IN ('draft', 'returned')",
        fields.name,
        fields.ink,
        SHADE_LEVELS[fields.shade].storedCode,
        JSON.stringify(fields.subjects),
        JSON.stringify(measurements[appearanceOf(fields)]),
        series,
        of.id,
        designer,
        of.revision,
      );
      if (choice !== undefined) this.#dropSeries();
      if (rowsWritten === 0) return "changed";
      if (pictures !== null) this.#keepPictures(of.id, pictures);
      sql.exec("UPDATE works SET appearance_contrasts = ? WHERE id = ?", JSON.stringify(measurements), of.id);
      return this.#ownedWork(designer, of.id)!;
    });
  }

  /** Remembers measurements from the original picture of a work that predates comparison. */
  async rememberAppearances(token: string, work: Work, measurements: AppearanceContrasts, time: number): Promise<void> {
    const designer = this.#confirmed(await tokenHash(token), time);
    this.ctx.storage.sql.exec(
      "UPDATE works SET appearance_contrasts = ? WHERE id = ? AND designer = ? AND revision = ? AND appearance_contrasts IS NULL",
      JSON.stringify(measurements), work.id, designer, work.revision,
    );
  }

  /** Only the editable revision the designer confirmed, even if another tab has since submitted and withdrawn it. */
  async deleteWork(token: string, { id, revision }: Pick<Work, "id" | "revision">, time: number): Promise<boolean> {
    const session = await tokenHash(token);
    return this.ctx.storage.transactionSync(() => {
      const deleted = this.ctx.storage.sql.exec(
        "DELETE FROM works WHERE id = ? AND designer = ? AND revision = ? AND state IN ('draft', 'returned')",
        id, this.#confirmed(session, time), revision,
      );
      if (deleted.rowsWritten === 0) return false;
      this.ctx.storage.sql.exec("UPDATE draft_uploads SET work = NULL WHERE work = ?", id);
      this.ctx.storage.sql.exec("DELETE FROM publications WHERE work = ?", id);
      this.ctx.storage.sql.exec("DELETE FROM pictures WHERE work = ?", id);
      this.#dropSeries();
      return true;
    });
  }

  /** Legacy series may have been renamed by a maintainer. Never send a draft or overwrite a pending edit. */
  async refreshSeries(token: string, time: number): Promise<boolean> {
    const session = await tokenHash(token);
    const designer = this.#confirmed(session, time);
    if (!designer) return false;
    const sql = this.ctx.storage.sql;
    const known = () => sql.exec<{ code: string; name: string }>(
      "SELECT code, name FROM series WHERE designer = ? AND code IS NOT NULL ORDER BY code", designer).toArray();
    const before = known();
    if (!before.length) return true;
    let names;
    try {
      names = await (this.env.BACK_END as unknown as AskedByStudio).seriesNames(designer, before.map(s => s.code));
    } catch {
      return false;
    }
    if (!names || names.length !== before.length || names.some((s, i) =>
      s.code !== before[i]!.code || !isWords(s.name, SERIES_NAME_MOST))) return false;
    if (designer !== this.#confirmed(session, time) || JSON.stringify(known()) !== JSON.stringify(before)) return false;
    const changed = names.filter((s, i) => s.name !== before[i]!.name);
    if (!changed.length) return true;
    if (sql.exec("SELECT 1 FROM works WHERE designer = ? AND organizing IS NOT NULL", designer).toArray().length) return false;
    this.ctx.storage.transactionSync(() => {
      for (const { code, name } of changed) {
        sql.exec("UPDATE series SET name = ? WHERE designer = ? AND code = ?", name, designer, code);
        sql.exec(`UPDATE works SET revision = revision + 1 WHERE state IN ('draft', 'returned') AND series IN
          (SELECT id FROM series WHERE designer = ? AND code = ?)`, designer, code);
      }
    });
    return true;
  }

  /** The series of the session's account, by name. */
  async series(token: string, time: number): Promise<(Series & { code: string | null })[]> {
    const designer = this.#confirmed(await tokenHash(token), time);
    return this.ctx.storage.sql.exec<Series & { code: string | null } & Record<string, SqlStorageValue>>(
      `SELECT id, code, name, ${SERIES_LABEL} AS label FROM series s WHERE designer = ? ORDER BY name, code`, designer).toArray();
  }

  /** A new series whose name already exists is the existing one. */
  #seriesId(designer: string, choice: SeriesChoice): string | null | undefined {
    if (choice.kind === "none") return null;
    const sql = this.ctx.storage.sql;
    if (choice.kind === "new") {
      const matches = sql.exec<{ id: string }>("SELECT id FROM series WHERE designer = ? AND name = ?", designer, choice.name).toArray();
      if (matches.length) return matches.length === 1 ? matches[0]!.id : "series_duplicate";
      if (sql.exec(`SELECT 1 FROM works WHERE designer = ? AND json_extract(organizing, '$.change.kind') = 'rename'
        AND json_extract(organizing, '$.change.name') = ?`, designer, choice.name).toArray().length) return "series_pending";
      const id = hex(crypto.getRandomValues(new Uint8Array(8)).buffer);
      sql.exec("INSERT INTO series (id, designer, name) VALUES (?, ?, ?)", id, designer, choice.name);
      return id;
    }
    return sql.exec<{ id: string }>("SELECT id FROM series WHERE designer = ? AND id = ?", designer, choice.id).toArray()[0]?.id;
  }

  /** Empty public groups remain selectable by their original code. */
  #dropSeries(): void {
    this.ctx.storage.sql.exec("DELETE FROM series WHERE code IS NULL AND id NOT IN (SELECT series FROM works WHERE series IS NOT NULL)");
  }

  async pendingSeries(token: string, id: string, time: number): Promise<Organize | null> {
    const owner = this.#confirmed(await tokenHash(token), time);
    const row = this.ctx.storage.sql.exec<{ organizing: string }>(
      "SELECT organizing FROM works WHERE id = ? AND designer = ? AND organizing IS NOT NULL", id, owner).toArray()[0];
    return row ? JSON.parse(row.organizing) : null;
  }

  /** Serialize changes for the whole group through the reply, even across sessions. */
  async beginSeries(token: string, id: string, revision: number, request: Organize, time: number) {
    const owner = this.#confirmed(await tokenHash(token), time);
    if (owner !== request.designer) return "refused";
    const sql = this.ctx.storage.sql;
    const { change } = request;
    if (change.kind === "rename" && sql.exec(
      "SELECT 1 FROM series WHERE designer = ? AND name = ? AND (code IS NULL OR code != ?)",
      owner, change.name, change.series).toArray().length) return "duplicate";
    // A publication frozen by name must resolve against that name before it can change.
    if (change.kind === "rename" && sql.exec(`SELECT 1 FROM publications p JOIN works w ON w.id = p.work
      JOIN series s ON w.series = s.id WHERE w.designer = ? AND s.code = ? AND p.result = 'pending'
      AND json_extract(p.snapshot, '$.series.name') IS NOT NULL`, owner, change.series).toArray().length) return "refused";
    const saved = sql.exec(
      `UPDATE works SET organizing = ? WHERE id = ? AND designer = ? AND code = ? AND state = 'listed'
       AND revision = ? AND renaming IS NULL
       AND NOT EXISTS (SELECT 1 FROM works WHERE designer = ? AND organizing IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM publications WHERE work = works.id AND result = 'relisting')`,
      JSON.stringify(request), id, owner, request.code, revision, owner);
    return saved.rowsWritten ? "ready" : "refused";
  }

  /** Keep the private key so every draft, submission menu and wall group follows a rename. */
  finishSeries(id: string, request: Organize, result: PublicSeries | null | "refused"): void {
    const sql = this.ctx.storage.sql;
    const { designer, operation } = request;
    this.ctx.storage.transactionSync(() => {
      if (!sql.exec(`UPDATE works SET organizing = NULL WHERE id = ? AND designer = ?
        AND json_extract(organizing, '$.operation') = ?`, id, designer, operation).rowsWritten || result === "refused") return;
      this.#assignSeries(id, designer, result);
    });
  }

  /** A delayed move can land after a read returned not_written. Never overwrite a newer private edit. */
  async refreshMembership(token: string, time: number, id: string, revision: number, code: string | null): Promise<Work | null> {
    const session = await tokenHash(token);
    const designer = this.#confirmed(session, time);
    if (!designer) return null;
    let group = null;
    if (code !== null) {
      if (!isSeriesCode(code)) return null;
      const names = await (this.env.BACK_END as unknown as AskedByStudio).seriesNames(designer, [code]).catch(() => null);
      if (names?.length !== 1 || names[0]?.code !== code || !isWords(names[0].name, SERIES_NAME_MOST)) return null;
      group = names[0];
    }
    if (designer !== this.#confirmed(session, time)) return null;
    const sql = this.ctx.storage.sql;
    if (!sql.exec(`SELECT 1 FROM works WHERE designer = ? AND id = ? AND state = 'listed' AND revision = ?
        AND NOT EXISTS (SELECT 1 FROM works WHERE designer = ? AND organizing IS NOT NULL)`,
        designer, id, revision, designer).toArray().length) return null;
    this.ctx.storage.transactionSync(() => this.#assignSeries(id, designer, group));
    return this.work(token, id, time);
  }

  #assignSeries(id: string, designer: string, result: PublicSeries | null): void {
    const sql = this.ctx.storage.sql;
    let group = null;
    if (result) {
      const { code, name } = result;
      const byCode = sql.exec<{ id: string; name: string }>("SELECT id, name FROM series WHERE designer = ? AND code = ?", designer, code).toArray()[0];
      const draft = sql.exec<{ id: string }>("SELECT id FROM series WHERE designer = ? AND code IS NULL AND name = ?", designer, name).toArray()[0];
      group = byCode?.id ?? draft?.id ?? hex(crypto.getRandomValues(new Uint8Array(8)).buffer);
      if (byCode && byCode.name !== name) {
        sql.exec("UPDATE works SET revision = revision + 1 WHERE series = ? AND state IN ('draft', 'returned')", group);
      }
      if (byCode || draft) sql.exec("UPDATE series SET name = ?, code = ? WHERE id = ?", name, code, group);
      else sql.exec("INSERT INTO series (id, designer, name, code) VALUES (?, ?, ?, ?)", group, designer, name, code);
    }
    sql.exec("UPDATE works SET series = ?, revision = revision + 1 WHERE id = ?", group, id);
  }

  /** Hold the exact request through lost replies, including across sessions. */
  async beginRename(token: string, id: string, revision: number, request: Rename, time: number): Promise<boolean> {
    const owner = this.#confirmed(await tokenHash(token), time);
    return owner === request.designer && this.ctx.storage.sql.exec(
      `UPDATE works SET renaming = ? WHERE id = ? AND designer = ? AND code = ? AND state = 'listed'
       AND revision = ? AND renaming IS NULL AND organizing IS NULL
       AND NOT EXISTS (SELECT 1 FROM publications WHERE work = works.id AND result = 'relisting')`,
      JSON.stringify(request), id, owner, request.code, revision).rowsWritten === 1;
  }

  async pendingRename(token: string, id: string, time: number): Promise<Rename | null> {
    const owner = this.#confirmed(await tokenHash(token), time);
    const row = this.ctx.storage.sql.exec<{ renaming: string }>(
      "SELECT renaming FROM works WHERE id = ? AND designer = ? AND renaming IS NOT NULL", id, owner).toArray()[0];
    return row ? JSON.parse(row.renaming) : null;
  }

  /** A late answer cannot overwrite the next operation. Keep the original publication snapshot. */
  finishRename(id: string, operation: string, name: string | null): void {
    this.ctx.storage.sql.exec(
      `UPDATE works SET name = COALESCE(?, name), renaming = NULL, revision = revision + 1
       WHERE id = ? AND json_extract(renaming, '$.operation') = ?`, name, id, operation);
  }

  /** A relisting uses a new revision of the grant, never the first receipt. */
  async beginRelist(token: string, id: string, revision: number, threads: string, time: number,
    confirmation: Pick<RelistGrant, "version" | "restoreVersion" | "terms" | "categories">): Promise<RelistGrant | null> {
    const designer = this.#confirmed(await tokenHash(token), time);
    if (!designer) return null;
    const sql = this.ctx.storage.sql;
    const row = sql.exec<{ code: string }>(`SELECT w.code FROM works w JOIN accounts a ON a.designer = w.designer
      WHERE w.id = ? AND w.designer = ? AND a.threads = ? AND w.state = 'listed' AND w.renaming IS NULL AND w.organizing IS NULL AND w.revision = ?`,
      id, designer, threads, revision).toArray()[0];
    if (!row) return null;
    const operation = hex(crypto.getRandomValues(new Uint8Array(16)).buffer);
    const grant = { ...confirmation, designer, code: row.code, operation, rights: true, agree: true } as const;
    const inserted = sql.exec("INSERT OR IGNORE INTO publications VALUES (?, ?, ?, ?, ?, ?, 'relisting')",
      operation, id, revision, time, grant.terms, JSON.stringify(grant));
    return inserted.rowsWritten ? grant : null;
  }

  async pendingRelist(token: string, id: string, time: number): Promise<RelistGrant | null> {
    const designer = this.#confirmed(await tokenHash(token), time);
    const row = this.ctx.storage.sql.exec<{ snapshot: string }>(
      `SELECT p.snapshot FROM publications p JOIN works w ON w.id = p.work AND w.revision = p.revision
       WHERE w.id = ? AND w.designer = ? AND w.state = 'listed' AND p.result = 'relisting'`, id, designer).toArray()[0];
    return row ? JSON.parse(row.snapshot) : null;
  }

  /** Claim and send in the same queue as deletion, disabling and email changes.
   * A late reply can neither recreate the work nor mail a former address. */
  completePublication(setting: StudioSetting, { designer, id, operation }: Omit<PublicationQuery, "revision">,
    receipt: { code: string; picture: string; unlisted: boolean } & ({ at: string; series: string | null } | { relisted: true })):
    Promise<"listed" | "pending" | "not_mailed"> {
    return this.#oneAccountChange(designer, async () => {
      const { code, picture, unlisted } = receipt;
      let email: string;
      if ("relisted" in receipt) {
        const recipient = this.finishRelist(id, operation, "relisted");
        if (!recipient) return "listed";
        email = recipient;
      } else {
        const kept = await this.wasListed(id, receipt, Date.parse(receipt.at), { operation });
        if (!kept) return "pending";
        if (kept === "listed") return "listed";
        email = kept.email;
      }
      return await sendMail(this.env, setting, email, { kind: "published", code, picture, unlisted }) ? "listed" : "not_mailed";
    });
  }

  /** Only the first definitive response can claim this notification. */
  finishRelist(id: string, operation: string, result: "relisted" | "refused"): string | null {
    return this.ctx.storage.transactionSync(() => {
      const sql = this.ctx.storage.sql;
      if (!sql.exec("UPDATE publications SET result = ? WHERE work = ? AND operation = ? AND result = 'relisting'",
        result, id, operation).rowsWritten) return null;
      sql.exec("UPDATE works SET revision = revision + 1 WHERE id = ?", id);
      return sql.exec<{ email: string }>("SELECT email FROM accounts JOIN works USING(designer) WHERE works.id = ?", id).one().email;
    });
  }

  /** Freeze the signature and series as shown. The original stays in pictures
   * under the edit/delete lock, even when a response never arrives. */
  async beginPublication(token: string, id: string, revision: number, threads: string, terms: string, time: number): Promise<Publication | "series_duplicate" | null> {
    const session = await tokenHash(token);
    return this.ctx.storage.transactionSync(() => {
      const sql = this.ctx.storage.sql;
      const designer = this.#confirmed(session, time);
      if (!designer) return null;
      const row = sql.exec<WorkRow & { series_code: string | null }>(
        `SELECT ${WORK_COLUMNS}, s.code AS series_code FROM ${WORK_TABLES} JOIN accounts a ON a.designer = w.designer
         WHERE w.id = ? AND w.designer = ? AND a.threads = ? AND w.revision = ?`, id, designer, threads, revision).toArray()[0];
      if (!row) return null;
      const work = workOfRow(row);
      if (!mayChange(work) || missingOf(work).length) return null;
      const { name, ink, shade, subjects, series } = work;
      if (series && row.series_code === null && sql.exec(
        "SELECT 1 FROM series WHERE designer = ? AND name = ? AND code IS NOT NULL", designer, series.name,
      ).toArray().length) return "series_duplicate";
      if (series && sql.exec(`SELECT 1 FROM works WHERE designer = ? AND json_extract(organizing, '$.change.kind') = 'rename'
        AND json_extract(organizing, '$.change.series') = ?`, designer, row.series_code).toArray().length) return null;
      const operation = hex(crypto.getRandomValues(new Uint8Array(16)).buffer);
      const snapshot: Omit<Publication, "picture"> = {
        id, designer, operation, revision, terms, rights: true, agree: true, threads, name, ink, shade: ink === "dark" ? "none" : shade, categories: subjects,
        series: series === null ? null : row.series_code === null ? { name: series.name } : { code: row.series_code },
      };
      sql.exec("INSERT INTO publications VALUES (?, ?, ?, ?, ?, ?, 'pending')", operation, id, revision, time, terms, JSON.stringify(snapshot));
      sql.exec("UPDATE works SET state = 'publishing' WHERE id = ?", id);
      return { ...snapshot, picture: this.#picture(id, "whole") };
    });
  }

  async pendingPublication(token: string, id: string, time: number): Promise<Publication | null> {
    const designer = this.#confirmed(await tokenHash(token), time);
    const row = this.ctx.storage.sql.exec<{ snapshot: string }>(
      `SELECT p.snapshot FROM publications p JOIN works w ON w.id = p.work AND w.revision = p.revision
       WHERE w.id = ? AND w.designer = ? AND w.state = 'publishing' AND p.result = 'pending'`, id, designer).toArray()[0];
    return row ? { ...JSON.parse(row.snapshot), picture: this.#picture(id, "whole") } : null;
  }

  /** A definite refusal ends just this operation. A delayed reply cannot release another version. */
  refusePublication({ id, operation, revision }: PublicationQuery): void {
    this.ctx.storage.transactionSync(() => {
      const sql = this.ctx.storage.sql;
      if (sql.exec("UPDATE publications SET result = 'refused' WHERE operation = ? AND work = ? AND revision = ? AND result = 'pending'", operation, id, revision).rowsWritten) {
        sql.exec("UPDATE works SET state = 'draft', revision = revision + 1 WHERE id = ? AND revision = ? AND state = 'publishing'", id, revision);
      }
    });
  }

  /**
   * Submits the work as saved, if it is still at the revision the form showed
   * and has everything it needs. Records the terms the designer agreed to.
   */
  async submitWork(token: string, of: Pick<Work, "id" | "revision">, terms: string, time: number): Promise<Submitted | null> {
    const session = await tokenHash(token);
    return this.ctx.storage.transactionSync(() => {
      const sql = this.ctx.storage.sql;
      const designer = this.#confirmed(session, time);
      const row = sql.exec<WorkRow>(`SELECT ${WORK_COLUMNS} FROM ${WORK_TABLES} WHERE w.id = ? AND w.designer = ?`, of.id, designer).toArray()[0];
      if (designer === null || row === undefined) return null;
      const work = workOfRow(row);
      if (!mayChange(work)) return "locked";
      if (work.revision !== of.revision) return "changed";
      if (missingOf(work).length > 0) return "missing";
      sql.exec("UPDATE works SET state = 'in_review', submitted = ?, terms = ?, told = 0, reason = NULL, reason_rules = NULL, revision = revision + 1 WHERE id = ?", time, terms, of.id);
      return "submitted";
    });
  }

  /** Returns the designer's submission at this revision to draft, keeping its settings and last submission. */
  async withdrawWork(token: string, of: Pick<Work, "id" | "revision">, time: number): Promise<boolean> {
    const designer = this.#confirmed(await tokenHash(token), time);
    return this.ctx.storage.sql.exec("UPDATE works SET state = 'draft', revision = revision + 1 WHERE id = ? AND designer = ? AND revision = ? AND state = 'in_review'", of.id, designer, of.revision).rowsWritten > 0;
  }

  /** A draft with a last submission is a withdrawn work, for an old review form. */
  async wasWithdrawn(id: string): Promise<boolean> {
    return this.ctx.storage.sql.exec("SELECT 1 FROM works WHERE id = ? AND state = 'draft' AND submitted IS NOT NULL", id).toArray().length > 0;
  }

  /** The works in review, for the review pages, or the one of this ID: the ones submitted first come first. Or the ones that are approved and not listed yet. */
  async inReview(id: string | null = null, state: "in_review" | "approved" = "in_review"): Promise<InReview[]> {
    return this.ctx.storage.sql
      .exec<WorkRow & { email: string; credit: string; threads: string | null; link: string }>(
        `SELECT ${WORK_COLUMNS}, a.email AS email, COALESCE('@' || a.threads, a.name) AS credit, a.threads AS threads, a.link AS link FROM ${WORK_TABLES} JOIN accounts a ON a.designer = w.designer WHERE w.state = ?2 AND (?1 IS NULL OR w.id = ?1) ORDER BY w.submitted, w.id`,
        id,
        state,
      )
      .toArray()
      .map((r) => ({ work: workOfRow(r), email: r.email, credit: r.credit, link: r.threads === null ? r.link : null }));
  }

  /** A work in review, with one of its pictures, for the review pages. */
  async pictureInReview(id: string, kind: PictureKind): Promise<{ work: Work; bytes: Uint8Array } | null> {
    const [found] = await this.inReview(id);
    return found === undefined ? null : { work: found.work, bytes: this.#picture(id, kind) };
  }

  /** Approves the work in review the maintainer saw (`revision`), as they said it is. Whether it did: not for one that was approved, returned or deleted since, nor for one submitted under other terms than these (terms.ts). */
  async approveWork(id: string, revision: number, said: Approval): Promise<boolean> {
    return (
      this.ctx.storage.sql.exec("UPDATE works SET state = 'approved', subjects = ?, code = ?, revision = revision + 1 WHERE id = ? AND revision = ? AND state = 'in_review' AND terms = ?", JSON.stringify(said.subjects), said.code, id, revision, TERMS_SHA256).rowsWritten > 0
    );
  }

  /**
   * An approved work as the back end is asked to list it (listing.ts), with its
   * picture, and the revision it is at; null for any other. The same each time it is asked while the
   * work is approved: nothing of it can be changed then. A series goes by the
   * code the back end gave it, or by its name while it has none.
   */
  async toList(id: string): Promise<{ readonly revision: number; readonly work: StudioWork } | "threads_missing" | null> {
    const row = this.ctx.storage.sql
      .exec<WorkRow & { designer: string; threads: string | null; code: string | null; series_code: string | null }>(
        `SELECT ${WORK_COLUMNS}, w.designer AS designer, w.code AS code, s.code AS series_code, CASE WHEN a.threads_confirmed IS NOT NULL THEN a.threads END AS threads FROM ${WORK_TABLES} JOIN accounts a ON a.designer = w.designer WHERE w.id = ? AND w.state = 'approved'`,
        id,
      )
      .toArray()[0];
    if (row === undefined) return null;
    if (row.threads === null) return "threads_missing";
    const { name, ink, shade, subjects, series, revision } = workOfRow(row);
    return { revision, work: { id, code: row.code, name, threads: row.threads, ink, shade, designer: row.designer, series: series === null ? null : row.series_code === null ? { name: series.name } : { code: row.series_code }, categories: subjects, terms: row.terms ?? "", picture: this.#picture(id, "whole") } };
  }

  /**
   * The back end listed a work: its code, its series' and where its picture is are kept, and the whole picture, which is
   * public now, is deleted. The email of its designer, who is to be told; `listed` for one that was by another press of
   * the button; null for one that is not here any more. Taken for a work that is back in review too: a press that
   * was refused may have come between, and what is listed is. Recovering
   * a lost receipt instead requires the exact approval that was checked.
   */
  async wasListed(id: string, face: { readonly code: string; readonly series: string | null; readonly picture: string }, time: number, recovery?: number | { operation: string }): Promise<{ readonly email: string } | "listed" | null> {
    return this.ctx.storage.transactionSync(() => {
      const sql = this.ctx.storage.sql;
      const row = sql.exec<{ email: string; state: WorkState; revision: number }>("SELECT a.email AS email, w.state AS state, w.revision FROM works w JOIN accounts a ON a.designer = w.designer WHERE w.id = ?", id).toArray()[0];
      if (row === undefined) return null;
      if (row.state === "listed") return "listed";
      if (sql.exec(`SELECT 1 FROM works w JOIN series s ON s.id = w.series
        WHERE w.id = ? AND s.code IS NOT NULL AND s.code IS NOT ?`, id, face.series).toArray().length) return null;
      if (typeof recovery === "object" || row.state === "publishing") {
        if (typeof recovery !== "object" || row.state !== "publishing" || !sql.exec(
          "UPDATE publications SET result = 'listed' WHERE operation = ? AND work = ? AND revision = ? AND result = 'pending'",
          recovery.operation, id, row.revision).rowsWritten) return null;
      }
      if (typeof recovery === "number" && (row.state !== "approved" || row.revision !== recovery)) return null;
      sql.exec("UPDATE works SET state = 'listed', code = ?, listed = ?, picture = ?, reason = NULL, reason_rules = NULL, revision = revision + 1 WHERE id = ?", face.code, time, face.picture, id);
      if (face.series !== null) {
        // A concurrent first use can already have attached the public code. Link only this
        // confirmed work to it, never a second private key or the other drafts.
        const existing = sql.exec<{ id: string }>(
          "SELECT id FROM series WHERE designer = (SELECT designer FROM works WHERE id = ?) AND code = ?", id, face.series,
        ).toArray()[0];
        if (existing) {
          sql.exec("UPDATE works SET series = ? WHERE id = ?", existing.id, id);
          this.#dropSeries();
        } else sql.exec("UPDATE series SET code = ? WHERE id = (SELECT series FROM works WHERE id = ?)", face.series, id);
      }
      sql.exec("DELETE FROM pictures WHERE work = ? AND kind = 'whole'", id);
      return { email: row.email };
    });
  }

  /** The back end refused the approved work as it was at `revision`: it is in review again, and what the maintainer said of it, the subjects apart, is for them to say again. Whether it did: not if another press of the button came to something first. */
  async notListed(id: string, revision: number): Promise<boolean> {
    return this.ctx.storage.sql.exec("UPDATE works SET state = 'in_review', code = NULL, revision = revision + 1 WHERE id = ? AND revision = ? AND state = 'approved'", id, revision).rowsWritten > 0;
  }

  /** Mails once for the current listing. A failed send leaves it available to retry. */
  async requestTakedown(token: string, id: string, listedAt: string, setting: StudioSetting, notifyTo: string, time: number): Promise<"sent" | "gone" | "unavailable"> {
    const session = await tokenHash(token);
    const designer = this.#confirmed(session, time);
    if (designer === null) return "gone";
    return this.#oneAccountChange(designer, async () => {
      const work = this.#ownedWork(this.#confirmed(session, time), id);
      if (work?.listed == null) return "gone";
      // Listing times use the same UTC spelling. An older reply cannot
      // overwrite a receipt for a more recent listing.
      if (work.takedownFor !== undefined && work.takedownFor >= listedAt) return "sent";
      if (!(await sendMail(this.env, setting, notifyTo, { kind: "takedown", code: work.listed.code }))) {
        return "unavailable";
      }
      this.ctx.storage.sql.exec("UPDATE works SET takedown_for = ? WHERE id = ? AND designer = ?", listedAt, id, designer);
      return "sent";
    });
  }

  /** Whether the work is listed. */
  async isListed(id: string): Promise<boolean> {
    return this.ctx.storage.sql.exec("SELECT 1 FROM works WHERE id = ? AND state = 'listed'", id).toArray().length > 0;
  }

  /** A completed review, for the Access-protected works list after a form submission. */
  async reviewOutcome(id: string, state: "listed" | "returned"): Promise<{ name: string; code: string | null } | null> {
    return this.ctx.storage.sql.exec<{ name: string; code: string | null }>("SELECT name, code FROM works WHERE id = ? AND state = ?", id, state).toArray()[0] ?? null;
  }

  /** Returns the work in review the maintainer saw, with why. The email of its designer, who is to be told; null if it did not, as `approveWork`. */
  async returnWork(id: string, revision: number, reason: string | null, rules: readonly string[]): Promise<string | null> {
    const [found] = await this.inReview(id);
    if (found === undefined) return null;
    return this.ctx.storage.sql.exec("UPDATE works SET state = 'returned', reason = ?, reason_rules = ?, revision = revision + 1 WHERE id = ? AND revision = ? AND state = 'in_review'", reason, rules.length === 0 ? null : JSON.stringify(rules), id, revision).rowsWritten > 0 ? found.email : null;
  }

  async listed(): Promise<Listing> {
    const sql = this.ctx.storage.sql;
    const accounts: Listed[] = sql.exec<{ email: string; threads: string | null; designer: string }>(
      `SELECT a.email, CASE WHEN a.threads_confirmed IS NOT NULL THEN a.threads END AS threads, a.designer FROM accounts a ORDER BY a.email`,
    ).toArray();
    return { accounts, disabled: sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM disabled").one().n };
  }

  /**
   * Disables the account of `email`: it is deleted, its designer number with
   * it, with its sessions, its code and its works, and the email's hash is kept with `time`, so that it logs in
   * no more and signs up no more (`askCode`). Check the displayed identity
   * again inside the same transaction as the deletion.
   */
  async disable({ email, designer, threads }: Listed, time: number): Promise<boolean> {
    return this.#oneAccountChange(designer, () => this.#disable(email, designer, time, { threads }));
  }

  /** A designer can close only the account of the session making this request. */
  async deleteAccount(token: string, time: number): Promise<boolean> {
    const session = await tokenHash(token);
    const account = this.#sessionIdentity(session, time, false);
    if (account === null) return false;
    return this.#oneAccountChange(account.designer, async () => {
      const current = this.#sessionIdentity(session, time, false);
      return current?.designer === account.designer && this.#disable(current.email, current.designer, time, { session });
    });
  }

  async #disable(email: string, designer: string, time: number, expected: { session: string } | { threads: string | null }): Promise<boolean> {
    const sql = this.ctx.storage.sql;
    const hash = await disabledHash(email);
    return this.ctx.storage.transactionSync(() => {
      if ("session" in expected && this.#sessionIdentity(expected.session, time, false)?.email !== email) return false;
      const account = sql.exec<{ designer: string; threads: string | null }>(
        "SELECT designer, CASE WHEN threads_confirmed IS NOT NULL THEN threads END AS threads FROM accounts WHERE email = ?", email,
      ).toArray()[0];
      if (account?.designer !== designer || ("threads" in expected && account.threads !== expected.threads)) return false;
      sql.exec("DELETE FROM pictures WHERE work IN (SELECT id FROM works WHERE designer = ?)", account.designer);
      sql.exec("DELETE FROM publications WHERE work IN (SELECT id FROM works WHERE designer = ?)", account.designer);
      sql.exec("DELETE FROM draft_uploads WHERE designer = ?", account.designer);
      sql.exec("DELETE FROM works WHERE designer = ?", account.designer);
      sql.exec("DELETE FROM series WHERE designer = ?", account.designer);
      sql.exec("DELETE FROM sends WHERE key = ?", uploadsOf(account.designer));
      sql.exec("DELETE FROM unresolved_threads WHERE designer = ?", account.designer);
      sql.exec("DELETE FROM threads_confirmations WHERE designer = ?", account.designer);
      // Account removal also covers records from a deployment that kept invitation choices.
      if (sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'collaboration_consents'").toArray().length > 0) {
        sql.exec("DELETE FROM collaboration_consents WHERE designer = ?", account.designer);
      }
      sql.exec("DELETE FROM accounts WHERE email = ?", email);
      sql.exec("DELETE FROM sessions WHERE email = ?", email);
      sql.exec("DELETE FROM codes WHERE email = ?", email);
      sql.exec("DELETE FROM email_changes WHERE designer = ? OR email = ?", account.designer, email);
      sql.exec("INSERT OR IGNORE INTO disabled (hash, at) VALUES (?, ?)", hash, time);
      return true;
    });
  }

  async reviewCounts(): Promise<ReviewCounts> {
    const registrations = (await this.threadsConfirmationRequests(now().getTime())).length;
    const { works } = this.ctx.storage.sql.exec<{ works: number }>("SELECT COUNT(*) AS works FROM works WHERE state = 'in_review'").one();
    return { registrations, works };
  }

  /** The works in review that no mail has reported, at most one attempt per UTC hour. */
  async newOnes(time: number): Promise<NewOnes | null> {
    const sql = this.ctx.storage.sql;
    const hour = new Date(time).toISOString().slice(0, 13);
    const tried = "works_notice_tried";
    if (sql.exec<{ value: string }>("SELECT value FROM kept WHERE name = ?", tried).toArray()[0]?.value === hour) return null;
    const { count, through } = sql.exec<{ count: number; through: number | null }>(
      "SELECT COUNT(*) AS count, MAX(submitted) AS through FROM works WHERE state = 'in_review' AND told = 0",
    ).one();
    if (count === 0 || through === null) return null;
    sql.exec("INSERT OR REPLACE INTO kept (name, value) VALUES (?, ?)", tried, hour);
    return { count, through };
  }

  async toldOf(through: number): Promise<void> {
    this.ctx.storage.sql.exec("UPDATE works SET told = 1 WHERE submitted <= ?", through);
  }

  #sweep(time: number): void {
    const sql = this.ctx.storage.sql;
    sql.exec("DELETE FROM codes WHERE expires <= ?", time);
    sql.exec("DELETE FROM email_changes WHERE expires <= ?", time);
    sql.exec("DELETE FROM sessions WHERE expires <= ?", time);
    sql.exec("DELETE FROM sends WHERE day < ?", dayOf(time));
  }

  /** Sets the alarm that sweeps at the next midnight in Taiwan, unless one is set: the day's counts are deleted when the day is over, whether anyone asks for a code then or not. */
  async #sweepDaily(): Promise<void> {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(nextMidnight(Date.now()));
  }

  /** The sweep at Taiwan's midnight; it goes on nightly for as long as there is anything kept. */
  override async alarm(): Promise<void> {
    this.sweep(now().getTime());
    const sql = this.ctx.storage.sql;
    const kept = ["accounts", "codes", "sessions", "sends", "disabled"].some((table) => sql.exec(`SELECT 1 FROM ${table} LIMIT 1`).toArray().length > 0);
    if (kept) await this.ctx.storage.setAlarm(nextMidnight(Date.now()));
  }

  /** `#sweep`, for the alarm and for the test build's door to it. */
  sweep(time: number): void {
    this.#sweep(time);
  }
}

/** The one object of the environment. */
export const accountsOf = (env: Env): DurableObjectStub<Accounts> => env.ACCOUNTS.get(env.ACCOUNTS.idFromName("accounts"));
