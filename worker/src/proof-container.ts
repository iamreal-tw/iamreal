import { DurableObject } from "cloudflare:workers";
import { CIRCUITS } from "iamreal-protocol/circuits.ts";
import { formatDay, taiwanDay } from "iamreal-protocol/date.ts";
import type { IssuerName } from "./issuers.ts";
import { isOverloaded } from "./overloaded.ts";
import { TREE_URL, containerTreeBuilder } from "./container-tree.ts";
import { circuitsTaken } from "./record-circuits.ts";
import { SUBMIT_TIMING_HEADER, VERIFIER_COLD_HEADER, submitTimingEnabled } from "./submit-timing.ts";
import { CONTAINER_ORIGIN, UNAVAILABLE_HEADER, beforeDeadline, containerVerifier, reasonOf, remaining, type ContainerVerifier } from "./verify.ts";
import { verifierMinute } from "./verifier-stats-data.ts";
import { verifierStatsOf } from "./verifier-stats.ts";

const PORT = 8080;
const IDLE_MS = 5 * 60 * 1_000;
// A sleeping container was seen to take 67 s to start and load a key. The schedule can wait.
const TREE_START_TIMEOUT_MS = 120_000;
const RESTART_WAIT_MS = 1_000;
// How long a request waits for the instance before it hears that it is not ready.
// One that has its key answers in milliseconds.
const READY_WAIT_MS = 1_500;
// Longer than --verdict-timeout in container-verify.py.
const VERIFY_TIMEOUT_MS = 12_000;
// Longer than KEY_LOAD_TIMEOUT_SECONDS in container-verify.py. Python serves one
// request at a time, so giving up first would leave health probes waiting on the load.
// It is also how long the start may take: a container that is silent for longer is stuck.
const WARM_TIMEOUT_MS = 125_000;
// Longer than TREE_TIMEOUT_SECONDS in container-verify.py.
const TREE_PORT_TIMEOUT_MS = 105_000;
const issuerOfDigest = (digest: string): IssuerName | undefined => Object.values(CIRCUITS).find((circuit) => circuit.verificationKeySha256 === digest)?.issuer;

const unavailable = (status: 502 | 503, reason: string) => new Response(null, { status, headers: { [UNAVAILABLE_HEADER]: reason } });

type RuntimeContainer = NonNullable<DurableObjectState["container"]>;

/** Each named object manages its own private instance of the proof image. */
export class ProofContainer extends DurableObject<Env> {
  private starting?: Promise<void>;
  private listening = false;
  private warming?: { readonly digest: string; readonly done: Promise<boolean> };
  private verifying = false;
  /** Why the instance is not ready: what last went wrong, until it is ready again. */
  private notReadyReason = "loading";

  protected get container(): DurableObjectState["container"] {
    return this.ctx.container;
  }

  /**
   * `/warm` answers 204 if the instance is ready: its container runs and has
   * its key. `/verify` passes the proof on only then. Otherwise both answer
   * 503 within READY_WAIT_MS, and the instance goes on starting by itself.
   * A proof that was passed on and got no verdict is a 502.
   */
  override async fetch(request: Request): Promise<Response> {
    if (request.url === TREE_URL) {
      try {
        return await this.forward(TREE_URL, new Headers(), await request.arrayBuffer(), TREE_START_TIMEOUT_MS, TREE_PORT_TIMEOUT_MS);
      } catch (error) {
        this.listening = false;
        throw error;
      }
    }
    const [, operation, digest] = (request.method === "POST" ? /^\/(warm|verify)\/([0-9a-f]{64})$/.exec(new URL(request.url).pathname) : null) ?? [];
    const issuer = issuerOfDigest(digest ?? "");
    if (digest === undefined || issuer === undefined) return new Response(null, { status: 404 });
    // Waiting does not help: the settings are wrong.
    if (!this.container) return unavailable(502, "no_binding");
    if (this.verifying) return unavailable(503, "busy");
    if (operation === "warm") return await this.readySoon(digest, issuer) ? new Response(null, { status: 204 }) : unavailable(503, this.notReadyReason);

    // Taken before the first await, so that a second proof does not come in between.
    this.verifying = true;
    try {
      const body = await request.arrayBuffer();
      if (!await this.readySoon(digest, issuer)) return unavailable(503, this.notReadyReason);
      const headers = new Headers({ "Content-Type": "application/octet-stream" });
      if (submitTimingEnabled(this.env) && request.headers.get(SUBMIT_TIMING_HEADER) === "1") headers.set(SUBMIT_TIMING_HEADER, "1");
      const response = await this.forward(request.url, headers, body, READY_WAIT_MS, VERIFY_TIMEOUT_MS, issuer);
      if (response.status === 200) return response;
      void response.body?.cancel().catch(() => {});
      const failed = unavailable(502, `http_${response.status}`);
      if (response.headers.get(VERIFIER_COLD_HEADER) === "1") failed.headers.set(VERIFIER_COLD_HEADER, "1");
      return failed;
    } catch (error) {
      this.listening = false;
      return unavailable(502, reasonOf(error));
    } finally {
      this.verifying = false;
    }
  }

  /** The object may have been out of memory while its container ran on, so this asks the container each time. */
  private readySoon(digest: string, issuer: IssuerName): Promise<boolean> {
    if (!this.warming) {
      this.warming = { digest, done: this.warm(digest, issuer).finally(() => { this.warming = undefined; }) };
      // The load must outlive the request that began it.
      this.ctx.waitUntil(this.warming.done);
    }
    // Being ready with another circuit's key is not being ready.
    const ready = this.warming.digest === digest ? this.warming.done : this.warming.done.then(() => false);
    return Promise.race([ready, scheduler.wait(READY_WAIT_MS).then(() => false)]);
  }

  private async warm(digest: string, issuer: IssuerName): Promise<boolean> {
    try {
      const response = await this.forward(new URL(`/warm/${digest}`, CONTAINER_ORIGIN).href, new Headers(), new ArrayBuffer(0), WARM_TIMEOUT_MS, WARM_TIMEOUT_MS, issuer);
      void response.body?.cancel().catch(() => {});
      if (response.status === 204) {
        this.notReadyReason = "loading";
        return true;
      }
      this.notReadyReason = `http_${response.status}`;
    } catch (error) {
      const reason = reasonOf(error);
      // A timeout says less than what is known already.
      if (reason !== "timeout" || this.notReadyReason === "loading") this.notReadyReason = reason;
      // Nothing else ends a container that runs and does not answer: being asked keeps it from idling out.
      if (reason === "timeout" && this.container?.running) await this.container.destroy().catch(() => {});
    }
    this.listening = false;
    return false;
  }

  private async forward(url: string, headers: Headers, body: ArrayBuffer, startTimeoutMs: number, timeoutMs: number, issuer?: IssuerName): Promise<Response> {
    const container = this.container;
    if (!container) throw new Error("Proof Container binding unavailable");
    const started = Date.now();
    if (issuer !== undefined && container.running) this.observe(issuer, started);
    try {
      await this.ensureListening(container, started + startTimeoutMs, issuer);
      const deadline = Date.now() + timeoutMs;
      return await beforeDeadline(deadline, container.getTcpPort(PORT).fetch(url, {
        method: "POST", headers, body, redirect: "manual", signal: AbortSignal.timeout(remaining(deadline)),
      }));
    } finally {
      const finished = Date.now();
      if (issuer !== undefined && verifierMinute(finished) !== verifierMinute(started) && container.running) {
        this.observe(issuer, finished);
      }
    }
  }

  private async ensureListening(container: RuntimeContainer, deadline: number, issuer?: IssuerName): Promise<void> {
    if (!container.running) this.listening = false;
    if (this.listening) return;
    this.starting ??= beforeDeadline(deadline, this.ready(container, deadline, issuer))
      .then(() => { this.listening = true; })
      .finally(() => { this.starting = undefined; });
    await beforeDeadline(deadline, this.starting);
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
        // Only the first is trouble. The second is part of loading.
        const reason = reasonOf(error);
        if (reason === "no_instance") this.notReadyReason = reason;
      }
      await scheduler.wait(Math.min(container.running ? 100 : RESTART_WAIT_MS, remaining(deadline)));
    }
    throw new Error("Proof Container deadline exceeded");
  }
}

export function proofVerifierOf(env: Env): ContainerVerifier {
  // An object stays where it is first made, and the schedule may run anywhere.
  return containerVerifier((request, instance) => env.PROOF_CONTAINER.getByName(instance, { locationHint: "apac" }).fetch(request),
    () => circuitsTaken(env.PROOF_LOG_KIND, formatDay(taiwanDay(Date.now()))));
}

export function crlTreeBuilderOf(env: Env, timeoutMs: number) {
  return containerTreeBuilder((request) => env.PROOF_CONTAINER.getByName("crl-tree").fetch(request), timeoutMs);
}
