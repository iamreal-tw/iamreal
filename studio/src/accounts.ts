// The object that keeps the designers' accounts (README.md, "帳號、驗證碼、
// 登入狀態"): one object for the environment, its state in SQLite, which
// nothing reads but this Worker. Six tables:
//
// - `accounts`: an email, the name works are signed with, the link the
//   designer gave, the state (pending, approved), when it was made,
//   whether a mail has told the maintainers of it (`told`), and its author
//   number (`author`; #919): what the public list of faces says of who made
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
//   new sign-ups was last tried in (src/notice.ts).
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
//   and no day but today's (`#sweep`).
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
import { now } from "#target";
import { generatedAuthor } from "../../worker/src/generated-id.ts";
import { PENDING_DAYS } from "./account-times.ts";
import type { Account, AccountState, Listed, Listing, NewSignups, Signup } from "./account.ts";
import type { CodeLimits } from "./setting.ts";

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
    // An object made before the review pages has accounts without `told`: none of them was told of.
    if (sql.exec("SELECT 1 FROM pragma_table_info('accounts') WHERE name = 'told'").toArray().length === 0) sql.exec("ALTER TABLE accounts ADD COLUMN told INTEGER NOT NULL DEFAULT 0");
    // An object made before author numbers (#919) has accounts without one: each gets its own now.
    if (sql.exec("SELECT 1 FROM pragma_table_info('accounts') WHERE name = 'author'").toArray().length === 0) sql.exec("ALTER TABLE accounts ADD COLUMN author TEXT");
    sql.exec("CREATE UNIQUE INDEX IF NOT EXISTS accounts_author ON accounts (author)");
    this.numberAccounts();
  }

  /** Gives every account that has no author number one of its own. Public for the test build's door to it. */
  numberAccounts(): void {
    const sql = this.ctx.storage.sql;
    for (const { email } of sql.exec<{ email: string }>("SELECT email FROM accounts WHERE author IS NULL").toArray()) sql.exec("UPDATE accounts SET author = ? WHERE email = ?", this.#newAuthor(), email);
  }

  /** An author number no account has now. One that an account deleted since had is not known here any more; that the 36^8 of them give it again is not looked for. */
  #newAuthor(): string {
    for (;;) {
      const author = generatedAuthor();
      if (this.ctx.storage.sql.exec("SELECT 1 FROM accounts WHERE author = ?", author).toArray().length === 0) return author;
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
   * null from the login form's page). The new account gets its author
   * number then (`#newAuthor`). An email that was disabled has no
   * code to try (`askCode`, `disable`).
   */
  async tryCode(email: string, code: string, signup: Signup | null, time: number): Promise<string | null> {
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
    if (sql.exec("SELECT 1 FROM accounts WHERE email = ?", email).toArray().length === 0) {
      // The page the code was typed on carries what the sign-up form said (`signup`), and it is what is kept with the
      // code: so the one who types the code is the one who filled in that form, not someone who came by the login
      // form and was mailed the code of a sign-up another sent with this email.
      if (row.name === null || row.link === null || signup === null || signup.name !== row.name || signup.link !== row.link) return null;
      sql.exec("INSERT INTO accounts (email, name, link, state, created, told, author) VALUES (?, ?, ?, 'pending', ?, 0, ?)", email, row.name, row.link, time, this.#newAuthor());
    }
    sql.exec("INSERT INTO sessions (hash, email, expires) VALUES (?, ?, ?)", session, email, time + SESSION_MS);
    return token;
  }

  /** The account a session's token logs in, or null: no such session, one that ran out, or one whose account is gone. */
  async accountOf(token: string, time: number): Promise<Account | null> {
    const row = this.ctx.storage.sql
      .exec<{ email: string; name: string; link: string; state: AccountState; author: string }>(
        "SELECT a.email AS email, a.name AS name, a.link AS link, a.state AS state, a.author AS author FROM sessions s JOIN accounts a ON a.email = s.email WHERE s.hash = ? AND s.expires > ?",
        await tokenHash(token),
        time,
      )
      .toArray()[0];
    return row === undefined ? null : { email: row.email, name: row.name, link: row.link, state: row.state, author: row.author };
  }

  /** Ends the session of a token: the cookie logs in no more, wherever a copy of it is. */
  async logout(token: string): Promise<void> {
    this.ctx.storage.sql.exec("DELETE FROM sessions WHERE hash = ?", await tokenHash(token));
  }

  /** What the review pages list at `time`, after what has run out is deleted: no sign-up is shown that is past its 30 days. */
  async listed(time: number): Promise<Listing> {
    const sql = this.ctx.storage.sql;
    this.#sweep(time);
    const of = (state: AccountState, order: string): Listed[] => sql.exec<{ email: string; name: string; link: string; created: number; author: string }>(`SELECT email, name, link, created, author FROM accounts WHERE state = ? ORDER BY ${order}`, state).toArray();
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
   * Disables the account of `email`: it is deleted, its author number with
   * it, with its sessions and its code, and the email's hash is kept with `time`, so that it logs in
   * no more and signs up no more (`askCode`). Whether it did: not for an
   * email with no account.
   */
  async disable(email: string, time: number): Promise<boolean> {
    const sql = this.ctx.storage.sql;
    const hash = await disabledHash(email);
    if (sql.exec("DELETE FROM accounts WHERE email = ? AND state = 'approved'", email).rowsWritten === 0) return false;
    sql.exec("DELETE FROM sessions WHERE email = ?", email);
    sql.exec("DELETE FROM codes WHERE email = ?", email);
    sql.exec("INSERT OR IGNORE INTO disabled (hash, at) VALUES (?, ?)", hash, time);
    return true;
  }

  /**
   * The sign-ups that wait and that no mail told the maintainers of, at
   * `time`, if a mail of them is to be tried now: null when there are none,
   * or when one was tried in this hour (UTC) already. Asking counts as the
   * hour's try: a mail that fails is not tried again until the next.
   */
  async newSignups(time: number): Promise<NewSignups | null> {
    const sql = this.ctx.storage.sql;
    this.#sweep(time);
    const hour = new Date(time).toISOString().slice(0, 13);
    if (sql.exec<{ value: string }>("SELECT value FROM kept WHERE name = 'notice_tried'").toArray()[0]?.value === hour) return null;
    const { count, through } = sql.exec<{ count: number; through: number | null }>("SELECT COUNT(*) AS count, MAX(created) AS through FROM accounts WHERE state = 'pending' AND told = 0").one();
    if (count === 0 || through === null) return null;
    sql.exec("INSERT OR REPLACE INTO kept (name, value) VALUES ('notice_tried', ?)", hour);
    return { count, through };
  }

  /** A mail told the maintainers of the sign-ups made up to `through`: they are counted in no later one. */
  async toldOf(through: number): Promise<void> {
    this.ctx.storage.sql.exec("UPDATE accounts SET told = 1 WHERE created <= ?", through);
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
