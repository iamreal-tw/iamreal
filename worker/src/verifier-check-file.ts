/** The file of the public data where a deployed version says whether its verifier works (verifier-check.ts). */
export const VERIFIER_CHECK_KEY = "verifier/check.json";

export interface VerifierCheck {
  /** The Worker's version, as Cloudflare names it. */
  readonly version: string;
  readonly checked: string;
  readonly passed: boolean;
  /** How many times this version was checked. */
  readonly tries: number;
  /** The verdicts on a valid proof and on the same with one bit changed. `null`: there was none. */
  readonly proofs: readonly { readonly issuer: string; readonly valid: boolean | null; readonly changed: boolean | null }[];
}
