import { DurableObject } from "cloudflare:workers";
import { TREE_URL, containerTreeBuilder } from "./container-tree.ts";
import { CONTAINER_TIMING_HEADER, SUBMIT_TIMING_HEADER, elapsedMs, submitTimingEnabled } from "./submit-timing.ts";
import { containerVerifier, type ContainerVerifier } from "./verify.ts";

const PORT = 8080;
const IDLE_MS = 5 * 60 * 1_000;
const START_TIMEOUT_MS = 20_000;
const VERIFY_TIMEOUT_MS = 35_000;
const TREE_PORT_TIMEOUT_MS = 45_000;

/** Each named object manages its own private instance of the proof image. */
export class ProofContainer extends DurableObject<Env> {
  private starting?: { readonly ready: Promise<void>; readonly coldStart: boolean };
  private listening = false;

  override async fetch(request: Request): Promise<Response> {
    const container = this.ctx.container;
    if (!container) throw new Error("Proof Container binding unavailable");
    const running = container.running;
    if (!running) this.listening = false;
    const timing = submitTimingEnabled(this.env)
      && request.method === "POST" && /^\/verify\/[0-9a-f]{64}$/.test(new URL(request.url).pathname)
      && request.headers.get(SUBMIT_TIMING_HEADER) === "1";
    let coldStart = false;
    let readyMs = 0;
    if (!this.listening) {
      const started = timing ? performance.now() : 0;
      const startup = this.starting ??= {
        coldStart: !running,
        ready: this.ready(container, !running).then(() => {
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
    const response = await container.getTcpPort(PORT).fetch(request.url, {
      method: request.method,
      headers,
      body: await request.arrayBuffer(),
      redirect: "manual",
      signal: AbortSignal.timeout(request.url === TREE_URL ? TREE_PORT_TIMEOUT_MS : VERIFY_TIMEOUT_MS),
    });
    if (!timing) return response;
    const replyHeaders = new Headers(response.headers);
    replyHeaders.set(CONTAINER_TIMING_HEADER, `${Number(coldStart)},${readyMs}`);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers: replyHeaders });
  }

  private async ready(container: NonNullable<DurableObjectState["container"]>, coldStart: boolean): Promise<void> {
    if (coldStart) container.start({ enableInternet: false });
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
