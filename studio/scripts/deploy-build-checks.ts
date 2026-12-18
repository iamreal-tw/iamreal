// The checks of the studio's deploy build (deploy.ts, `buildDeploy`): run
// on the directory wrangler bundled, before anything is uploaded, and by
// test/config.test.ts on every pull request. A build
// that fails one is not uploaded.
//
// What they hold:
//
// - The bindings are the studio's own and no other (`checkBindings`): the
//   object of the accounts, the mail, the two per-IP limits, the
//   settings (including `REVIEW`) and the one entrypoint of the back end that
//   adds a face (`BACK_END`). So nothing else of the back end is bound: not the proof log's
//   object, not the public data's bucket, not the connection log's.
// - The configuration (`checkConfiguration`): each environment's studio is
//   on the domain written here and belongs to the site written here; its
//   mail binding sends from the one address of the setting, on the subdomain
//   onboarded for sending; both studios fit the daily mail budget; the one
//   schedule is the hourly one; each review application has its own AUD; the one service binding is to the
//   entrypoint `ForStudio` of the same environment's back end; there is no build command, no
//   route, no workers.dev address and no secret store.
// - The build holds nothing of the test build (`checkNothingOfTheTestBuild`)
//   and no address but its own, the site's, the shared sidebar's and this repository's, and asks no host for
//   anything but the Access team domain for its keys (`checkAddresses`).
import assert from "node:assert/strict";
import { join } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import { experimental_readRawConfig } from "wrangler";
import { type BuildContents, SERVER_REACT_LITERALS, bindingsIn, readBuild, urlsIn, withoutComments } from "../../worker/scripts/deploy-build-checks.ts";
import { REVIEW_SCRIPT } from "../src/review/review-assets.ts";
import { CODE_LIMIT_SETTINGS, codeLimitsOf, dailyLimit, reviewSettingProblem, studioSettingProblem } from "../src/setting.ts";

/** The period of the per-IP limits, in seconds: src/limits.ts has the same number, which it cannot be read from here (that file is the Worker's runtime's). test/config.test.ts holds the two to each other. */
export const RETRY_AFTER_SECONDS = 60;

const STUDIO_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const WRANGLER_CONFIG = join(STUDIO_DIR, "wrangler.jsonc");
const BACK_END_CONFIG = join(STUDIO_DIR, "..", "worker", "wrangler.jsonc");

/** The entrypoint of the back end the studio is bound to (worker/src/for-studio.ts), and no other, nor the back end itself. */
export const ENTRYPOINT = "ForStudio";

/** The studio of each environment there is: its domain, the site it belongs to, that site's public data and back end, its Worker's name. An environment that is not here is not deployed. */
export const STUDIOS = {
  production: { host: "studio.iamreal.tw", site: "iamreal.tw", data: "data.iamreal.tw", worker: "iamreal-studio", backEnd: "iamreal", counters: ["4001", "4002"] },
  test: { host: "test-studio.iamreal.tw", site: "test.iamreal.tw", data: "test-data.iamreal.tw", worker: "iamreal-studio-test", backEnd: "iamreal-test", counters: ["2001", "2002"] },
} as const;
export type Environment = keyof typeof STUDIOS;

/** The one address the studio's mails are sent from, in every environment: on the subdomain onboarded for sending (README.md, "維護者在 Cloudflare 上設的"). */
export const MAIL_FROM = "no-reply@studio.iamreal.tw";

/** The bindings of a deploy build, exactly: name and kind, as wrangler prints them. */
export const BINDINGS: Readonly<Record<string, string>> = {
  ACCOUNTS: "Durable Object",
  BACK_END: "Worker",
  MAIL: "Send Email",
  RATE_STUDIO: "Rate Limit",
  RATE_STUDIO_CODES: "Rate Limit",
  STUDIO: "Environment Variable",
  REVIEW: "Environment Variable",
  CODES_PER_EMAIL_PER_DAY: "Environment Variable",
  CODES_PER_NETWORK_PER_DAY: "Environment Variable",
  CODES_PER_DAY: "Environment Variable",
  NOTICES_PER_DAY: "Environment Variable",
};

/** Whether the environment `env` of `config` sets `REVIEW`. */
const hasReview = (config: Readonly<Record<string, unknown>>, env: string): boolean => ((config.env as Record<string, { vars?: Record<string, unknown> }> | undefined)?.[env]?.vars ?? {}).REVIEW !== undefined;

/** Both deployable environments must have their own review application. */
export function checkBindings(wranglerOutput: string): void {
  assert.deepEqual(bindingsIn(wranglerOutput), BINDINGS, "the deploy build's bindings");
}

/** The one schedule: every hour, the mail of new submissions (src/notice.ts). */
export const CRONS: readonly string[] = ["0 * * * *"];

/** The AUD and the team domain of the back end's admin's Access application in each environment of its wrangler.jsonc (worker/src/admin/setting.ts). */
export function backEndAdmins(): Record<string, { readonly team_domain?: unknown; readonly aud?: unknown }> {
  const envs = (experimental_readRawConfig({ config: BACK_END_CONFIG }).rawConfig.env ?? {}) as Record<string, { vars?: { ADMIN?: { team_domain?: unknown; aud?: unknown } } }>;
  return Object.fromEntries(Object.entries(envs).map(([name, env]) => [name, env.vars?.ADMIN ?? {}]));
}

/** The keys an environment's block may have, and the top level's. */
const ENV_KEYS = ["durable_objects", "name", "preview_urls", "ratelimits", "send_email", "services", "triggers", "vars", "workers_dev"];
const TOP_KEYS = ["compatibility_date", "env", "main", "migrations", "send_metrics"];

/** wrangler.jsonc as it is written, not as wrangler fills it in. */
export function configuredStudio(config = WRANGLER_CONFIG): Record<string, unknown> {
  return experimental_readRawConfig({ config }).rawConfig as Record<string, unknown>;
}

/** The problems of a configuration (see the top of this file); empty if none. */
export function configurationProblems(config: Readonly<Record<string, unknown>>, admins: Readonly<Record<string, { readonly team_domain?: unknown; readonly aud?: unknown }>> = backEndAdmins()): string[] {
  const out: string[] = [];
  const extra = (o: Record<string, unknown>, allowed: readonly string[]): string[] => Object.keys(o).filter((k) => !allowed.includes(k));
  const top = extra(config, TOP_KEYS);
  if (top.length > 0) out.push(`keys not allowed at the top: ${top.join(", ")}`);
  if (JSON.stringify(config.migrations) !== JSON.stringify([{ tag: "v1", new_sqlite_classes: ["Accounts"] }])) out.push("unexpected Accounts migration");
  let dailyMail = 0;
  const audiences = new Set<unknown>();
  const backEnds = experimental_readRawConfig({ config: BACK_END_CONFIG }).rawConfig.env!;
  const envs = (config.env ?? {}) as Record<string, Record<string, unknown>>;
  if (Object.keys(envs).sort().join() !== Object.keys(STUDIOS).sort().join()) out.push(`the environments are ${Object.keys(envs).join(", ")}, not ${Object.keys(STUDIOS).join(", ")}`);
  for (const [name, env] of Object.entries(envs)) {
    const want = STUDIOS[name as Environment];
    if (want === undefined) continue;
    const p = (s: string): number => out.push(`env.${name}: ${s}`);
    const more = extra(env, ENV_KEYS);
    if (more.length > 0) p(`keys not allowed: ${more.join(", ")}`);
    if (backEnds[name]?.name !== want.backEnd) p("the back end does not match worker/wrangler.jsonc");
    if (env.name !== want.worker) p(`the Worker's name is not ${want.worker}`);
    if (env.workers_dev !== false || env.preview_urls !== false) p("workers_dev and preview_urls are not both false");
    const vars = (env.vars ?? {}) as Record<string, unknown>;
    if (Object.keys(vars).filter((k) => k !== "REVIEW").sort().join() !== ["STUDIO", "NOTICES_PER_DAY", ...Object.values(CODE_LIMIT_SETTINGS)].sort().join()) p(`the vars are ${Object.keys(vars).join(", ")}`);
    if (JSON.stringify(env.triggers) !== JSON.stringify({ crons: CRONS })) p(`triggers is not the one schedule ${CRONS.join()}`);
    // The review pages' Access application (README.md, "審核頁"), once it is made. Of the same team as the back
    // end's admin, whose maintainers log in to both, and never the same application: with one AUD for both, a JWT
    // a maintainer sent the admin would be taken here too, and the back end, which sees every such JWT, could read
    // the designers' emails with it.
    if (name === "test" && vars.REVIEW === undefined) p("missing test REVIEW");
    if (vars.REVIEW !== undefined) {
      const review = vars.REVIEW as Record<string, unknown>;
      const wrong = reviewSettingProblem(review);
      if (wrong !== null) p(wrong);
      else {
        if (audiences.has(review.aud)) p("the two studios share a REVIEW.aud");
        audiences.add(review.aud);
        if (review.notify_to !== backEnds[name]?.send_email?.[0]?.destination_address) p("REVIEW.notify_to is not the maintainer's feedback address");
        const all = Object.values(admins);
        if (all.some((a) => a.aud === review.aud)) p("REVIEW.aud is the AUD of the back end's admin: the review pages have an Access application of their own");
        if (admins[name]?.team_domain !== review.team_domain) p("REVIEW.team_domain is not the team domain of the back end's admin in this environment");
      }
    }
    const studio = vars.STUDIO as Record<string, unknown> | undefined;
    const problem = studioSettingProblem(studio);
    if (problem !== null) p(problem);
    else {
      if (studio!.host !== want.host) p(`STUDIO.host is not ${want.host}`);
      if (studio!.site !== want.site) p(`STUDIO.site is not ${want.site}`);
      if (studio!.data !== want.data) p(`STUDIO.data is not ${want.data}`);
      if (studio!.mail_from !== MAIL_FROM) p(`STUDIO.mail_from is not ${MAIL_FROM}`);
    }
    const codes = codeLimitsOf(vars);
    const notices = dailyLimit(vars.NOTICES_PER_DAY);
    if (!codes || notices === null) p("invalid daily mail limits");
    else dailyMail += codes.all + notices;
    if (JSON.stringify(env.send_email) !== JSON.stringify([{ name: "MAIL", allowed_sender_addresses: [MAIL_FROM] }])) p(`send_email is not the one binding MAIL that sends from ${MAIL_FROM} only`);
    if (JSON.stringify(env.durable_objects) !== JSON.stringify({ bindings: [{ name: "ACCOUNTS", class_name: "Accounts" }] })) p("durable_objects is not the one binding ACCOUNTS of this Worker's own class");
    if (JSON.stringify(env.services) !== JSON.stringify([{ binding: "BACK_END", service: want.backEnd, entrypoint: ENTRYPOINT }])) p(`services is not the one binding BACK_END to the entrypoint ${ENTRYPOINT} of ${want.backEnd}`);
    const limits = env.ratelimits;
    if (!Array.isArray(limits) || limits.map(l => l.namespace_id).join() !== want.counters.join()) p("unexpected rate limit namespaces");
    const names = Array.isArray(limits) ? limits.map((l) => (l as { name?: unknown }).name) : [];
    if (names.join() !== "RATE_STUDIO,RATE_STUDIO_CODES") p("ratelimits is not RATE_STUDIO and RATE_STUDIO_CODES");
    // The period is what `Retry-After` and the page of too many requests say (src/limits.ts, RETRY_AFTER_SECONDS).
    const simple = Array.isArray(limits) ? limits.map((l) => (l as { simple?: { limit?: unknown; period?: unknown } }).simple) : [];
    if (!simple.every((s) => s !== undefined && s.period === RETRY_AFTER_SECONDS && Number.isInteger(s.limit) && (s.limit as number) > 0)) p(`a per-IP limit is not a whole number of requests in ${RETRY_AFTER_SECONDS} seconds`);
  }
  // A quota day can span two Taiwan dates. The four hourly digests go to a
  // verified destination and do not count (README.md, "每天 200 封怎麼分").
  if (2 * dailyMail > 200) out.push("both studios exceed the shared daily mail quota");
  return out;
}

/** Throws with the problems of wrangler.jsonc, if it has any. */
export function checkConfiguration(config: Readonly<Record<string, unknown>> = configuredStudio()): void {
  assert.deepEqual(configurationProblems(config), [], "studio/wrangler.jsonc");
}

/** What only the test build holds. */
export const NOT_DEPLOYED: readonly string[] = ["127.0.0.1", "localhost", "/__test/", "setTestClock", "testClock", "test-build", "mailsTaken", "setTestAccessCerts", "testAccessCerts"];

export function checkNothingOfTheTestBuild(b: BuildContents): void {
  for (const s of NOT_DEPLOYED) assert.ok(!b.code.includes(s), `the deploy build contains ${JSON.stringify(s)}`);
}

/**
 * The addresses written in the build, exactly: the studio's own, in the
 * mails, the site's privacy statement, on the sign-up page, and the site,
 * page and picture of a listed work (src/setting.ts, `addressesOf`), all made
 * from the setting (`checkConfiguration` holds its three domains); and this
 * repository's on GitHub, where the guidelines link to the template and
 * submission terms (src/guidelines.ts). The guidelines sketches declare the SVG
 * namespace (src/guidelines.ts). That declaration sends no request.
 */
export const ADDRESSES: readonly string[] = [
  "http://www.w3.org/2000/svg",
  // The shared sidebar links the corresponding admin and studio domains.
  "https://${adminHost}${adminSectionPath}",
  "https://${reviewStudioHost}/admin/${reviewDestination}",
  "https://${setting.data}/${picture}",
  "https://${setting.host}",
  "https://${setting.site}/",
  "https://${setting.site}/faces/${code}",
  "https://${setting.site}/privacy",
  "https://${setting.site}/privacy#designers",
  "https://github.com/iamreal-tw/iamreal/blob/main/design/face-terms.md",
  "https://github.com/iamreal-tw/iamreal/raw/main/design/face-template/face-template.psd",
];

export function checkAddresses(b: BuildContents): void {
  // The script of the review lists (src/review/review-assets.ts) is React for the browser, kept in the build as one
  // string: it names React's DOM namespaces and its page of errors, and asks only the review pages themselves (their
  // Content-Security-Policy, src/headers.ts). Its addresses are checked on their own, as the admin's scripts are in
  // the back end's build (worker/scripts/deploy-build-checks.ts), and the rest of the build without it.
  assert.deepEqual(urlsIn(REVIEW_SCRIPT), [
    "http://www.w3.org/1998/Math/MathML",
    "http://www.w3.org/1999/xlink",
    "http://www.w3.org/2000/svg",
    "http://www.w3.org/XML/1998/namespace",
    "https://react.dev/errors/",
  ], "the addresses the review lists' script names");
  const script = transformSync(`var x = ${JSON.stringify(REVIEW_SCRIPT)}`).code.trim().slice("var x = ".length, -1);
  assert.ok(b.code.includes(script), "the deploy build embeds the exact review lists' script");
  const code = b.code.replace(script, '""');
  // The review pages' frame is React written on the server (worker/src/admin/frame.tsx), with its literals but for the
  // SVG namespace, which no part of the studio's build writes; the shared components' packages name pages in their
  // comments, which are left out (worker/scripts/deploy-build-checks.ts).
  assert.deepEqual([...urlsIn(withoutComments(code))].sort(), [...ADDRESSES, ...SERVER_REACT_LITERALS.filter((literal) => literal !== "http://www.w3.org/2000/svg")].sort(), "the addresses the deploy build names");
  // Besides the handler's own `async fetch(request, env)`, the build calls fetch( once: for the keys of the Access
  // team domain (src/target.ts, `accessCerts`), at the path written in worker/src/access-jwt.ts under a team domain
  // that is Cloudflare's (src/setting.ts, TEAM_DOMAIN). It asks no other host for anything.
  const calls = code.match(/(?<!async )\bfetch\([^)]*\)/g) ?? [];
  assert.deepEqual(calls, ['fetch(url, { headers: { Accept: "application/json" } })'], "the deploy build's one fetch( is the one for the Access team domain's keys");
  assert.equal(b.code.split("/cdn-cgi/access/certs").length - 1, 1, "and the one address it is given is the team domain's certs");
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
export function checkDeployBuild(dir: string, wranglerOutput: string, environment: Environment, config = configuredStudio()): void {
  const b = readBuild(dir);
  checkConfiguration(config);
  assert.ok(hasReview(config, environment), `missing ${environment} REVIEW`);
  checkBindings(wranglerOutput);
  assert.ok(wranglerOutput.includes(`env.BACK_END (${STUDIOS[environment].backEnd}#${ENTRYPOINT})`), "wrong back end in the bundle");
  checkNothingOfTheTestBuild(b);
  checkAddresses(b);
  checkNoRestore(b);
  assert.deepEqual(b.files, {}, "the deploy build has no module but JavaScript");
}
