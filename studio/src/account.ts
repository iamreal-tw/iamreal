// An account as the rest of the studio sees it (accounts.ts keeps them).
// This file holds no code of the Worker's runtime, so that the pages and
// the tests read it on their own.

/** The states of an account. This Worker makes pending ones only; the review pages change them. */
export type AccountState = "pending" | "approved" | "disabled";

/** An account, as the pages show it to its own designer. */
export interface Account {
  readonly email: string;
  readonly name: string;
  readonly link: string;
  readonly state: AccountState;
}

/** What the sign-up form said besides the email. */
export interface Signup {
  readonly name: string;
  readonly link: string;
}
