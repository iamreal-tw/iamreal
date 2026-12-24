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

export interface ContainerTiming {
  stage: "start" | "warm" | "body" | "port" | "reply";
  joinedStart: boolean;
  joinedWarm: boolean;
  warmWaitMs: number;
  coldStart: boolean;
  readyMs: number;
}

export function containerTimingHeader(t: ContainerTiming): string {
  return [Number(t.coldStart), t.readyMs, t.stage, Number(t.joinedStart), Number(t.joinedWarm), t.warmWaitMs].join(",");
}

export interface VerificationTiming {
  stage?: ContainerTiming["stage"] | "stub";
  joinedStart?: boolean;
  joinedWarm?: boolean;
  warmWaitMs?: number;
  retryStage?: "start" | "port" | "stub";
  retryable?: boolean;
  overloaded?: boolean;
  status?: number;
  roundTripMs?: number;
  coldStart?: boolean;
  readyMs?: number;
  keyLoaded?: boolean;
  keyLoadMs?: number;
  verifyMs?: number;
  /** The daily totals only need the cold flag. Detailed timings are opt-in on the test site. */
  detailed?: boolean;
  cold?: boolean;
}

// Accept the previous two-field header during rollout. Never log arbitrary
// header text. Both attempts contribute to the time spent waiting.
export function readVerificationTiming(headers: Headers, timing: VerificationTiming): void {
  const container = /^([01]),([0-9]{1,6})(?:,(start|warm|body|port|reply),([01]),([01]),([0-9]{1,6}))?$/.exec(headers.get(CONTAINER_TIMING_HEADER) ?? "");
  if (container !== null) {
    timing.coldStart ||= container[1] === "1";
    timing.readyMs = (timing.readyMs ?? 0) + Number(container[2]);
    if (container[3]) {
      timing.stage = container[3] as ContainerTiming["stage"];
      timing.joinedStart ||= container[4] === "1";
      timing.joinedWarm ||= container[5] === "1";
      timing.warmWaitMs = (timing.warmWaitMs ?? 0) + Number(container[6]);
    }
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
