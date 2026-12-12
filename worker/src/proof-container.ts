import { DurableObject } from "cloudflare:workers";
import { CIRCUITS } from "iamreal-protocol/circuits.ts";
import { taiwanDay } from "iamreal-protocol/date.ts";
import { TREE_URL, containerTreeBuilder } from "./container-tree.ts";
import type { IssuerName } from "./issuers.ts";
import { CONTAINER_TIMING_HEADER, SUBMIT_TIMING_HEADER, VERIFIER_COLD_HEADER, elapsedMs, submitTimingEnabled } from "./submit-timing.ts";
import { containerVerifier, type ContainerVerifier } from "./verify.ts";
import { verifierMinute } from "./verifier-stats-data.ts";
import { verifierStatsOf } from "./verifier-stats.ts";

const PORT = 8080;
const IDLE_MS = 5 * 60 * 1_000;
const START_TIMEOUT_MS = 20_000;
const VERIFY_TIMEOUT_MS = 35_000;
const TREE_PORT_TIMEOUT_MS = 45_000;
const ISSUER_BY_DIGEST = new Map<string, IssuerName>(
  Object.values(CIRCUITS).map((circuit) => [circuit.verificationKeySha256, circuit.issuer]),
);

/** Each named object manages its own private instance of the proof image. */
export class ProofContainer extends DurableObject<Env> {
  private starting?: { readonly ready: Promise<void>; readonly coldStart: boolean };
  private listening = false;
  private keyLoads = 0;

  protected get container(): DurableObjectState["container"] {
    return this.ctx.container;
  }

  override async fetch(request: Request): Promise<Response> {
    const container = this.container;
    if (!container) throw new Error("Proof Container binding unavailable");
    const running = container.running;
    if (!running) this.listening = false;
    const operation = request.method === "POST" ? /^\/(warm|verify)\/([0-9a-f]{64})$/.exec(new URL(request.url).pathname) : null;
    const verify = operation?.[1] === "verify";
    const issuer = operation === null ? undefined : ISSUER_BY_DIGEST.get(operation[2]!);
    const timing = verify && submitTimingEnabled(this.env) && request.headers.get(SUBMIT_TIMING_HEADER) === "1";
    const receivedAt = Date.now();
    if (running && issuer !== undefined) this.observe(issuer, receivedAt);
    try {
      let coldStart = false;
      let readyMs = 0;
      if (!this.listening) {
        const started = timing ? performance.now() : 0;
        const startup = this.starting ??= {
          coldStart: !running,
          ready: this.ready(container, !running, issuer).then(() => {
            this.listening = true;
          }).finally(() => {
            this.starting = undefined;
          }),
        };
        await startup.ready;
        if (timing) {
          coldStart = startup.coldStart;
          readyMs = elapsedMs(started);
        }
      }
      // Preserve the known body size when workerd streams the DO request.
      const headers = new Headers({ "Content-Type": "application/octet-stream" });
      if (timing) headers.set(SUBMIT_TIMING_HEADER, "1");
      const body = await request.arrayBuffer();
      const priorLoads = this.keyLoads;
      const response = await container.getTcpPort(PORT).fetch(request.url, {
        method: request.method,
        headers,
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(request.url === TREE_URL ? TREE_PORT_TIMEOUT_MS : VERIFY_TIMEOUT_MS),
      });
      // Python serves one request at a time. A load reported by an earlier
      // request while this one was in flight also contributed to its queue.
      const waitedForKey = verify && this.keyLoads !== priorLoads;
      if (issuer !== undefined && response.headers.get(VERIFIER_COLD_HEADER) === "1") this.keyLoads++;
      if (!timing && !waitedForKey) return response;
      const replyHeaders = new Headers(response.headers);
      if (waitedForKey) replyHeaders.set(VERIFIER_COLD_HEADER, "1");
      if (timing) replyHeaders.set(CONTAINER_TIMING_HEADER, `${Number(coldStart)},${readyMs}`);
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers: replyHeaders });
    } finally {
      const finishedAt = Date.now();
      if (issuer !== undefined && verifierMinute(finishedAt) !== verifierMinute(receivedAt) && container.running) {
        this.observe(issuer, finishedAt);
      }
    }
  }

  private observe(issuer: IssuerName, at: number, woke = false): void {
    // A probe sent to this DO would itself postpone its inactivity timeout.
    const through = verifierMinute(at + IDLE_MS);
    const day = woke ? taiwanDay(at) : undefined;
    this.ctx.waitUntil(Promise.resolve().then(() => verifierStatsOf(this.env).observe(issuer, through, day)).catch(() => {}));
  }

  private async ready(container: NonNullable<DurableObjectState["container"]>, coldStart: boolean, issuer?: IssuerName): Promise<void> {
    if (coldStart) {
      container.start({ enableInternet: false });
      if (issuer !== undefined) this.observe(issuer, Date.now(), true);
    }
    await container.setInactivityTimeout(IDLE_MS);
    const port = container.getTcpPort(PORT);
    const deadline = Date.now() + START_TIMEOUT_MS;
    // A Container is marked running before its HTTP server binds the port.
    do {
      try {
        const health = await port.fetch("http://container/health", { redirect: "manual", signal: AbortSignal.timeout(500) });
        await health.body?.cancel();
        if (health.status === 200) return;
      } catch {
        // The port can refuse connections during startup.
      }
      await scheduler.wait(100);
    } while (Date.now() < deadline);
    throw new Error("Proof Container did not become ready");
  }
}

export function proofVerifierOf(env: Env): ContainerVerifier {
  return containerVerifier((request, instance) => env.PROOF_CONTAINER.getByName(instance).fetch(request));
}

export function crlTreeBuilderOf(env: Env, timeoutMs: number) {
  return containerTreeBuilder((request) => env.PROOF_CONTAINER.getByName("crl-tree").fetch(request), timeoutMs);
}
