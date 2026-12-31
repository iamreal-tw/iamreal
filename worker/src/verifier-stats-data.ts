/** The private R2 prefix for completed days, outside the client counts and connection log. */
export const VERIFIER_STATS_PREFIX = "count-totals/verifier/";

export function emptyVerifierDay() {
  return {
    submissions: 0,
    submissions_g2: 0,
    submissions_g3: 0,
    cold_submissions: 0,
    submit_at_most_5s: 0,
    submit_over_5s_at_most_10s: 0,
    submit_over_10s: 0,
  };
}

export const MINUTE_MS = 60_000;

export type VerifierDay = ReturnType<typeof emptyVerifierDay> & {
  /** How often an object gave a submission no verdict, by "object stage reason" (submit-timing.ts, `VerifierAttempt`). Absent if it never did. */
  unavailable?: Record<string, number>;
};
export type SubmitBand = "submit_at_most_5s" | "submit_over_5s_at_most_10s" | "submit_over_10s";

export function submitBand(ms: number): SubmitBand {
  if (ms <= 5_000) return "submit_at_most_5s";
  if (ms <= 10_000) return "submit_over_5s_at_most_10s";
  return "submit_over_10s";
}
