// The back end of the headless browser tests, and of the apps' card proof
// tests (test/app-backend.ts): the Worker (worker/) in the local workerd,
// its test build (worker/test/harness.ts: the test's issuer keys, a fake
// MOICA, a clock the test sets), and in front of it a small server in the
// place of the data domain.
//
// On this computer and in CI there is no data domain. The Worker writes the
// CRL archive and the proof log's files to a simulated R2 bucket and has no
// route that sends a file of it (ADR-0027: those downloads do not run the
// back end). The test build of the page takes the data domain's files from
// its own origin (test/e2e/target.ts, DATA_ORIGIN), so the server here
// answers /crl/… and /proof-log/… from the bucket, read-only, and hands every
// other request to the Worker as it is. A test that serves a page of its
// own (the engine's test page, run.ts) or has paths of its own (the apps'
// clock and the maintainer's stop, app-backend.ts) answers those requests
// before either (`own`).
//
// The Worker's test clock shows the time it was last set to and does not
// run. `setClockAhead` has the server set it, before every request it hands
// to the Worker, to the machine's time plus a number of milliseconds: the
// back end's clock then runs that far ahead of the machine's, as a page's
// does whose Date.now a test moved by the same amount.
//
// Nothing here is real: no request leaves this computer, and none goes to
// MOICA or to MOICA's component.
//
// The back end here writes at most 3 records of a card with one date, the
// production site's limit (`withClientsLimit`), not the test site's 20 of
// wrangler.jsonc (worker/README.md, "一天的上限"): the clients' tests are
// written for 3, the screen of a full day and the days a card's records are
// spread over. A test that sets `TEST_DAILY_LIMIT` itself has its own.
import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { type StartOptions, type TestSettings, type TestWorker, startWorker } from "../../../worker/test/harness.ts";

export type { TestWorker };

/** The paths of the data domain (docs/api/card-proof.md, "Public files"): the CRL archive and the log directory. */
const DATA_PATHS = /^\/(crl|proof-log)\//;

const DATA_TYPES: Readonly<Record<string, string>> = { jsonl: "application/jsonl", crl: "application/pkix-crl", txt: "text/plain" };

const TIMED_PATHS = new Set([
  "/api/v1/config", "/api/v1/counts", "/api/v1/challenges", "/api/v1/records", "/api/v1/card-state", "/api/v1/card-page",
  "/api/v1/card-image", "/api/v1/card-face", "/api/v1/account-display", "/api/v1/faces", "/api/v1/face-preview", "/api/v1/feedback",
  "/__app-test/crl", "/__app-test/check-threads", "/__app-test/redact-threads", "/__app-test/clock", "/__app-test/paused", "/__app-test/early-access",
]);

export interface WorkerSite {
  /** The Worker behind the server: its clock, its schedule, its fake MOICA, the files of its bucket. */
  readonly worker: TestWorker;
  /** The server's origin, `http://localhost:<port>`: what the browser opens. */
  readonly origin: string;
  /** The method and path of every request the server handed to the Worker that the Worker answered 404, in order. */
  readonly notFound: string[];
  /** Every answer of the API with a status of 400 or more, in order: its path, status, `error` code and `X-Request-Id`. */
  readonly refusals: { readonly path: string; readonly status: number; readonly error: string | undefined; readonly requestId: string | null }[];
  /**
   * From now on the Worker's clock runs `ms` milliseconds ahead of the
   * machine's: set now, and again before every request handed to the
   * Worker (a Worker that was restarted has it again with the next one).
   */
  setClockAhead(ms: number): Promise<void>;
  close(): Promise<void>;
}

export interface WorkerSiteOptions extends StartOptions {
  /**
   * Answers a request before the data domain's files and the Worker are
   * asked, and returns true; or returns false and leaves it to them.
   */
  readonly own?: (req: IncomingMessage, res: ServerResponse, path: string) => boolean | Promise<boolean>;
  readonly recordAnswer?: (body: Buffer, status: number, answer: Buffer) => void;
}

/** The settings a test makes, over the limit of a day of the back end here (at the top). */
const withClientsLimit = (settings: TestSettings = {}): TestSettings => ({ TEST_DAILY_LIMIT: "3", ...settings });

/** Starts the Worker's test build and the server in front of it. */
export async function startWorkerSite(options: WorkerSiteOptions = {}): Promise<WorkerSite> {
  const { own, recordAnswer, ...start } = options;
  const started = await startWorker({ ...start, settings: withClientsLimit(start.settings) });
  const worker: TestWorker = {
    ...started,
    setSettings: (settings) => started.setSettings(withClientsLimit(settings)),
    switchProofLog: (settings) => started.switchProofLog(withClientsLimit(settings)),
  };
  const notFound: string[] = [];
  const refusals: { path: string; status: number; error: string | undefined; requestId: string | null }[] = [];
  let ahead: number | null = null;
  const syncClock = async (): Promise<void> => {
    if (ahead !== null) await worker.setClock(new Date(Date.now() + ahead));
  };
  let requestNumber = 0;
  const server: Server = createServer(async (req, res) => {
    const path = (req.url ?? "/").split("?")[0]!;
    const began = performance.now();
    const id = options.requestTiming ? String(++requestNumber) : undefined;
    const timing = (phase: string, details: Record<string, unknown> = {}) => {
      if (id !== undefined) console.log(`app-backend timing ${JSON.stringify({ phase, id, atMs: Date.now(), ...details })}`);
    };
    if (id !== undefined) timing("front_received", { method: req.method, route: TIMED_PATHS.has(path) ? path : DATA_PATHS.test(path) ? "data" : "other" });
    res.once("close", () => {
      const ms = Math.round(performance.now() - began);
      timing("front_closed", { elapsedMs: ms, status: res.writableFinished ? res.statusCode : null });
      if (!res.writableFinished || ms >= 10_000 || (path.startsWith("/crl/") && res.statusCode >= 400)) {
        const result = res.writableFinished ? `HTTP ${res.statusCode}` : "closed without an answer";
        console.warn(`local Worker: ${req.method} ${path}: ${result} after ${ms} ms`);
      }
    });
    try {
      if (own !== undefined && (await own(req, res, path))) return;
      // In the place of the data domain: the bucket's files, read-only.
      if (DATA_PATHS.test(path)) {
        if (req.method !== "GET" && req.method !== "HEAD") return void res.writeHead(405).end();
        const key = decodeURIComponent(path.slice(1));
        const file = (await worker.files(key)).find((f) => f.key === key);
        if (file === undefined) return void res.writeHead(404).end();
        return void res.writeHead(200, { "Content-Type": DATA_TYPES[key.split(".").pop() ?? ""] ?? "application/octet-stream", "Cache-Control": "no-store" }).end(req.method === "HEAD" ? undefined : Buffer.from(file.bytes));
      }
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string" && !["host", "connection", "content-length"].includes(k)) headers[k] = v;
      await syncClock();
      if (id !== undefined) headers["x-iamreal-test-request-id"] = id;
      timing("front_dispatch");
      const answer = await worker.fetch(req.url ?? "/", { method: req.method, headers, redirect: "manual", ...(chunks.length > 0 && { body: Buffer.concat(chunks) }) });
      timing("front_worker_answer", { status: answer.status });
      if (answer.status === 404) notFound.push(`${req.method} ${path}`);
      const body = Buffer.from(await answer.arrayBuffer());
      if (recordAnswer && req.method === "POST" && path === "/api/v1/records") recordAnswer(Buffer.concat(chunks), answer.status, body);
      if (path.startsWith("/api/") && answer.status >= 400) {
        let error: string | undefined;
        try {
          error = (JSON.parse(body.toString("utf8")) as { error?: string }).error;
        } catch {
          // An answer that is not JSON has no code.
        }
        refusals.push({ path, status: answer.status, error, requestId: answer.headers.get("x-request-id") });
      }
      const out: Record<string, string> = {};
      answer.headers.forEach((value, key) => {
        // The body is sent as this server has it, not as the local workerd encoded it.
        if (!["content-encoding", "mf-content-encoding", "transfer-encoding", "content-length", "connection"].includes(key)) out[key] = value;
      });
      res.writeHead(answer.status, out).end(body);
    } catch (e) {
      if (!res.headersSent) res.writeHead(502);
      res.end(String(e));
    }
  });
  // The apps can keep an idle connection while the test drives the next screen or makes a proof.
  // Keep it open across those gaps, as the Android test's own front server does (#402).
  server.keepAliveTimeout = 300_000;
  try {
    await new Promise<void>((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  } catch (e) {
    await started.close();
    throw e;
  }
  return {
    worker,
    origin: `http://localhost:${(server.address() as AddressInfo).port}`,
    notFound,
    refusals,
    async setClockAhead(ms) {
      ahead = ms;
      await syncClock();
    },
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await started.close();
    },
  };
}
