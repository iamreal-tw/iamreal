export function submitTimingEnabled(env: { readonly PROOF_LOG_KIND?: string; readonly SUBMIT_TIMING?: string }): boolean {
  return env.PROOF_LOG_KIND === "test" && env.SUBMIT_TIMING === "1";
}

export function elapsedMs(started: number): number {
  return Math.round(performance.now() - started);
}

/** An object that gave no verdict. */
export interface VerifierAttempt {
  readonly instance: string;
  /** Always this word, which is part of the keys of the daily totals (verifier-stats.ts). */
  readonly stage: "verify";
  readonly reason: string;
  /** The isolate of its object (isolate.ts), if the detailed timing asked and it answered. */
  readonly isolate?: string;
}

export interface VerificationTiming {
  /** The version of the Worker whose object gave the verdict (worker-verifier.ts). */
  version?: string;
  /** The isolate of that object (isolate.ts). */
  isolate?: string;
  attempts?: VerifierAttempt[];
  /** From the first object asked to the last. */
  waitedMs?: number;
  roundTripMs?: number;
  /** The daily totals only need the cold flag. Detailed timings are opt-in on the test site. */
  detailed?: boolean;
  cold?: boolean;
}
