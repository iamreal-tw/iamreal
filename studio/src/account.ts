// An account as the rest of the studio sees it (accounts.ts keeps them).
// This file holds no code of the Worker's runtime, so that the pages and
// the tests read it on their own.

/** An account without Threads predates account confirmation. */
export interface Account {
  readonly email: string;
  readonly threads: string | null;
  readonly pendingThreads?: string;
  readonly threadsRevision?: number;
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
