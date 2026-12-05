// The tool every test of the studio uses: the whole Worker in the local
// workerd, built with the test build (test/build.ts). A test sends it HTTP
// requests, reads the mails it sent from the test build's stand-in for the
// mail binding, reads what its object keeps, and sets its clock. Nothing
// here needs a Cloudflare account, and no mail is sent.
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createTestHarness, unstable_readConfig } from "wrangler";
import { STUDIO_DIR, buildStudio } from "./build.ts";

/** The settings of the test environment (wrangler.jsonc), as wrangler reads them. */
export const VARS = unstable_readConfig({ config: join(STUDIO_DIR, "wrangler.jsonc"), env: "test" }, { hideWarnings: true }).vars as {
  STUDIO: { host: string; site: string; mail_from: string };
  CODES_PER_EMAIL_PER_DAY: string;
  CODES_PER_NETWORK_PER_DAY: string;
  CODES_PER_DAY: string;
  REVIEW: { team_domain: string; aud: string; notify_to: string };
};

/** The studio's origin in the test environment. */
export const ORIGIN = `https://${VARS.STUDIO.host}`;

/** A mail the Worker gave the mail binding. */
export interface Mail {
  readonly to: string;
  readonly from: string;
  readonly subject: string;
  readonly text: string;
}

/** What the accounts' object keeps: every row of each table. */
export interface Stored {
  readonly accounts: Record<string, unknown>[];
  readonly codes: Record<string, unknown>[];
  readonly sessions: Record<string, unknown>[];
  readonly sends: Record<string, unknown>[];
  readonly disabled: Record<string, unknown>[];
  readonly kept: Record<string, unknown>[];
  readonly works: Record<string, unknown>[];
  readonly series: Record<string, unknown>[];
  /** Each part's `bytes` as base64. */
  readonly pictures: Record<string, unknown>[];
}

/** The bindings of the per-IP limits (wrangler.jsonc, "ratelimits"). */
export type RateBinding = "RATE_STUDIO" | "RATE_STUDIO_CODES";

export interface StartOptions {
  /** Other limits than wrangler.jsonc has for the per-IP classes, by binding: the copy of the configuration this Worker runs from gets these numbers. The file in the repository is not changed. */
  readonly rateLimits?: Readonly<Partial<Record<RateBinding, number>>>;
}

export interface TestStudio {
  /** Where the local workerd listens: for a browser. */
  readonly url: URL;
  /** Sends a request: `input` is a path on the studio's own origin, or a whole address for another host. Redirects are not followed. */
  fetch(input: string, init?: RequestInit): Promise<Response>;
  setClock(time: Date): Promise<void>;
  /** Lays settings over the environment's, in place of the ones laid before; `null` takes one away. */
  setSettings(settings: Record<string, unknown>): Promise<void>;
  /** The mails sent since this was last asked. */
  mails(): Promise<Mail[]>;
  /** From now on every mail fails (true), or is taken (false). */
  failMail(fails: boolean): Promise<void>;
  /** From now on the Access team domain's certs are `certs`: the keys the review pages trust (src/review/access.ts). */
  setAccessCerts(certs: unknown): Promise<void>;
  /** The addresses the review pages asked for the team domain's certs at since this was last asked. */
  accessCertsAsked(): Promise<string[]>;
  /** Runs the hourly schedule at the clock's time. */
  scheduled(): Promise<void>;
  /** Runs the accounts' object's sweep at the clock's time, as its daily alarm does. */
  sweep(): Promise<void>;
  stored(): Promise<Stored>;
  /** Makes the accounts what an object made before designer numbers kept, then numbers them as that object does when it starts (src/accounts.ts, `numberAccounts`). */
  beforeDesigners(): Promise<void>;
  /** Makes the works what an object made before they were submitted kept, then what that object makes of them when it starts (src/accounts.ts, `submittable`). */
  beforeSubmissions(): Promise<void>;
  /** Adds works of nobody's until the accounts' object keeps `n` in all. */
  fillWorks(n: number): Promise<void>;
  /** Deletes everything the accounts' object keeps. */
  empty(): Promise<void>;
  logLines(): string[];
  close(): Promise<void>;
}

/** The text of wrangler.jsonc with the limit of each binding named in `limits` replaced. Throws if a binding is not there once. */
function withRateLimits(config: string, limits: Readonly<Partial<Record<RateBinding, number>>>): string {
  let out = config;
  for (const [name, limit] of Object.entries(limits)) {
    const line = new RegExp(`("name": "${name}", "namespace_id": "[0-9]+", "simple": \\{ "limit": )[0-9]+(, "period": (?:10|60) \\})`, "g");
    if ([...out.matchAll(line)].length !== 1) throw new Error(`wrangler.jsonc has no one line for the limit of ${name}`);
    out = out.replace(line, `$1${limit}$2`);
  }
  return out;
}

/** Builds the test build and starts it in the local workerd. */
export async function startStudio(options: StartOptions = {}): Promise<TestStudio> {
  mkdirSync(join(STUDIO_DIR, "test-output"), { recursive: true });
  const dir = mkdtempSync(join(STUDIO_DIR, "test-output", "worker-"));
  // The Worker runs from a copy of wrangler.jsonc (byte for byte, unless the test asked for other per-IP limits) in a directory of this test's own.
  const run = mkdtempSync(join(STUDIO_DIR, "test-output", "run-"));
  if (options.rateLimits === undefined) copyFileSync(join(STUDIO_DIR, "wrangler.jsonc"), join(run, "wrangler.jsonc"));
  else writeFileSync(join(run, "wrangler.jsonc"), withRateLimits(readFileSync(join(STUDIO_DIR, "wrangler.jsonc"), "utf8"), options.rateLimits));
  const server = createTestHarness({ root: run, workers: [{ configPath: "wrangler.jsonc", env: "test", prebuiltWorkerDir: dir }] });
  let url: URL;
  try {
    buildStudio("test", dir);
    ({ url } = await server.listen());
  } catch (e) {
    rmSync(dir, { recursive: true, force: true });
    rmSync(run, { recursive: true, force: true });
    throw e;
  }
  const door = async (path: string, init: RequestInit, want: number): Promise<Response> => {
    const res = (await server.fetch(`/__test/${path}`, init as never)) as unknown as Response;
    if (res.status !== want) throw new Error(`${init.method ?? "GET"} /__test/${path}: HTTP ${res.status}`);
    return res;
  };
  return {
    url,
    fetch: async (input, init) => (await server.fetch(input.startsWith("/") ? `${ORIGIN}${input}` : input, { redirect: "manual", ...init } as never)) as unknown as Response,
    async setClock(time) {
      await door("clock", { method: "PUT", body: String(time.getTime()) }, 204);
    },
    async setSettings(settings) {
      await door("settings", { method: "PUT", body: JSON.stringify(settings) }, 204);
    },
    mails: async () => (await (await door("mail", {}, 200)).json()) as Mail[],
    async failMail(fails) {
      await door("mail", { method: "PUT", body: String(fails) }, 204);
    },
    async setAccessCerts(certs) {
      await door("access-certs", { method: "PUT", body: JSON.stringify(certs) }, 204);
    },
    accessCertsAsked: async () => (await (await door("access-certs", {}, 200)).json()) as string[],
    async scheduled() {
      await door("scheduled", { method: "POST" }, 204);
    },
    async sweep() {
      await door("sweep", { method: "POST" }, 204);
    },
    stored: async () => (await (await door("stored", {}, 200)).json()) as Stored,
    async beforeDesigners() {
      await door("before-designers", { method: "POST" }, 204);
    },
    async beforeSubmissions() {
      await door("before-submissions", { method: "POST" }, 204);
    },
    async fillWorks(n) {
      await door("fill-works", { method: "POST", body: String(n) }, 204);
    },
    async empty() {
      await door("empty", { method: "POST" }, 204);
    },
    logLines: () => server.getLogs().map((l) => l.message),
    async close() {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
      rmSync(run, { recursive: true, force: true });
    },
  };
}
