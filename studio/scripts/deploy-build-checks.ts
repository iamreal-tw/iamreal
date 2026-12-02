// The checks of the studio's deploy build (deploy.ts, `buildDeploy`): run
// on the directory wrangler bundled, before anything is uploaded, and by
// test/config.test.ts on every pull request. A build
// that fails one is not uploaded.
//
// What they hold:
//
// - The bindings are the studio's own and no other (`checkBindings`): the
//   object of the accounts, the mail, the two per-IP limits and the
//   settings. So nothing of the back end is bound: not the proof log's
//   object, not the public data's bucket, not the connection log's.
// - The configuration (`checkConfiguration`): each environment's studio is
//   on the domain written here and belongs to the site written here; its
//   mail binding sends from the one address of the setting, on the subdomain
//   onboarded for sending; the daily limits of codes are numbers; there is
//   no build command, no route, no workers.dev address, no service binding
//   and no secret store.
// - The build holds nothing of the test build (`checkNothingOfTheTestBuild`)
//   and no address but its own and the site's, and asks no host for
//   anything (`checkAddresses`).
import assert from "node:assert/strict";
import { join } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { experimental_readRawConfig } from "wrangler";
import { type BuildContents, bindingsIn, readBuild, urlsIn } from "../../worker/scripts/deploy-build-checks.ts";
import { CODE_LIMIT_SETTINGS, codeLimitsOf, studioSettingProblem } from "../src/setting.ts";

/** The period of the per-IP limits, in seconds: src/limits.ts has the same number, which it cannot be read from here (that file is the Worker's runtime's). test/config.test.ts holds the two to each other. */
export const RETRY_AFTER_SECONDS = 60;

const STUDIO_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const WRANGLER_CONFIG = join(STUDIO_DIR, "wrangler.jsonc");

/** The studio of each environment there is: its domain, the site it belongs to, its Worker's name. An environment that is not here is not deployed. */
export const STUDIOS: Readonly<Record<string, { readonly host: string; readonly site: string; readonly worker: string }>> = {
  test: { host: "test-studio.iamreal.tw", site: "test.iamreal.tw", worker: "iamreal-studio-test" },
};

/** The one address the studio's mails are sent from, in every environment: on the subdomain onboarded for sending (README.md, "維護者在 Cloudflare 上設的"). */
export const MAIL_FROM = "no-reply@studio.iamreal.tw";

/** The bindings of a deploy build, exactly: name and kind, as wrangler prints them. */
export const BINDINGS: Readonly<Record<string, string>> = {
  ACCOUNTS: "Durable Object",
  MAIL: "Send Email",
  RATE_STUDIO: "Rate Limit",
  RATE_STUDIO_CODES: "Rate Limit",
  STUDIO: "Environment Variable",
  CODES_PER_EMAIL_PER_DAY: "Environment Variable",
  CODES_PER_NETWORK_PER_DAY: "Environment Variable",
  CODES_PER_DAY: "Environment Variable",
};

/** The studio's bindings are BINDINGS and no other: nothing of the back end, and nothing a later change slipped in. (A secret set on the Worker with `wrangler secret` is not in the configuration and is not seen here.) */
export function checkBindings(wranglerOutput: string): void {
  assert.deepEqual(bindingsIn(wranglerOutput), BINDINGS, "the deploy build's bindings");
}

/** The keys an environment's block may have, and the top level's. */
const ENV_KEYS = ["durable_objects", "name", "preview_urls", "ratelimits", "send_email", "vars", "workers_dev"];
const TOP_KEYS = ["compatibility_date", "env", "main", "migrations", "send_metrics"];

/** wrangler.jsonc as it is written, not as wrangler fills it in. */
export function configuredStudio(): Record<string, unknown> {
  return experimental_readRawConfig({ config: WRANGLER_CONFIG }).rawConfig as Record<string, unknown>;
}

/** The problems of a configuration (see the top of this file); empty if none. */
export function configurationProblems(config: Readonly<Record<string, unknown>>): string[] {
  const out: string[] = [];
  const extra = (o: Record<string, unknown>, allowed: readonly string[]): string[] => Object.keys(o).filter((k) => !allowed.includes(k));
  const top = extra(config, TOP_KEYS);
  if (top.length > 0) out.push(`keys not allowed at the top: ${top.join(", ")}`);
  const envs = (config.env ?? {}) as Record<string, Record<string, unknown>>;
  if (Object.keys(envs).sort().join() !== Object.keys(STUDIOS).sort().join()) out.push(`the environments are ${Object.keys(envs).join(", ")}, not ${Object.keys(STUDIOS).join(", ")}`);
  for (const [name, env] of Object.entries(envs)) {
    const want = STUDIOS[name];
    if (want === undefined) continue;
    const p = (s: string): number => out.push(`env.${name}: ${s}`);
    const more = extra(env, ENV_KEYS);
    if (more.length > 0) p(`keys not allowed: ${more.join(", ")}`);
    if (env.name !== want.worker) p(`the Worker's name is not ${want.worker}`);
    if (env.workers_dev !== false || env.preview_urls !== false) p("workers_dev and preview_urls are not both false");
    const vars = (env.vars ?? {}) as Record<string, unknown>;
    if (Object.keys(vars).sort().join() !== ["STUDIO", ...Object.values(CODE_LIMIT_SETTINGS)].sort().join()) p(`the vars are ${Object.keys(vars).join(", ")}`);
    const studio = vars.STUDIO as Record<string, unknown> | undefined;
    const problem = studioSettingProblem(studio);
    if (problem !== null) p(problem);
    else {
      if (studio!.host !== want.host) p(`STUDIO.host is not ${want.host}`);
      if (studio!.site !== want.site) p(`STUDIO.site is not ${want.site}`);
      if (studio!.mail_from !== MAIL_FROM) p(`STUDIO.mail_from is not ${MAIL_FROM}`);
    }
    if (codeLimitsOf(vars) === null) p("a daily limit of codes is not plain digits, 0 to 100000");
    if (JSON.stringify(env.send_email) !== JSON.stringify([{ name: "MAIL", allowed_sender_addresses: [MAIL_FROM] }])) p(`send_email is not the one binding MAIL that sends from ${MAIL_FROM} only`);
    if (JSON.stringify(env.durable_objects) !== JSON.stringify({ bindings: [{ name: "ACCOUNTS", class_name: "Accounts" }] })) p("durable_objects is not the one binding ACCOUNTS of this Worker's own class");
    const limits = env.ratelimits;
    const names = Array.isArray(limits) ? limits.map((l) => (l as { name?: unknown }).name) : [];
    if (names.join() !== "RATE_STUDIO,RATE_STUDIO_CODES") p("ratelimits is not RATE_STUDIO and RATE_STUDIO_CODES");
    // The period is what `Retry-After` and the page of too many requests say (src/limits.ts, RETRY_AFTER_SECONDS).
    const simple = Array.isArray(limits) ? limits.map((l) => (l as { simple?: { limit?: unknown; period?: unknown } }).simple) : [];
    if (!simple.every((s) => s !== undefined && s.period === RETRY_AFTER_SECONDS && Number.isInteger(s.limit) && (s.limit as number) > 0)) p(`a per-IP limit is not a whole number of requests in ${RETRY_AFTER_SECONDS} seconds`);
  }
  return out;
}

/** Throws with the problems of wrangler.jsonc, if it has any. */
export function checkConfiguration(config: Readonly<Record<string, unknown>> = configuredStudio()): void {
  assert.deepEqual(configurationProblems(config), [], "studio/wrangler.jsonc");
}

/** What only the test build holds. */
export const NOT_DEPLOYED: readonly string[] = ["127.0.0.1", "localhost", "/__test/", "setTestClock", "testClock", "test-build", "mailsTaken"];

export function checkNothingOfTheTestBuild(b: BuildContents): void {
  for (const s of NOT_DEPLOYED) assert.ok(!b.code.includes(s), `the deploy build contains ${JSON.stringify(s)}`);
}

/**
 * The addresses written in the build, exactly: the studio's own, in the
 * mails, and the site's privacy statement, on the sign-up page, both made
 * from the setting (`checkConfiguration` holds its two domains). The code
 * names no other host, and asks none for anything.
 */
export const ADDRESSES: readonly string[] = ["https://${setting.host}", "https://${setting.site}/privacy#designers"];

export function checkAddresses(b: BuildContents): void {
  assert.deepEqual(urlsIn(b.code), ADDRESSES, "the addresses the deploy build names");
  // The one `fetch(` of the build is the handler's own, `async fetch(request, env)`.
  assert.ok(!/(?<!async )\bfetch\(/.test(b.code), "the deploy build asks no host for anything: it calls no fetch(");
}

/**
 * The build never restores the accounts' storage to an earlier time:
 * Cloudflare keeps what a SQLite-backed Durable Object held for 30 days, and
 * the privacy statement says what was deleted may be there for that long
 * and no more. Code that brings it back is a change to that statement first.
 */
export function checkNoRestore(b: BuildContents): void {
  for (const s of ["onNextSessionRestoreBookmark", "getBookmarkForTime", "getCurrentBookmark"]) assert.ok(!b.code.includes(s), `the deploy build contains ${JSON.stringify(s)}`);
}

/** Every check of a deploy build in `dir`, with what wrangler printed when it made it. */
export function checkDeployBuild(dir: string, wranglerOutput: string): void {
  const b = readBuild(dir);
  checkConfiguration();
  checkBindings(wranglerOutput);
  checkNothingOfTheTestBuild(b);
  checkAddresses(b);
  checkNoRestore(b);
  assert.deepEqual(b.files, {}, "the deploy build has no module but JavaScript");
}
