export const SUBMIT_TIMING_HEADER = "X-Iamreal-Submit-Timing";
export const CONTAINER_TIMING_HEADER = "X-Iamreal-Container-Timing";
export const VERIFIER_TIMING_HEADER = "X-Iamreal-Verifier-Timing";
export const VERIFIER_COLD_HEADER = "X-Iamreal-Verifier-Cold";

export function submitTimingEnabled(env: { readonly PROOF_LOG_KIND?: string; readonly SUBMIT_TIMING?: string }): boolean {
  return env.PROOF_LOG_KIND === "test" && env.SUBMIT_TIMING === "1";
}

export function elapsedMs(started: number): number {
  return Math.round(performance.now() - started);
}

export interface VerificationTiming {
  /** The daily totals only need the cold flag. Detailed timings are opt-in on the test site. */
  detailed?: boolean;
  cold?: boolean;
  roundTripMs?: number;
  coldStart?: boolean;
  readyMs?: number;
  keyLoaded?: boolean;
  keyLoadMs?: number;
  verifyMs?: number;
}

/**
 * Private HTTP response formats: cold,ready_ms from the DO, and
 * loaded,key_load_ms[,verify_ms] from Python. Flags are 0 or 1.
 */
export function readVerificationTiming(headers: Headers, timing: VerificationTiming): void {
  const container = /^([01]),([0-9]{1,6})$/.exec(headers.get(CONTAINER_TIMING_HEADER) ?? "");
  if (container !== null) {
    timing.coldStart = container[1] === "1";
    timing.readyMs = Number(container[2]);
  }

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
