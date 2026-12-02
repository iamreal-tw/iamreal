// How long the studio keeps what it keeps (README.md, "帳號、驗證碼、登入狀態"),
// for the object that keeps it (accounts.ts) and for the pages that say so.
// This file holds no code of the Worker's runtime, so that the pages and
// the tests read it on their own.

/** How long an account that was not approved is kept, in days. */
export const PENDING_DAYS = 30;
