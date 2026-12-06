// The object that keeps the designers' accounts (README.md, "帳號、驗證碼、
// 登入狀態"): one object for the environment, its state in SQLite, which
// nothing reads but this Worker. Nine tables:
//
// - `accounts`: an email, the name works are signed with, the link the
//   designer gave, the state (pending, approved), when it was made,
//   whether a mail has told the maintainers of it (`told`), and its designer
//   number (`designer`; #919): what the public list of faces says of who made
//   a face of this account's, in place of anything of the account. It is
//   made at random when the account is (worker/src/generated-id.ts), never
//   from the email, and no two accounts have the same. It is deleted with
//   the account: after that nothing here says whose it was, and the email
//   gets another if it signs up again. An account is
//   made when the code sent to its email is entered, never before: nobody
//   is on the list who did not read that mailbox. A maintainer approves it
//   on the review pages (src/review/), or does not, and then it is deleted.
// - `disabled`: the emails whose accounts a maintainer disabled, each as a
//   hash, with when. The account itself is deleted, its email, name and
//   link with it: the hash is all that stays, so that the email logs in no
//   more and signs up no more. It is not made with a day or a secret:
//   whoever reads this storage can tell whether an email they know of was
//   disabled, and that is all (README.md says so).
// - `kept`: one value to a name. `notice_tried` is the hour (UTC) a mail of
//   new sign-ups was last tried in, and `works_notice_tried` one of new
//   works to review (src/notice.ts).
// - `codes`: at most one code to an email, as a hash, with when it runs out
//   (CODE_MS after it was made), how many wrong tries it has had (CODE_TRIES
//   and it is gone) and, for an email with no account, what the sign-up form
//   said. A code is deleted when it is used, when it runs out and when a
//   new one is asked for.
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
// Only hashes of codes and tokens are kept. A token is 32 random bytes: its
// hash tells nothing. A code is six digits: whoever reads this storage can
// try the million of them against the hash, within the ten minutes the code
// lasts; the hash keeps a code out of what a listing of the table shows, and
// that is all it does (README.md says so).
//
// The time is the caller's (`time`, milliseconds), from the Worker's clock.
// Only the alarm goes by the object's own: it is set for the next midnight
// in Taiwan by the real time (an alarm rings by no other), and sweeps then.
import { DurableObject } from "cloudflare:workers";
import type { ReviewCounts } from "../../worker/src/studio-listing.ts";
import { now } from "#target";
import { generatedDesigner } from "../../worker/src/generated-id.ts";
import { PENDING_DAYS } from "./account-times.ts";
import type { Account, AccountState, Listed, Listing, NewOnes, Signup } from "./account.ts";
import type { CodeLimits } from "./setting.ts";
import { type Approval, type InReview, type PictureKind, type Pictures, type Series, type SeriesChoice, UPLOADS_PER_DAY, type UploadRefusal, WORKS_MOST, WORKS_MOST_ALL, type Work, type WorkFields, type WorkState, mayChange, missingOf } from "./work.ts";
import type { BlockContrast } from "../../worker/src/face-check.ts";
import type { StudioWork } from "../../worker/src/studio-listing.ts";

/** How long a code lasts: 10 minutes. */
export const CODE_MS = 10 * 60 * 1000;
/** How many wrong tries a code has: at the fifth it is gone. */
export const CODE_TRIES = 5;
/** How long a login lasts: 30 days. */
export const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
/** How long an account that was not approved is kept: 30 days. */
export const PENDING_MS = PENDING_DAYS * 24 * 60 * 60 * 1000;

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

/** The key in `sends` of how many pictures a designer uploaded. */
const uploadsOf = (designer: string): string => `uploads:${designer}`;

/** The most bytes of a picture in one row: 1 MiB. */
const PART_BYTES = 1024 * 1024;

const hex = (bytes: ArrayBuffer): string => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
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
  revision: number;
  state: string;
  submitted: number | null;
  reason: string | null;
  listed: number | null;
  listed_code: string | null;
  picture: string | null;
  series: string | null;
  series_name: string | null;
}
// Preserve the original SQLite values: 0 for no shade and 1 for standard.
const STORED_SHADES = ["none", "standard", "light", "deep"] as const;

const workOfRow = (r: WorkRow): Work => ({
  id: r.id,
  name: r.name,
  ink: r.ink as Work["ink"],
  shade: STORED_SHADES[r.shade] ?? "none",
  subjects: JSON.parse(r.subjects) as Work["subjects"],
  contrasts: JSON.parse(r.contrasts) as Work["contrasts"],
  revision: r.revision,
  state: r.state as WorkState,
  series: r.series === null || r.series_name === null ? null : { id: r.series, name: r.series_name },
  submitted: r.submitted,
  reason: r.reason,
  listed: r.listed === null || r.listed_code === null || r.picture === null ? null : { at: r.listed, code: r.listed_code, picture: r.picture },
});
/** What `workOfRow` reads, of WORK_TABLES. Only the public code of a listed face is read for its designer. */
const WORK_COLUMNS = "w.id AS id, w.name AS name, w.ink AS ink, w.shade AS shade, w.subjects AS subjects, w.contrasts AS contrasts, w.revision AS revision, w.state AS state, w.submitted AS submitted, w.reason AS reason, w.listed AS listed, CASE WHEN w.state = 'listed' THEN w.code END AS listed_code, w.picture AS picture, w.series AS series, s.name AS series_name";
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
export const SUBMISSION_COLUMNS = { state: "TEXT NOT NULL DEFAULT 'draft'", series: "TEXT", submitted: "INTEGER", terms: "TEXT", told: "INTEGER NOT NULL DEFAULT 0", reason: "TEXT", code: "TEXT", listed: "INTEGER", picture: "TEXT" } as const;

export class Accounts extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const sql = ctx.storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS accounts (email TEXT PRIMARY KEY, name TEXT NOT NULL, link TEXT NOT NULL, state TEXT NOT NULL, created INTEGER NOT NULL) WITHOUT ROWID");
    sql.exec("CREATE TABLE IF NOT EXISTS codes (email TEXT PRIMARY KEY, hash TEXT NOT NULL, expires INTEGER NOT NULL, tries INTEGER NOT NULL, name TEXT, link TEXT) WITHOUT ROWID");
    sql.exec("CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, email TEXT NOT NULL, expires INTEGER NOT NULL) WITHOUT ROWID");
    sql.exec("CREATE INDEX IF NOT EXISTS sessions_email ON sessions (email)");
    sql.exec("CREATE TABLE IF NOT EXISTS sends (day TEXT NOT NULL, key TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, key)) WITHOUT ROWID");
    sql.exec("CREATE TABLE IF NOT EXISTS disabled (hash TEXT PRIMARY KEY, at INTEGER NOT NULL) WITHOUT ROWID");
    sql.exec("CREATE TABLE IF NOT EXISTS kept (name TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID");
    sql.exec("CREATE TABLE IF NOT EXISTS works (id TEXT PRIMARY KEY, designer TEXT NOT NULL, made INTEGER NOT NULL, name TEXT NOT NULL, ink TEXT NOT NULL, shade INTEGER NOT NULL, subjects TEXT NOT NULL, contrasts TEXT NOT NULL, revision INTEGER NOT NULL) WITHOUT ROWID");
    sql.exec("CREATE INDEX IF NOT EXISTS works_designer ON works (designer)");
    sql.exec("CREATE TABLE IF NOT EXISTS series (id TEXT PRIMARY KEY, designer TEXT NOT NULL, name TEXT NOT NULL, UNIQUE (designer, name)) WITHOUT ROWID");
    sql.exec("CREATE TABLE IF NOT EXISTS pictures (work TEXT NOT NULL, kind TEXT NOT NULL, part INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY (work, kind, part))");
    // An object made before the review pages has accounts without `told`: none of them was told of.
    if (sql.exec("SELECT 1 FROM pragma_table_info('accounts') WHERE name = 'told'").toArray().length === 0) sql.exec("ALTER TABLE accounts ADD COLUMN told INTEGER NOT NULL DEFAULT 0");
    this.numberAccounts();
    this.submittable();
  }

  /** An object made before works were submitted (#770), or listed (#771), has works without what is kept of that: each is a draft, or not listed. Public for the test build's door to it. */
  submittable(): void {
    const sql = this.ctx.storage.sql;
    const has = new Set(sql.exec<{ name: string }>("SELECT name FROM pragma_table_info('works')").toArray().map((c) => c.name));
    for (const [name, type] of Object.entries(SUBMISSION_COLUMNS)) if (!has.has(name)) sql.exec(`ALTER TABLE works ADD COLUMN ${name} ${type}`);
    // The code the back end gives a series (#771): none has one before a work of it is listed.
    if (sql.exec("SELECT 1 FROM pragma_table_info('series') WHERE name = 'code'").toArray().length === 0) sql.exec("ALTER TABLE series ADD COLUMN code TEXT");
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
    // Everything that is awaited comes first: from here to the last statement nothing waits, so no other request's
    // count or code comes in between this one's reading the counts and its adding to them.
    const counted: [string, number][] = [
      [`email:${await sha256(`studio-email\n${day}\n${email}`)}`, limits.perEmail],
      ...(network === null ? [] : ([[`network:${await sha256(`studio-network\n${day}\n${network}`)}`, limits.perNetwork]] as [string, number][])),
      ["all", limits.all],
    ];
    const code = newCode();
    const hash = await codeHash(email, code);
    const disabled = await disabledHash(email);
    await this.#sweepDaily();

    this.#sweep(time);
    for (const [key, most] of counted) {
      const sent = sql.exec<{ n: number }>("SELECT n FROM sends WHERE day = ? AND key = ?", day, key).toArray()[0]?.n ?? 0;
      if (sent >= most) return { kind: "limited" };
    }
    for (const [key] of counted) sql.exec("INSERT INTO sends (day, key, n) VALUES (?, ?, 1) ON CONFLICT (day, key) DO UPDATE SET n = n + 1", day, key);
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
    sql.exec("INSERT OR REPLACE INTO codes (email, hash, expires, tries, name, link) VALUES (?, ?, ?, 0, ?, ?)", email, hash, time + CODE_MS, kept?.name ?? null, kept?.link ?? null);
    return { kind: "code", code };
  }

  /** Forgets `code` of `email`: its mail could not be sent. The mail stays counted. Only that code: one asked for since, whose mail went, stays. */
  async dropCode(email: string, code: string): Promise<void> {
    this.ctx.storage.sql.exec("DELETE FROM codes WHERE email = ? AND hash = ?", email, await codeHash(email, code));
  }

  /**
   * Tries `code` for `email`: the token of a new session if it is the
   * email's code, not run out; null otherwise, whatever the reason. A wrong
   * try is counted, and the fifth deletes the code. The right code is
   * deleted too: it logs in once. With it an email that has no account gets
   * one, pending, of what its sign-up form said, if the page the code was
   * typed on came of that same form (`signup`: what the page carried, or
   * null from the login form's page). The new account gets its designer
   * number then (`#newDesigner`). An email that was disabled has no
   * code to try (`askCode`, `disable`).
   */
  async tryCode(email: string, code: string, signup: Signup | null, time: number): Promise<{ token: string; registered: boolean } | null> {
    const sql = this.ctx.storage.sql;
    // Everything that is awaited comes first, as in `askCode`: two tries sent at once are counted one after the
    // other, and a code logs in once. The hashes are made for an email without a code too, so that both take as long.
    const tried = await codeHash(email, code);
    const token = newToken();
    const session = await tokenHash(token);

    this.#sweep(time);
    const row = sql.exec<{ hash: string; tries: number; name: string | null; link: string | null }>("SELECT hash, tries, name, link FROM codes WHERE email = ?", email).toArray()[0];
    if (row === undefined) return null;
    if (!sameHash(row.hash, tried)) {
      if (row.tries + 1 >= CODE_TRIES) sql.exec("DELETE FROM codes WHERE email = ?", email);
      else sql.exec("UPDATE codes SET tries = tries + 1 WHERE email = ?", email);
      return null;
    }
    sql.exec("DELETE FROM codes WHERE email = ?", email);
    const registered = sql.exec("SELECT 1 FROM accounts WHERE email = ?", email).toArray().length === 0;
    if (registered) {
      // The page the code was typed on carries what the sign-up form said (`signup`), and it is what is kept with the
      // code: so the one who types the code is the one who filled in that form, not someone who came by the login
      // form and was mailed the code of a sign-up another sent with this email.
      if (row.name === null || row.link === null || signup === null || signup.name !== row.name || signup.link !== row.link) return null;
      sql.exec("INSERT INTO accounts (email, name, link, state, created, told, designer) VALUES (?, ?, ?, 'pending', ?, 0, ?)", email, row.name, row.link, time, this.#newDesigner());
    }
    sql.exec("INSERT INTO sessions (hash, email, expires) VALUES (?, ?, ?)", session, email, time + SESSION_MS);
    return { token, registered };
  }

  /** The account a session's token logs in, or null: no such session, one that ran out, or one whose account is gone. */
  async accountOf(token: string, time: number): Promise<Account | null> {
    const row = this.ctx.storage.sql
      .exec<{ email: string; name: string; link: string; state: AccountState }>(
        "SELECT a.email AS email, a.name AS name, a.link AS link, a.state AS state FROM sessions s JOIN accounts a ON a.email = s.email WHERE s.hash = ? AND s.expires > ?",
        await tokenHash(token),
        time,
      )
      .toArray()[0];
    return row === undefined ? null : { email: row.email, name: row.name, link: row.link, state: row.state };
  }

  /** Ends the session of a token: the cookie logs in no more, wherever a copy of it is. */
  async logout(token: string): Promise<void> {
    this.ctx.storage.sql.exec("DELETE FROM sessions WHERE hash = ?", await tokenHash(token));
  }

  /** The designer number of the approved account whose session has this hash, or null. */
  #approved(session: string, time: number): string | null {
    const row = this.ctx.storage.sql.exec<{ designer: string }>("SELECT a.designer AS designer FROM sessions s JOIN accounts a ON a.email = s.email WHERE s.hash = ? AND s.expires > ? AND a.state = 'approved'", session, time).toArray()[0];
    return row === undefined ? null : row.designer;
  }

  /** The works of a session's account, the newest first; none without a session of an approved one. */
  async works(token: string, time: number): Promise<Work[]> {
    const designer = this.#approved(await tokenHash(token), time);
    return this.ctx.storage.sql.exec<WorkRow>(`SELECT ${WORK_COLUMNS} FROM ${WORK_TABLES} WHERE w.designer = ? ORDER BY w.made DESC, w.id`, designer).toArray().map(workOfRow);
  }

  /** The work of this ID, if it is one of the session's account; null for any other, whether it is there or not. */
  async work(token: string, id: string, time: number): Promise<Work | null> {
    const designer = this.#approved(await tokenHash(token), time);
    const row = this.ctx.storage.sql.exec<WorkRow>(`SELECT ${WORK_COLUMNS} FROM ${WORK_TABLES} WHERE w.id = ? AND w.designer = ?`, id, designer).toArray()[0];
    return row === undefined ? null : workOfRow(row);
  }

  /** A work as `work` gives it, with one of its pictures. */
  async picture(token: string, id: string, kind: PictureKind, time: number): Promise<{ work: Work; bytes: Uint8Array } | null> {
    const work = await this.work(token, id, time);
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

  /** Why the account of this designer number may have no work more, or null. The listed ones do not count. */
  #noRoom(designer: string): UploadRefusal | null {
    const count = (where: string, ...values: string[]): number => this.ctx.storage.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM works ${where}`, ...values).one().n;
    return count("WHERE state != 'listed' AND designer = ?", designer) >= WORKS_MOST ? "works" : count("WHERE state != 'listed'") >= WORKS_MOST_ALL ? "studio_full" : null;
  }

  /**
   * Whether the session's account may upload a picture now, for a work more
   * (`another`) or for one it has: null if it may, and the upload is counted
   * in the day's then, before the file is read, so that one that is not
   * taken counts too. Without a session of an approved account: `works`.
   */
  async mayUpload(token: string, another: boolean, time: number): Promise<UploadRefusal | null> {
    const sql = this.ctx.storage.sql;
    const designer = this.#approved(await tokenHash(token), time);
    if (designer === null) return "works";
    const full = another ? this.#noRoom(designer) : null;
    if (full !== null) return full;
    const [day, key] = [dayOf(time), uploadsOf(designer)];
    const uploaded = sql.exec<{ n: number }>("SELECT n FROM sends WHERE day = ? AND key = ?", day, key).toArray()[0]?.n ?? 0;
    if (uploaded >= UPLOADS_PER_DAY) return "uploads";
    sql.exec("INSERT INTO sends (day, key, n) VALUES (?, ?, 1) ON CONFLICT (day, key) DO UPDATE SET n = n + 1", day, key);
    return null;
  }

  #keepPictures(id: string, pictures: Pictures): void {
    const sql = this.ctx.storage.sql;
    sql.exec("DELETE FROM pictures WHERE work = ?", id);
    for (const [kind, bytes] of Object.entries(pictures) as [PictureKind, Uint8Array][]) {
      for (let part = 0; part * PART_BYTES < bytes.length; part++) sql.exec("INSERT INTO pictures (work, kind, part, bytes) VALUES (?, ?, ?, ?)", id, kind, part, bytes.slice(part * PART_BYTES, (part + 1) * PART_BYTES).buffer);
    }
  }

  /** Adds a work to the session's account and gives its ID, or why it may have none more: looked at again here, as two uploads may have come at once. */
  async addWork(token: string, fields: WorkFields, contrasts: readonly BlockContrast[], pictures: Pictures, time: number): Promise<{ readonly id: string } | UploadRefusal> {
    const session = await tokenHash(token);
    const id = hex(crypto.getRandomValues(new Uint8Array(16)).buffer);
    return this.ctx.storage.transactionSync(() => {
      const designer = this.#approved(session, time);
      const full = designer === null ? "works" : this.#noRoom(designer);
      if (full !== null) return full;
      this.ctx.storage.sql.exec("INSERT INTO works (id, designer, made, name, ink, shade, subjects, contrasts, revision) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)", id, designer, time, fields.name, fields.ink, STORED_SHADES.indexOf(fields.shade), JSON.stringify(fields.subjects), JSON.stringify(contrasts));
      this.#keepPictures(id, pictures);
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
  async changeWork(token: string, of: Work, fields: WorkFields, contrasts: readonly BlockContrast[], pictures: Pictures | null, time: number, choice?: SeriesChoice): Promise<"saved" | "changed" | "series"> {
    const session = await tokenHash(token);
    return this.ctx.storage.transactionSync(() => {
      const designer = this.#approved(session, time);
      if (designer === null) return "changed";
      const sql = this.ctx.storage.sql;
      const series = choice === undefined ? of.series?.id ?? null : this.#seriesId(designer, choice);
      if (series === undefined) return "series";
      const { rowsWritten } = sql.exec(
        "UPDATE works SET name = ?, ink = ?, shade = ?, subjects = ?, contrasts = ?, series = ?, revision = revision + 1 WHERE id = ? AND designer = ? AND revision = ? AND state IN ('draft', 'returned')",
        fields.name,
        fields.ink,
        STORED_SHADES.indexOf(fields.shade),
        JSON.stringify(fields.subjects),
        JSON.stringify(contrasts),
        series,
        of.id,
        designer,
        of.revision,
      );
      if (choice !== undefined) this.#dropSeries();
      if (rowsWritten === 0) return "changed";
      if (pictures !== null) this.#keepPictures(of.id, pictures);
      return "saved";
    });
  }

  /** Deletes a work of the session's account, with its pictures, if its designer may (work.ts, `mayDelete`). Whether it did. */
  async deleteWork(token: string, id: string, time: number): Promise<boolean> {
    const session = await tokenHash(token);
    return this.ctx.storage.transactionSync(() => {
      if (this.ctx.storage.sql.exec("DELETE FROM works WHERE id = ? AND designer = ? AND state NOT IN ('approved', 'listed')", id, this.#approved(session, time)).rowsWritten === 0) return false;
      this.ctx.storage.sql.exec("DELETE FROM pictures WHERE work = ?", id);
      this.#dropSeries();
      return true;
    });
  }

  /** The series of the session's account, by name. */
  async series(token: string, time: number): Promise<Series[]> {
    const designer = this.#approved(await tokenHash(token), time);
    return this.ctx.storage.sql.exec<Series & Record<string, SqlStorageValue>>("SELECT id, name FROM series WHERE designer = ? ORDER BY name", designer).toArray().map(({ id, name }) => ({ id, name }));
  }

  /** A new series whose name already exists is the existing one. */
  #seriesId(designer: string, choice: SeriesChoice): string | null | undefined {
    if (choice.kind === "none") return null;
    const sql = this.ctx.storage.sql;
    if (choice.kind === "new") {
      sql.exec("INSERT OR IGNORE INTO series (id, designer, name) VALUES (?, ?, ?)", hex(crypto.getRandomValues(new Uint8Array(8)).buffer), designer, choice.name);
      return sql.exec<{ id: string }>("SELECT id FROM series WHERE designer = ? AND name = ?", designer, choice.name).toArray()[0]?.id;
    }
    return sql.exec<{ id: string }>("SELECT id FROM series WHERE designer = ? AND id = ?", designer, choice.id).toArray()[0]?.id;
  }

  /** Deletes the series no work is in: one is kept for the works that are in it. */
  #dropSeries(): void {
    this.ctx.storage.sql.exec("DELETE FROM series WHERE id NOT IN (SELECT series FROM works WHERE series IS NOT NULL)");
  }

  /**
   * Submits the work as saved, if it is still at the revision the form showed
   * and has everything it needs. Records the terms the designer agreed to.
   */
  async submitWork(token: string, of: Pick<Work, "id" | "revision">, terms: string, time: number): Promise<Submitted | null> {
    const session = await tokenHash(token);
    return this.ctx.storage.transactionSync(() => {
      const sql = this.ctx.storage.sql;
      const designer = this.#approved(session, time);
      const row = sql.exec<WorkRow>(`SELECT ${WORK_COLUMNS} FROM ${WORK_TABLES} WHERE w.id = ? AND w.designer = ?`, of.id, designer).toArray()[0];
      if (designer === null || row === undefined) return null;
      const work = workOfRow(row);
      if (!mayChange(work)) return "locked";
      if (work.revision !== of.revision) return "changed";
      if (missingOf(work).length > 0) return "missing";
      sql.exec("UPDATE works SET state = 'in_review', submitted = ?, terms = ?, told = 0, reason = NULL, revision = revision + 1 WHERE id = ?", time, terms, of.id);
      return "submitted";
    });
  }

  /** Returns the designer's submission at this revision to draft, keeping its settings and last submission. */
  async withdrawWork(token: string, of: Pick<Work, "id" | "revision">, time: number): Promise<boolean> {
    const designer = this.#approved(await tokenHash(token), time);
    return this.ctx.storage.sql.exec("UPDATE works SET state = 'draft', revision = revision + 1 WHERE id = ? AND designer = ? AND revision = ? AND state = 'in_review'", of.id, designer, of.revision).rowsWritten > 0;
  }

  /** A draft with a last submission is a withdrawn work, for an old review form. */
  async wasWithdrawn(id: string): Promise<boolean> {
    return this.ctx.storage.sql.exec("SELECT 1 FROM works WHERE id = ? AND state = 'draft' AND submitted IS NOT NULL", id).toArray().length > 0;
  }

  /** The works in review, for the review pages, or the one of this ID: the ones submitted first come first. Or the ones that are approved and not listed yet. */
  async inReview(id: string | null = null, state: "in_review" | "approved" = "in_review"): Promise<InReview[]> {
    return this.ctx.storage.sql
      .exec<WorkRow & { email: string; credit: string; link: string }>(
        `SELECT ${WORK_COLUMNS}, a.email AS email, a.name AS credit, a.link AS link FROM ${WORK_TABLES} JOIN accounts a ON a.designer = w.designer WHERE w.state = ?2 AND (?1 IS NULL OR w.id = ?1) ORDER BY w.submitted, w.id`,
        id,
        state,
      )
      .toArray()
      .map((r) => ({ work: workOfRow(r), email: r.email, credit: r.credit, link: r.link }));
  }

  /** A work in review, with one of its pictures, for the review pages. */
  async pictureInReview(id: string, kind: PictureKind): Promise<{ work: Work; bytes: Uint8Array } | null> {
    const [found] = await this.inReview(id);
    return found === undefined ? null : { work: found.work, bytes: this.#picture(id, kind) };
  }

  /** Approves the work in review the maintainer saw (`revision`), as they said it is. Whether it did: not for one that was approved, returned or deleted since. */
  async approveWork(id: string, revision: number, said: Approval): Promise<boolean> {
    return (
      this.ctx.storage.sql.exec("UPDATE works SET state = 'approved', subjects = ?, code = ?, revision = revision + 1 WHERE id = ? AND revision = ? AND state = 'in_review'", JSON.stringify(said.subjects), said.code, id, revision).rowsWritten > 0
    );
  }

  /**
   * An approved work as the back end is asked to list it (listing.ts), with its
   * picture, and the revision it is at; null for any other. The same each time it is asked while the
   * work is approved: nothing of it can be changed then. A series goes by the
   * code the back end gave it, or by its name while it has none.
   */
  async toList(id: string): Promise<{ readonly revision: number; readonly work: StudioWork } | null> {
    const row = this.ctx.storage.sql
      .exec<WorkRow & { designer: string; credit: string; code: string | null; series_code: string | null }>(
        `SELECT ${WORK_COLUMNS}, w.designer AS designer, w.code AS code, s.code AS series_code, a.name AS credit FROM ${WORK_TABLES} JOIN accounts a ON a.designer = w.designer WHERE w.id = ? AND w.state = 'approved'`,
        id,
      )
      .toArray()[0];
    if (row === undefined) return null;
    const { name, ink, shade, subjects, series, revision } = workOfRow(row);
    return { revision, work: { id, code: row.code, name, credit: row.credit, ink, shade, designer: row.designer, series: series === null ? null : row.series_code === null ? { name: series.name } : { code: row.series_code }, categories: subjects, picture: this.#picture(id, "whole") } };
  }

  /**
   * The back end listed a work: its code, its series' and where its picture is are kept, and the whole picture, which is
   * public now, is deleted. The email of its designer, who is to be told; `listed` for one that was by another press of
   * the button; null for one that is not here any more. Taken for a work that is back in review too: a press that
   * was refused may have come between, and what is listed is.
   */
  async wasListed(id: string, face: { readonly code: string; readonly series: string | null; readonly picture: string }, time: number): Promise<{ readonly email: string } | "listed" | null> {
    return this.ctx.storage.transactionSync(() => {
      const sql = this.ctx.storage.sql;
      const row = sql.exec<{ email: string; state: WorkState }>("SELECT a.email AS email, w.state AS state FROM works w JOIN accounts a ON a.designer = w.designer WHERE w.id = ?", id).toArray()[0];
      if (row === undefined) return null;
      if (row.state === "listed") return "listed";
      sql.exec("UPDATE works SET state = 'listed', code = ?, listed = ?, picture = ?, reason = NULL, revision = revision + 1 WHERE id = ?", face.code, time, face.picture, id);
      if (face.series !== null) sql.exec("UPDATE series SET code = ? WHERE id = (SELECT series FROM works WHERE id = ?)", face.series, id);
      sql.exec("DELETE FROM pictures WHERE work = ? AND kind = 'whole'", id);
      return { email: row.email };
    });
  }

  /** The back end refused the approved work as it was at `revision`: it is in review again, and what the maintainer said of it, the subjects apart, is for them to say again. Whether it did: not if another press of the button came to something first. */
  async notListed(id: string, revision: number): Promise<boolean> {
    return this.ctx.storage.sql.exec("UPDATE works SET state = 'in_review', code = NULL, revision = revision + 1 WHERE id = ? AND revision = ? AND state = 'approved'", id, revision).rowsWritten > 0;
  }

  /** Whether the work is listed. */
  async isListed(id: string): Promise<boolean> {
    return this.ctx.storage.sql.exec("SELECT 1 FROM works WHERE id = ? AND state = 'listed'", id).toArray().length > 0;
  }

  /** Returns the work in review the maintainer saw, with why. The email of its designer, who is to be told; null if it did not, as `approveWork`. */
  async returnWork(id: string, revision: number, reason: string): Promise<string | null> {
    const [found] = await this.inReview(id);
    if (found === undefined) return null;
    return this.ctx.storage.sql.exec("UPDATE works SET state = 'returned', reason = ?, revision = revision + 1 WHERE id = ? AND revision = ? AND state = 'in_review'", reason, id, revision).rowsWritten > 0 ? found.email : null;
  }

  /** What the review pages list at `time`, after what has run out is deleted: no sign-up is shown that is past its 30 days. */
  async listed(time: number): Promise<Listing> {
    const sql = this.ctx.storage.sql;
    this.#sweep(time);
    const of = (state: AccountState, order: string): Listed[] => sql.exec<{ email: string; name: string; link: string; created: number; designer: string }>(`SELECT email, name, link, created, designer FROM accounts WHERE state = ? ORDER BY ${order}`, state).toArray();
    return { pending: of("pending", "created, email"), approved: of("approved", "email"), disabled: sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM disabled").one().n };
  }

  /** Approves the account of `email` that waits. Whether it did: not for an email with no account, or one approved already. */
  async approve(email: string, time: number): Promise<boolean> {
    this.#sweep(time);
    return this.ctx.storage.sql.exec("UPDATE accounts SET state = 'approved' WHERE email = ? AND state = 'pending'", email).rowsWritten > 0;
  }

  /**
   * Does not approve the account of `email` that waits: it is deleted, with
   * its sessions and its code, and nothing of it is kept. The email may sign
   * up again. Whether it did: not for an email with no account, or an
   * approved one.
   */
  async reject(email: string): Promise<boolean> {
    const sql = this.ctx.storage.sql;
    if (sql.exec("DELETE FROM accounts WHERE email = ? AND state = 'pending'", email).rowsWritten === 0) return false;
    sql.exec("DELETE FROM sessions WHERE email = ?", email);
    sql.exec("DELETE FROM codes WHERE email = ?", email);
    return true;
  }

  /**
   * Disables the account of `email`: it is deleted, its designer number with
   * it, with its sessions, its code and its works, and the email's hash is kept with `time`, so that it logs in
   * no more and signs up no more (`askCode`). Whether it did: not for an
   * email with no account.
   */
  async disable(email: string, time: number): Promise<boolean> {
    const sql = this.ctx.storage.sql;
    const hash = await disabledHash(email);
    return this.ctx.storage.transactionSync(() => {
      const account = sql.exec<{ designer: string }>("SELECT designer FROM accounts WHERE email = ? AND state = 'approved'", email).toArray()[0];
      if (account === undefined) return false;
      sql.exec("DELETE FROM pictures WHERE work IN (SELECT id FROM works WHERE designer = ?)", account.designer);
      sql.exec("DELETE FROM works WHERE designer = ?", account.designer);
      sql.exec("DELETE FROM series WHERE designer = ?", account.designer);
      sql.exec("DELETE FROM sends WHERE key = ?", uploadsOf(account.designer));
      sql.exec("DELETE FROM accounts WHERE email = ?", email);
      sql.exec("DELETE FROM sessions WHERE email = ?", email);
      sql.exec("DELETE FROM codes WHERE email = ?", email);
      sql.exec("INSERT OR IGNORE INTO disabled (hash, at) VALUES (?, ?)", hash, time);
      return true;
    });
  }

  /** Totals for the back end. Expired registrations are absent, as on the review page. */
  async reviewCounts(time: number): Promise<ReviewCounts> {
    return this.ctx.storage.sql.exec<{ registrations: number; works: number }>(
      `SELECT
        (SELECT COUNT(*) FROM accounts WHERE state = 'pending' AND created > ?) AS registrations,
        (SELECT COUNT(*) FROM works WHERE state = 'in_review') AS works`,
      time - PENDING_MS,
    ).one();
  }

  /**
   * The sign-ups that wait, or the works in review, that no mail told the
   * maintainers of, at `time`, if a mail of them is to be tried now: null
   * when there are none, or when one of their kind was tried in this hour
   * (UTC) already. Asking counts as the hour's try: a mail that fails is not
   * tried again until the next.
   */
  async newOnes(kind: "signups" | "works", time: number): Promise<NewOnes | null> {
    const sql = this.ctx.storage.sql;
    this.#sweep(time);
    const hour = new Date(time).toISOString().slice(0, 13);
    const tried = kind === "signups" ? "notice_tried" : "works_notice_tried";
    if (sql.exec<{ value: string }>("SELECT value FROM kept WHERE name = ?", tried).toArray()[0]?.value === hour) return null;
    const { count, through } = sql
      .exec<{ count: number; through: number | null }>(kind === "signups" ? "SELECT COUNT(*) AS count, MAX(created) AS through FROM accounts WHERE state = 'pending' AND told = 0" : "SELECT COUNT(*) AS count, MAX(submitted) AS through FROM works WHERE state = 'in_review' AND told = 0")
      .one();
    if (count === 0 || through === null) return null;
    sql.exec("INSERT OR REPLACE INTO kept (name, value) VALUES (?, ?)", tried, hour);
    return { count, through };
  }

  /** A mail told the maintainers of the sign-ups made, or the works submitted, up to `through`: they are counted in no later one. A work submitted again is (`submitWork`). */
  async toldOf(kind: "signups" | "works", through: number): Promise<void> {
    this.ctx.storage.sql.exec(kind === "signups" ? "UPDATE accounts SET told = 1 WHERE created <= ?" : "UPDATE works SET told = 1 WHERE submitted <= ?", through);
  }

  /**
   * Deletes what has run out at `time`: codes, sessions, the counts of
   * earlier days, and the accounts that were not approved in PENDING_MS,
   * with their sessions.
   */
  #sweep(time: number): void {
    const sql = this.ctx.storage.sql;
    sql.exec("DELETE FROM codes WHERE expires <= ?", time);
    sql.exec("DELETE FROM sessions WHERE expires <= ?", time);
    sql.exec("DELETE FROM sends WHERE day < ?", dayOf(time));
    sql.exec("DELETE FROM sessions WHERE email IN (SELECT email FROM accounts WHERE state = 'pending' AND created <= ?)", time - PENDING_MS);
    sql.exec("DELETE FROM accounts WHERE state = 'pending' AND created <= ?", time - PENDING_MS);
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
