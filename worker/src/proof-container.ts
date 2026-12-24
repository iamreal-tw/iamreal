import { DurableObject } from "cloudflare:workers";
import { CIRCUITS } from "iamreal-protocol/circuits.ts";
import { taiwanDay } from "iamreal-protocol/date.ts";
import type { IssuerName } from "./issuers.ts";
import { isOverloaded } from "./rate-limit.ts";
import { TREE_URL, containerTreeBuilder } from "./container-tree.ts";
import {
  CONTAINER_TIMING_HEADER, SUBMIT_TIMING_HEADER, VERIFIER_COLD_HEADER, containerTimingHeader, readVerificationTiming,
  submitTimingEnabled, type ContainerTiming,
} from "./submit-timing.ts";
import { VERDICT_BY, beforeDeadline, containerVerifier, remaining, type ContainerVerifier } from "./verify.ts";
import { verifierMinute } from "./verifier-stats-data.ts";
import { verifierStatsOf } from "./verifier-stats.ts";

const PORT = 8080;
const IDLE_MS = 5 * 60 * 1_000;
const START_TIMEOUT_MS = 20_000;
// The apps give up on a submission after 30s, so its first instance gets less time
// to start: enough is left to verify on another one.
const FIRST_START_TIMEOUT_MS = 10_000;
const RESTART_WAIT_MS = 1_000;
const VERIFY_TIMEOUT_MS = 35_000;
// Longer than KEY_LOAD_TIMEOUT_SECONDS in container-verify.py. Python serves one
// request at a time, so giving up first would leave health probes waiting on the load.
const WARM_TIMEOUT_MS = 65_000;
const TREE_PORT_TIMEOUT_MS = 45_000;
const ISSUER_BY_DIGEST = new Map<string, IssuerName>(
  Object.values(CIRCUITS).map((circuit) => [circuit.verificationKeySha256, circuit.issuer]),
);

// Only the DO may request a replay. Never forward this header to Python.
const RETRY_BY = "X-Iamreal-Retry-By";

function retryable(error: unknown, transport: "stub" | "port"): boolean {
  if (!(error instanceof Error) || isOverloaded(error) || error.name === "AbortError" || error.name === "TimeoutError") return false;
  if ("retryable" in error) return error.retryable === true;
  if (transport === "stub") return false;
  // A port disconnect may surface as a socket error without the DO flag.
  if ("code" in error && ["ECONNRESET", "ECONNREFUSED", "EPIPE"].includes(String(error.code))) return true;
  // Cloudflare's own words for a connection the container never accepted.
  if (/container is (?:not running|not listening|taking too long to accept the connection)/i.test(error.message)) return true;
  return /\b(ECONNRESET|ECONNREFUSED|EPIPE|network connection lost|connection (?:refused|reset|closed))\b/i.test(error.message);
}

/** The container did not start, so nothing was sent to it. */
class NotStarted extends Error {}

/** Tells the Worker that no verdict was lost, and by when a replay must end. */
const replayBefore = (deadline: number) => new Response(null, { status: 502, headers: { [RETRY_BY]: String(deadline) } });

type RuntimeContainer = NonNullable<DurableObjectState["container"]>;

/** Each named object manages its own private instance of the proof image. */
export class ProofContainer extends DurableObject<Env> {
  private starting?: { readonly ready: Promise<void>; readonly coldStart: boolean };
  private listening = false;
  private warming?: Promise<boolean>;
  private verifying = 0;
  private keyLoads = 0;

  protected get container(): DurableObjectState["container"] {
    return this.ctx.container;
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.url === TREE_URL) return this.forward(request);
    const path = new URL(request.url).pathname;
    const operation = request.method === "POST" ? /^\/(warm|verify)\/([0-9a-f]{64})$/.exec(path) : null;
    const issuer = operation === null ? undefined : ISSUER_BY_DIGEST.get(operation[2]!);
    // Each issuer has its own object. Publish the whole operation before
    // yielding, including the interval in which the port is still starting.
    if (path.startsWith("/warm/")) {
      if (this.verifying && !this.warming) return new Response(null, { status: 204 });
      if (!this.warming) {
        this.warming = this.warm(request, issuer).finally(() => { this.warming = undefined; });
        // The Worker's own waitUntil ends 30s after it answers. The load must outlive that disconnect.
        this.ctx.waitUntil(this.warming);
      }
      return new Response(null, { status: await this.warming ? 204 : 503 });
    }
    const timing: ContainerTiming | undefined = submitTimingEnabled(this.env)
      && operation?.[1] === "verify"
      && request.headers.get(SUBMIT_TIMING_HEADER) === "1"
      ? { stage: "start", joinedStart: !!this.starting, joinedWarm: !!this.warming, warmWaitMs: 0, coldStart: false, readyMs: 0 }
      : undefined;
    const priorLoads = this.keyLoads;
    this.verifying++;
    let response: Response;
    try {
      response = await this.forward(request, issuer, this.warming, timing);
    } catch (error) {
      if (isOverloaded(error)) throw error;
      // Local failures must not look like retryable stub failures. Keep
      // the same behavior with timing disabled and never return error text.
      response = new Response(null, { status: 502 });
    } finally {
      this.verifying--;
    }
    // A key load reported while this submission was in flight may have
    // come from the shared warm or from an earlier verification.
    const waitedForKey = issuer !== undefined && this.keyLoads !== priorLoads;
    if (!timing && !waitedForKey) return response;
    const headers = new Headers(response.headers);
    if (waitedForKey) headers.set(VERIFIER_COLD_HEADER, "1");
    if (timing) headers.set(CONTAINER_TIMING_HEADER, containerTimingHeader(timing));
    return new Response(response.body, { status: response.status, headers });
  }

  private async warm(request: Request, issuer?: IssuerName): Promise<boolean> {
    try {
      const response = await this.forward(request, issuer);
      void response.body?.cancel().catch(() => {});
      if (response.status === 204) return true;
    } catch {
      // A failed speculative warm must not fail the actual submission.
    }
    this.listening = false;
    return false;
  }

  private async forward(request: Request, issuer?: IssuerName, warming?: Promise<boolean>, timing?: ContainerTiming): Promise<Response> {
    const container = this.container;
    if (!container) throw new Error("Proof Container binding unavailable");
    const started = Date.now();
    const path = new URL(request.url).pathname;
    const portTimeout = request.url === TREE_URL ? TREE_PORT_TIMEOUT_MS
      : path.startsWith("/warm/") ? WARM_TIMEOUT_MS : VERIFY_TIMEOUT_MS;
    if (issuer !== undefined && container.running) this.observe(issuer, started);
    try {
      const replayBy = Number(request.headers.get(RETRY_BY) ?? Infinity);
      const firstVerify = path.startsWith("/verify/") && !Number.isFinite(replayBy);
      const startupDeadline = Math.min(replayBy, started + (firstVerify ? FIRST_START_TIMEOUT_MS : START_TIMEOUT_MS));
      try {
        await this.ensureListening(container, startupDeadline, timing, issuer);
      } catch (error) {
        // A verification may have joined a failing warm's startup. Give it
        // its own chance within the original budget, never a second one.
        if (!warming || isOverloaded(error)) throw error;
        await this.ensureListening(container, startupDeadline, timing, issuer);
        warming = undefined;
      }
      const deadline = Math.min(replayBy, Date.now() + portTimeout);
      if (warming) {
        if (timing) timing.stage = "warm";
        const waitStarted = Date.now();
        let warmed: boolean;
        try {
          warmed = await beforeDeadline(deadline, warming);
        } finally {
          if (timing) timing.warmWaitMs = Date.now() - waitStarted;
        }
        if (!warmed) await this.ensureListening(container, Math.min(deadline, Date.now() + START_TIMEOUT_MS), timing, issuer);
      }
      if (timing) timing.stage = "body";
      // Preserve the known body size when workerd streams the DO request.
      const headers = new Headers({ "Content-Type": "application/octet-stream" });
      if (timing) headers.set(SUBMIT_TIMING_HEADER, "1");
      const body = await beforeDeadline(deadline, request.arrayBuffer());
      if (timing) timing.stage = "port";
      try {
        const response = await beforeDeadline(deadline, container.getTcpPort(PORT).fetch(request.url, {
          method: request.method, headers, body, redirect: "manual",
          signal: AbortSignal.timeout(remaining(deadline)),
        }));
        if (response.headers.has(RETRY_BY)) throw new Error("Unexpected verifier response header");
        if (issuer !== undefined && response.headers.get(VERIFIER_COLD_HEADER) === "1") this.keyLoads++;
        if (timing) timing.stage = "reply";
        if (response.status !== 200 || request.url === TREE_URL) return response;
        // The Worker must also finish reading the verdict before this deadline.
        const reply = new Response(response.body, { status: response.status, headers: response.headers });
        reply.headers.set(VERDICT_BY, String(deadline));
        return reply;
      } catch (error) {
        if (!retryable(error, "port")) throw error;
        this.listening = false;
        if (!path.startsWith("/verify/")) throw error;
        return replayBefore(deadline);
      }
    } catch (error) {
      if (!(error instanceof NotStarted) || !path.startsWith("/verify/")) throw error;
      return replayBefore(Math.min(Number(request.headers.get(RETRY_BY) ?? Infinity), Date.now() + VERIFY_TIMEOUT_MS));
    } finally {
      const finished = Date.now();
      if (issuer !== undefined && verifierMinute(finished) !== verifierMinute(started) && container.running) {
        this.observe(issuer, finished);
      }
    }
  }

  private async ensureListening(container: RuntimeContainer, deadline: number, timing?: ContainerTiming, issuer?: IssuerName): Promise<void> {
    if (timing) timing.stage = "start";
    if (Date.now() >= deadline) throw new NotStarted();
    const coldStart = !container.running;
    if (coldStart) this.listening = false;
    if (this.listening) return;
    const started = Date.now();
    const startup = this.starting ??= {
      coldStart,
      ready: beforeDeadline(deadline, this.ready(container, deadline, issuer))
        .then(() => { this.listening = true; })
        .finally(() => { this.starting = undefined; }),
    };
    if (timing) timing.coldStart ||= startup.coldStart;
    try {
      await beforeDeadline(deadline, startup.ready);
    } catch (error) {
      if (isOverloaded(error)) throw error;
      throw new NotStarted();
    } finally {
      if (timing) timing.readyMs += Date.now() - started;
    }
  }

  private observe(issuer: IssuerName, at: number, woke = false): void {
    // A probe sent to this DO would itself postpone its inactivity timeout.
    const through = verifierMinute(at + IDLE_MS);
    const day = woke ? taiwanDay(at) : undefined;
    this.ctx.waitUntil(Promise.resolve().then(() => verifierStatsOf(this.env).observe(issuer, through, day)).catch(() => {}));
  }

  /** The platform may have no instance to give for a while ("There is no container
   * instance that can be provided to this Durable Object, try again later").
   * start() still returns. The container then stops running and later calls
   * reject, so keep starting it until the deadline. */
  private async ready(container: RuntimeContainer, deadline: number, issuer?: IssuerName): Promise<void> {
    let started = false;
    let idleSet = false;
    while (Date.now() < deadline) {
      try {
        if (!container.running) {
          container.start({ enableInternet: false });
          started = true;
          idleSet = false;
        }
        if (!idleSet) {
          await container.setInactivityTimeout(IDLE_MS);
          idleSet = true;
        }
        // A Container is marked running before its HTTP server binds the port.
        const health = await container.getTcpPort(PORT).fetch("http://container/health", {
          redirect: "manual", signal: AbortSignal.timeout(Math.min(500, remaining(deadline))),
        });
        void health.body?.cancel().catch(() => {});
        if (health.status === 200) {
          if (started && issuer !== undefined) this.observe(issuer, Date.now(), true);
          return;
        }
      } catch (error) {
        if (isOverloaded(error)) throw error;
        // No instance yet, or the port refuses connections during startup.
      }
      await scheduler.wait(Math.min(container.running ? 100 : RESTART_WAIT_MS, remaining(deadline)));
    }
    throw new Error("Proof Container did not become ready");
  }
}

export function proofVerifierOf(env: Env): ContainerVerifier {
  return containerVerifier(async (request, instance, verification) => {
    if (!verification) return env.PROOF_CONTAINER.getByName(instance).fetch(request);
    const metrics = verification.timing;
    const timing = metrics?.detailed === false ? undefined : metrics;
    const send = async (req: Request, to: string, deadline: number) => {
      try {
        const response = await beforeDeadline(deadline, env.PROOF_CONTAINER.getByName(to).fetch(req));
        if (metrics !== undefined && response.headers.get(VERIFIER_COLD_HEADER) === "1") metrics.cold = true;
        if (timing) {
          timing.status = response.status;
          timing.stage = "reply";
          timing.overloaded = false;
          timing.retryable ||= response.headers.has(RETRY_BY);
        }
        return response;
      } catch (error) {
        if (timing) {
          timing.stage = "stub";
          timing.status = undefined;
          timing.overloaded = isOverloaded(error);
          timing.retryable ||= retryable(error, "stub");
        }
        throw error;
      }
    };

    // One owner for both kinds of retry. Only a verification can be replayed,
    // never a whole submission or a request that already returned a verdict.
    const started = Date.now();
    const limit = started + START_TIMEOUT_MS + VERIFY_TIMEOUT_MS;
    let deadline: number;
    try {
      const response = await send(request, instance, limit);
      if (response.status !== 502 || !response.headers.has(RETRY_BY)) return response;
      deadline = Math.min(limit, Number(response.headers.get(RETRY_BY)));
      if (timing) {
        readVerificationTiming(response.headers, timing);
        timing.retryStage = timing.stage === "start" ? "start" : "port";
      }
    } catch (error) {
      if (!retryable(error, "stub")) throw error;
      if (timing) timing.retryStage = "stub";
      // A lost stub response cannot tell us when startup finished. Charge
      // the entire elapsed time against the shorter budget in this case.
      deadline = started + VERIFY_TIMEOUT_MS;
    }
    const headers = new Headers(request.headers);
    headers.set(RETRY_BY, String(deadline));
    const replay = new Request(request.url, {
      method: "POST", body: verification.body, headers, redirect: "manual",
      signal: AbortSignal.timeout(remaining(deadline)),
    });
    // The instance that failed may take a while to come back, for example when a
    // deploy stops its container. The verifier keeps nothing of a proof.
    return send(replay, verification.another(), deadline);
  });
}

export function crlTreeBuilderOf(env: Env, timeoutMs: number) {
  return containerTreeBuilder((request) => env.PROOF_CONTAINER.getByName("crl-tree").fetch(request), timeoutMs);
}
