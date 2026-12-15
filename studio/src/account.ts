// An account as the rest of the studio sees it (accounts.ts keeps them).
// This file holds no code of the Worker's runtime, so that the pages and
// the tests read it on their own.

/** Accounts with a Threads name can still be waiting for confirmation. */
export interface Account {
  readonly email: string;
  readonly threads: string | null;
  readonly registration?: ThreadsRegistration;
  readonly pendingThreads?: { readonly threads: string; readonly confirmed: boolean };
  readonly threadsChange?: { readonly threads: string; readonly confirmation: ThreadsRegistration };
  readonly threadsRevision?: number;
}

export function hasConfirmedThreads(account: Account): boolean {
  return account.threads !== null && account.registration === undefined;
}

export interface Signup {
  readonly threads: string;
}

export interface Listed extends Account {
  readonly designer: string;
}

export interface Listing {
  readonly accounts: readonly Listed[];
  readonly disabled: number;
}

/** The submitted works, no mail has told the maintainers of: how many, and when the newest of them was made or submitted. */
export interface NewOnes {
  readonly count: number;
  readonly through: number;
}


export type ThreadsRegistration =
  | { readonly status: "waiting"; readonly code: string }
  | { readonly status: "expired" | "taken" | "rejected" | "reserved" };

export interface PendingConfirmation extends ThreadsConfirmation {
  /** The current confirmed name for a change, null for a first confirmation. */
  readonly previous: string | null;
}

export interface ThreadsConfirmation {
  readonly designer: string;
  readonly threads: string;
  readonly code: string;
  readonly requested: number;
}
