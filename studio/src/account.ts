// An account as the rest of the studio sees it (accounts.ts keeps them).
// This file holds no code of the Worker's runtime, so that the pages and
// the tests read it on their own.

/**
 * The states of an account: made pending, when the code mailed to its email
 * is entered, and approved by a maintainer on the review pages (review/).
 * An account that is not approved, or that is disabled, is deleted: there
 * is no third state (accounts.ts, `reject`, `disable`).
 */
export type AccountState = "pending" | "approved";

/** An account, as the pages show it to its own designer. */
export interface Account {
  readonly email: string;
  readonly name: string;
  readonly link: string;
  readonly state: AccountState;
  /** Its author number (accounts.ts): what the public list of faces says of who made its faces. */
  readonly author: string;
}

/** What the sign-up form said besides the email. */
export interface Signup {
  readonly name: string;
  readonly link: string;
}

/** An account as the review pages list it to a maintainer: with when it was made, in milliseconds. */
export interface Listed {
  readonly email: string;
  readonly name: string;
  readonly link: string;
  readonly created: number;
  readonly author: string;
}

/** What the review pages list: the accounts that wait, the oldest first; the approved ones, by email; and how many emails are disabled, of which nothing but a hash is kept. */
export interface Listing {
  readonly pending: readonly Listed[];
  readonly approved: readonly Listed[];
  readonly disabled: number;
}

/** The sign-ups no mail has told the maintainers of: how many, and when the newest of them was made. */
export interface NewSignups {
  readonly count: number;
  readonly through: number;
}
