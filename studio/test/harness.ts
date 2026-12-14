// The tool every test of the studio uses: the whole Worker in the local
// workerd, built with the test build (test/build.ts). A test sends it HTTP
// requests, reads the mails it sent from the test build's stand-in for the
// mail binding, says what the stand-in for the back end answers, reads what its object keeps, and sets its clock. Nothing
// here needs a Cloudflare account, and no mail is sent.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createTestHarness, unstable_readConfig } from "wrangler";
import type { ReviewCounts, StudioListing } from "../../worker/src/studio-listing.ts";
import { block } from "../../worker/test/copy.ts";
import { type TestWorker, startWorker } from "../../worker/test/harness.ts";
import { STUDIO_DIR, buildStudio } from "./build.ts";

/** The settings of the test environment (wrangler.jsonc), as wrangler reads them. */
export const VARS = unstable_readConfig({ config: join(STUDIO_DIR, "wrangler.jsonc"), env: "test" }, { hideWarnings: true }).vars as {
  STUDIO: { host: string; site: string; data: string; mail_from: string };
  CODES_PER_EMAIL_PER_DAY: string;
  CODES_PER_NETWORK_PER_DAY: string;
  CODES_PER_DAY: string;
  REVIEW: { team_domain: string; aud: string; notify_to: string };
};

export { publicationText } from "../test-build/publication-text.ts";

/** The studio's origin in the test environment. */
export const ORIGIN = `https://${VARS.STUDIO.host}`;

/** A mail the Worker gave the mail binding. */
export interface Mail {
  readonly to: string;
  readonly from: string;
  readonly subject: string;
  readonly text: string;
}

/** Consume a single signup or login mail from the local binding. */
export async function mailedCode(studio: TestStudio, email: string): Promise<string> {
  const mails = await studio.mails();
  assert.deepEqual(mails.map(({ to, subject }) => [to, subject]), [[email, block("studio.md", "信")[0]]]);
  const firstLine = mails[0]!.text.split("\n")[0]!;
  const code = /\b[0-9]{6}\b/.exec(firstLine)?.[0];
  assert.ok(code, "the mail has a six-digit code");
  assert.equal(firstLine, block("studio.md", "信", 1)[0]!.replace("123456", code));
  return code;
}

/** What the accounts' object keeps: every row of each table. */
export interface Stored {
  readonly accounts: Record<string, unknown>[];
  readonly codes: Record<string, unknown>[];
  readonly collaboration_consents: Record<string, unknown>[];
  readonly email_changes: Record<string, unknown>[];
  readonly sessions: Record<string, unknown>[];
  readonly sends: Record<string, unknown>[];
  readonly disabled: Record<string, unknown>[];
  readonly kept: Record<string, unknown>[];
  readonly draft_uploads: Record<string, unknown>[];
  readonly threads_confirmations: Record<string, unknown>[];
  readonly unresolved_threads: Record<string, unknown>[];
  readonly publications: Record<string, unknown>[];
  readonly works: Record<string, unknown>[];
  readonly series: Record<string, unknown>[];
  /** Each part's `bytes` as base64. */
  readonly pictures: Record<string, unknown>[];
}

/** The bindings of the per-IP limits (wrangler.jsonc, "ratelimits"). */
export type RateBinding = "RATE_STUDIO" | "RATE_STUDIO_CODES";

export interface StartOptions {
  readonly publicationTerms?: string;
  /** Other limits than wrangler.jsonc has for the per-IP classes, by binding: the copy of the configuration this Worker runs from gets these numbers. The file in the repository is not changed. */
  readonly rateLimits?: Readonly<Partial<Record<RateBinding, number>>>;
}

export interface TestStudio {
  /** Where the local workerd listens: for a browser. Throws for one of `startWithBackEnd`. */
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
  /** From now on the back end's stand-in gives this answer to whatever it is asked, or throws; with `waits`, gives none to what it is asked from now on until the test says `{release}` with one, whatever it says in between; with null, lists what it is asked to; with `real`, the back end itself is asked (`startWithBackEnd`). */
  setBackEnd(does: StudioListing | { readonly release: StudioListing } | "throws" | "waits" | "real" | null): Promise<void>;
  /** The works the stand-in was asked to list since this was last asked, each with its picture's SHA-256 in the picture's place. */
  reviewCountsAsked(): Promise<ReviewCounts[]>;
  askedOfBackEnd(): Promise<Record<string, unknown>[]>;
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
  beforeThreadsChangesRequiredConfirmation(email: string, threads: string): Promise<void>;
  beforeContactNotice(email: string, choices: boolean[]): Promise<void>;
  beforeThreadsConfirmation(): Promise<void>;
  beforeDesigners(): Promise<void>;
  asLegacyAccount(email: string, pending: boolean): Promise<void>;
  /** Makes the works what an object made before they were submitted kept, then what that object makes of them when it starts (src/accounts.ts, `submittable`). */
  beforeSubmissions(): Promise<void>;
  /** Adds works of nobody's until the accounts' object keeps `n` in all. */
  fillWorks(n: number): Promise<void>;
  incompleteMeasurements(id: string, contrasts: unknown): Promise<void>;
  /** Makes a work in review one the designer submitted under earlier terms than the studio's (src/terms.ts). */
  earlierTerms(id: string): Promise<void>;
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

/** The text of wrangler.jsonc without its one service binding: the local workerd does not start a Worker bound to one that is not there. Throws if it is not there once. */
function withoutBackEnd(config: string): string {
  const line = /^ *"services": \[.*\],\n/gm;
  if ([...config.matchAll(line)].length !== 1) throw new Error("wrangler.jsonc has no one line of services");
  return config.replace(line, "");
}

/** The test build in a directory of its own, and beside it the configuration it runs from: the text of wrangler.jsonc, but for other per-IP limits if the test asked for them, and without the back end if that does not run alongside. */
function built(options: StartOptions, alone: boolean): { readonly worker: { readonly configPath: string; readonly env: string; readonly prebuiltWorkerDir: string }; readonly remove: () => void } {
  mkdirSync(join(STUDIO_DIR, "test-output"), { recursive: true });
  const dir = mkdtempSync(join(STUDIO_DIR, "test-output", "worker-"));
  const run = mkdtempSync(join(STUDIO_DIR, "test-output", "run-"));
  const configPath = join(run, "wrangler.jsonc");
  const remove = (): void => {
    rmSync(dir, { recursive: true, force: true });
    rmSync(run, { recursive: true, force: true });
  };
  try {
    const config = withRateLimits(readFileSync(join(STUDIO_DIR, "wrangler.jsonc"), "utf8"), options.rateLimits ?? {});
    writeFileSync(configPath, alone ? withoutBackEnd(config) : config);
    buildStudio("test", dir);
  } catch (e) {
    remove();
    throw e;
  }
  return { worker: { configPath, env: "test", prebuiltWorkerDir: dir }, remove };
}

/** Builds the test build and starts it in the local workerd, by itself: in the back end's place is the stand-in. */
export async function startStudio(options: StartOptions = {}): Promise<TestStudio> {
  const { worker, remove } = built(options, true);
  const server = createTestHarness({ workers: [worker] });
  try {
    const { url } = await server.listen();
    return toolOf(url, async (input, init) => (await server.fetch(input, init as never)) as unknown as Response, () => server.getLogs().map((l) => l.message), async () => {
      await server.close();
      remove();
    });
  } catch (e) {
    remove();
    throw e;
  }
}

/** Starts the studio and the back end in one local workerd, each the Worker it is, the studio's binding to the back end connected as wrangler.jsonc says: what the studio asks, the back end answers. A browser gets to the back end only. */
export async function startWithBackEnd(options: StartOptions = {}): Promise<{ readonly studio: TestStudio; readonly backEnd: TestWorker }> {
  const { worker, remove } = built(options, false);
  try {
    const backEnd = await startWorker({ alongside: [worker], publicationTerms: options.publicationTerms });
    const studio = toolOf(null, backEnd.alongside(STUDIO_WORKER), () => backEnd.logLines(), async () => {
      await backEnd.close();
      remove();
    });
    await studio.setBackEnd("real");
    return { studio, backEnd };
  } catch (e) {
    remove();
    throw e;
  }
}

/** The name of the Worker in wrangler.jsonc. */
const STUDIO_WORKER = "iamreal-studio-test";

/** The tool for a studio that `send` sends requests to. */
function toolOf(url: URL | null, send: (input: string, init?: RequestInit) => Promise<Response>, logLines: () => string[], close: () => Promise<void>): TestStudio {
  const door = async (path: string, init: RequestInit, want: number): Promise<Response> => {
    const res = await send(`/__test/${path}`, init);
    if (res.status !== want) throw new Error(`${init.method ?? "GET"} /__test/${path}: HTTP ${res.status}`);
    return res;
  };
  return {
    get url() {
      if (url === null) throw new Error("no browser gets to this studio (startWithBackEnd)");
      return url;
    },
    fetch: (input, init) => send(input.startsWith("/") ? `${ORIGIN}${input}` : input, { redirect: "manual", ...init }),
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
    async setBackEnd(does) {
      await door("back-end", { method: "PUT", body: JSON.stringify(does) }, 204);
    },
    reviewCountsAsked: async () => (await (await door("review-counts", {}, 200)).json()) as ReviewCounts[],
    askedOfBackEnd: async () => (await (await door("back-end", {}, 200)).json()) as Record<string, unknown>[],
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
    async asLegacyAccount(email, pending) {
      await door("legacy-account", { method: "POST", body: JSON.stringify({ email, pending }) }, 204);
    },
    async beforeThreadsChangesRequiredConfirmation(email, threads) {
      await door("before-threads-changes-required-confirmation", { method: "POST", body: JSON.stringify({ email, threads }) }, 204);
    },
    async beforeContactNotice(email, choices) {
      await door("before-contact-notice", { method: "POST", body: JSON.stringify({ email, choices }) }, 204);
    },
    async beforeThreadsConfirmation() {
      await door("before-threads-confirmation", { method: "POST" }, 204);
    },
    async beforeDesigners() {
      await door("before-designers", { method: "POST" }, 204);
    },
    async beforeSubmissions() {
      await door("before-submissions", { method: "POST" }, 204);
    },
    async incompleteMeasurements(id, contrasts) {
      await door("incomplete-measurements", { method: "POST", body: JSON.stringify({ id, contrasts }) }, 204);
    },
    async earlierTerms(id) {
      await door("earlier-terms", { method: "POST", body: id }, 204);
    },
    async fillWorks(n) {
      await door("fill-works", { method: "POST", body: String(n) }, 204);
    },
    async empty() {
      await door("empty", { method: "POST" }, 204);
    },
    logLines,
    close,
  };
}
