export const SUBMIT_TIMING_HEADER = "X-Iamreal-Submit-Timing";
export const VERIFIER_TIMING_HEADER = "X-Iamreal-Verifier-Timing";
export const VERIFIER_COLD_HEADER = "X-Iamreal-Verifier-Cold";

export function submitTimingEnabled(env: { readonly PROOF_LOG_KIND?: string; readonly SUBMIT_TIMING?: string }): boolean {
  return env.PROOF_LOG_KIND === "test" && env.SUBMIT_TIMING === "1";
}

export function elapsedMs(started: number): number {
  return Math.round(performance.now() - started);
}

/** An instance that gave no verdict. */
export interface VerifierAttempt {
  readonly instance: string;
  /** `ready`: it was not given the proof. `verify`: it was. `stub`: its object did not answer. */
  readonly stage: "ready" | "verify" | "stub";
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
  status?: number;
  /** From the first instance asked to the last. */
  waitedMs?: number;
  roundTripMs?: number;
  keyLoaded?: boolean;
  keyLoadMs?: number;
  verifyMs?: number;
  /** The daily totals only need the cold flag. Detailed timings are opt-in on the test site. */
  detailed?: boolean;
  cold?: boolean;
}

/** Never log arbitrary header text. */
export function readVerificationTiming(headers: Headers, timing: VerificationTiming): void {
  const verifier = /^([01]),([0-9]{1,6})(?:,([0-9]{1,6}))?$/.exec(headers.get(VERIFIER_TIMING_HEADER) ?? "");
  if (verifier !== null) {
    const keyLoaded = verifier[1] === "1";
    const keyLoadMs = Number(verifier[2]);
    if (!keyLoaded && keyLoadMs !== 0) return;
    timing.keyLoaded = keyLoaded;
    timing.keyLoadMs = keyLoadMs;
    if (verifier[3] !== undefined) timing.verifyMs = Number(verifier[3]);
  }
}
