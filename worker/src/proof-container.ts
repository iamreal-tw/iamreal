import { DurableObject } from "cloudflare:workers";
import { isOverloaded } from "./rate-limit.ts";
import { TREE_URL, containerTreeBuilder } from "./container-tree.ts";
import {
  CONTAINER_TIMING_HEADER, SUBMIT_TIMING_HEADER, containerTimingHeader, readVerificationTiming,
  submitTimingEnabled, type ContainerTiming,
} from "./submit-timing.ts";
import { containerVerifier, type ContainerVerifier } from "./verify.ts";

const PORT = 8080;
const IDLE_MS = 5 * 60 * 1_000;
const START_TIMEOUT_MS = 20_000;
const VERIFY_TIMEOUT_MS = 35_000;
const TREE_PORT_TIMEOUT_MS = 45_000;

// Only the DO may request a replay. Never forward this header to Python.
const RETRY_BY = "X-Iamreal-Retry-By";

function retryable(error: unknown): boolean {
  return error instanceof Error && error.name !== "AbortError" && error.name !== "TimeoutError"
    && "retryable" in error && error.retryable === true && !isOverloaded(error);
}

function connectionLost(error: unknown): boolean {
  if (!(error instanceof Error) || isOverloaded(error) || error.name === "AbortError" || error.name === "TimeoutError") return false;
  if ("code" in error && ["ECONNRESET", "ECONNREFUSED", "EPIPE"].includes(String(error.code))) return true;
  return retryable(error) || /\b(ECONNRESET|ECONNREFUSED|EPIPE|network connection lost|connection (?:refused|reset|closed))\b/i.test(error.message);
}

type RuntimeContainer = NonNullable<DurableObjectState["container"]>;

function remaining(deadline: number): number {
  const ms = deadline - Date.now();
  if (!Number.isSafeInteger(ms) || ms <= 0) throw new Error("Proof Container deadline exceeded");
  return ms;
}

// A shared operation may outlive this caller's budget. Never abort it on
// behalf of just one waiter.
async function before<T>(deadline: number, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Proof Container deadline exceeded")), remaining(deadline));
  });
  try {
    const result = await Promise.race([work, timeout]);
    remaining(deadline);
    return result;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** Each named object manages its own private instance of the proof image. */
export class ProofContainer extends DurableObject<Env> {
  private starting?: { readonly ready: Promise<void>; readonly coldStart: boolean };
  private listening = false;
  private warming?: Promise<boolean>;
  private verifying = 0;

  override async fetch(request: Request): Promise<Response> {
    if (request.url === TREE_URL) return this.forward(request);
    // Each issuer has its own object. Publish the whole operation before
    // yielding, including the interval in which the port is still starting.
    if (new URL(request.url).pathname.startsWith("/warm/")) {
      if (this.verifying && !this.warming) return new Response(null, { status: 204 });
      this.warming ??= this.warm(request).finally(() => { this.warming = undefined; });
      return new Response(null, { status: await this.warming ? 204 : 503 });
    }
    const timing: ContainerTiming | undefined = submitTimingEnabled(this.env)
      && request.method === "POST" && /^\/verify\/[0-9a-f]{64}$/.test(new URL(request.url).pathname)
      && request.headers.get(SUBMIT_TIMING_HEADER) === "1"
      ? { stage: "start", joinedStart: !!this.starting, joinedWarm: !!this.warming, warmWaitMs: 0, coldStart: false, readyMs: 0 }
      : undefined;
    this.verifying++;
    let response: Response;
    try {
      response = await this.forward(request, this.warming, timing);
    } catch (error) {
      if (isOverloaded(error)) throw error;
      // Local failures must not look like retryable stub failures. Keep
      // the same behavior with timing disabled and never return error text.
      response = new Response(null, { status: 502 });
    } finally {
      this.verifying--;
    }
    if (!timing) return response;
    const headers = new Headers(response.headers);
    headers.set(CONTAINER_TIMING_HEADER, containerTimingHeader(timing));
    return new Response(response.body, { status: response.status, headers });
  }

  private async warm(request: Request): Promise<boolean> {
    try {
      const response = await this.forward(request);
      void response.body?.cancel().catch(() => {});
      if (response.status === 204) return true;
    } catch {
      // A failed speculative warm must not fail the actual submission.
    }
    this.listening = false;
    return false;
  }

  private async forward(request: Request, warming?: Promise<boolean>, timing?: ContainerTiming): Promise<Response> {
    const container = this.ctx.container;
    if (!container) throw new Error("Proof Container binding unavailable");
    const started = Date.now();
    const replayBy = Number(request.headers.get(RETRY_BY) ?? Infinity);
    if (Number.isFinite(replayBy)) this.listening = false;
    const startupDeadline = Math.min(replayBy, started + START_TIMEOUT_MS);
    try {
      await this.ensureListening(container, startupDeadline, timing);
    } catch (error) {
      // A verification may have joined a failing warm's startup. Give it
      // its own chance within the original budget, never a second 20s.
      if (!warming || isOverloaded(error)) throw error;
      await this.ensureListening(container, startupDeadline, timing);
      warming = undefined;
    }
    const deadline = Math.min(replayBy, Date.now() + (request.url === TREE_URL ? TREE_PORT_TIMEOUT_MS : VERIFY_TIMEOUT_MS));
    if (warming) {
      if (timing) timing.stage = "warm";
      const waitStarted = Date.now();
      let warmed: boolean;
      try {
        warmed = await before(deadline, warming);
      } finally {
        if (timing) timing.warmWaitMs = Date.now() - waitStarted;
      }
      if (!warmed) await this.ensureListening(container, Math.min(deadline, Date.now() + START_TIMEOUT_MS), timing);
    }
    if (timing) timing.stage = "body";
    // Preserve the known body size when workerd streams the DO request.
    const headers = new Headers({ "Content-Type": "application/octet-stream" });
    if (timing) headers.set(SUBMIT_TIMING_HEADER, "1");
    const body = await before(deadline, request.arrayBuffer());
    if (timing) timing.stage = "port";
    try {
      const response = await before(deadline, container.getTcpPort(PORT).fetch(request.url, {
        method: request.method, headers, body, redirect: "manual",
        signal: AbortSignal.timeout(remaining(deadline)),
      }));
      if (response.headers.has(RETRY_BY)) throw new Error("Unexpected verifier response header");
      if (timing) timing.stage = "reply";
      return response;
    } catch (error) {
      if (!connectionLost(error)) throw error;
      this.listening = false;
      if (!new URL(request.url).pathname.startsWith("/verify/")) throw error;
      return new Response(null, { status: 502, headers: { [RETRY_BY]: String(deadline) } });
    }
  }

  private async ensureListening(container: RuntimeContainer, deadline: number, timing?: ContainerTiming): Promise<void> {
    if (timing) timing.stage = "start";
    remaining(deadline);
    const coldStart = !container.running;
    if (coldStart) this.listening = false;
    if (this.listening) return;
    const started = Date.now();
    const startup = this.starting ??= {
      coldStart,
      ready: before(deadline, this.ready(container, coldStart, deadline))
        .then(() => { this.listening = true; })
        .finally(() => { this.starting = undefined; }),
    };
    if (timing) timing.coldStart ||= startup.coldStart;
    try {
      await before(deadline, startup.ready);
    } finally {
      if (timing) timing.readyMs += Date.now() - started;
    }
  }

  private async ready(container: RuntimeContainer, coldStart: boolean, deadline: number): Promise<void> {
    if (coldStart) container.start({ enableInternet: false });
    await container.setInactivityTimeout(IDLE_MS);
    // A Container is marked running before its HTTP server binds the port.
    while (Date.now() < deadline) {
      try {
        const health = await container.getTcpPort(PORT).fetch("http://container/health", {
          redirect: "manual", signal: AbortSignal.timeout(Math.min(500, remaining(deadline))),
        });
        void health.body?.cancel().catch(() => {});
        if (health.status === 200) return;
      } catch (error) {
        if (isOverloaded(error)) throw error;
        // The port can refuse connections during startup.
      }
      await scheduler.wait(Math.min(100, remaining(deadline)));
    }
    throw new Error("Proof Container did not become ready");
  }
}

export function proofVerifierOf(env: Env): ContainerVerifier {
  return containerVerifier(async (request, instance, verification) => {
    if (!verification) return env.PROOF_CONTAINER.getByName(instance).fetch(request);
    const { timing } = verification;
    const send = async (req: Request, deadline: number) => {
      try {
        const response = await before(deadline, env.PROOF_CONTAINER.getByName(instance).fetch(req));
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
          timing.retryable ||= retryable(error);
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
      const response = await send(request, limit);
      if (response.status !== 502 || !response.headers.has(RETRY_BY)) return response;
      deadline = Math.min(limit, Number(response.headers.get(RETRY_BY)));
      if (timing) {
        readVerificationTiming(response.headers, timing);
        timing.retryStage = "port";
      }
    } catch (error) {
      if (!retryable(error)) throw error;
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
    return send(replay, deadline);
  });
}

export function crlTreeBuilderOf(env: Env, timeoutMs: number) {
  return containerTreeBuilder((request) => env.PROOF_CONTAINER.getByName("crl-tree").fetch(request), timeoutMs);
}
