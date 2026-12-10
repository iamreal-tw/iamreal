import { DurableObject } from "cloudflare:workers";
import { TREE_URL, containerTreeBuilder } from "./container-tree.ts";
import { containerVerifier, type ProofVerifier } from "./verify.ts";

const PORT = 8080;
const IDLE_MS = 5 * 60 * 1_000;
const START_TIMEOUT_MS = 20_000;
const VERIFY_TIMEOUT_MS = 35_000;
const TREE_PORT_TIMEOUT_MS = 45_000;

/** Each named object manages its own private instance of the proof image. */
export class ProofContainer extends DurableObject<Env> {
  private starting?: Promise<void>;
  private listening = false;

  override async fetch(request: Request): Promise<Response> {
    const container = this.ctx.container;
    if (!container) throw new Error("Proof Container binding unavailable");
    if (!container.running) this.listening = false;
    if (!this.listening) {
      this.starting ??= this.ready(container).then(() => {
        this.listening = true;
      }).finally(() => {
        this.starting = undefined;
      });
      await this.starting;
    }
    // Preserve the known body size when workerd streams the DO request.
    return container.getTcpPort(PORT).fetch(request.url, {
      method: request.method,
      headers: { "Content-Type": "application/octet-stream" },
      body: await request.arrayBuffer(),
      redirect: "manual",
      signal: AbortSignal.timeout(request.url === TREE_URL ? TREE_PORT_TIMEOUT_MS : VERIFY_TIMEOUT_MS),
    });
  }

  private async ready(container: NonNullable<DurableObjectState["container"]>): Promise<void> {
    if (!container.running) container.start({ enableInternet: false });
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

export function proofVerifierOf(env: Env): ProofVerifier {
  return containerVerifier((request) => env.PROOF_CONTAINER.getByName("proof").fetch(request));
}

export function crlTreeBuilderOf(env: Env, timeoutMs: number) {
  return containerTreeBuilder((request) => env.PROOF_CONTAINER.getByName("crl-tree").fetch(request), timeoutMs);
}
