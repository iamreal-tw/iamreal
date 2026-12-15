// The checks of a deploy build, a directory made by `buildDeploy`
// (deploy.ts): what gets deployed holds MOICA's two issuer keys and MOICA's
// two CRL addresses, written into the code, no other address but the ones
// the pages write (`PAGE_ADDRESSES`), the link preview's image at the path
// with its hash (`checkOgImagePath`), and nothing of the test build:
// no other key, no fake MOICA, no switch for the clock; none of these is a
// setting (ADR-0028); the Worker has no additional bundle modules.
//
// And the configuration it is uploaded with gives an invocation the CPU
// time a round of the CRL mirror counts on (`checkCpuLimit`), and has
// Cloudflare send the files of site/ itself, with the headers of the
// environment's kind of proof log (`checkSiteFiles`), and a test log's
// site has a date to say it was last cleared on (`checkClearedOn`), and the
// test site's app domain opens the apps that connect to it and no other
// (`checkAppDomains`), and the admin's domain is the one site/_headers names
// (`checkAdmins`), and the mail of new feedback goes to the one address its
// setting names, from a subdomain (`checkFeedbackNotices`).
//
// And the card proof page among those files is the test site's build of
// web/, with that date (`checkProofPages`; the checks themselves are in
// proof-page.ts). This one is not part of `checkDeployBuild`: it needs the
// page built first, which the two ways of deploying do (deploy.ts,
// `buildSite`) and a test of the Worker's build does not.
//
// They run on every deploy build before it can be uploaded: in the
// workflow's build job and in `pnpm run deploy:test` (both through
// `buildDeploy`). test/bundle.test.ts runs each on a fresh deploy build, and
// on the test build to see that they can fail.
//
// What the checks of keys can and cannot see: a key written as hexadecimal
// or decimal digits, as base64 or as PEM is found; a key written some other
// way (an array of numbers, pieces put together when the Worker runs) is
// not.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import { experimental_readRawConfig, unstable_readConfig } from "wrangler";
import { parseDay } from "iamreal-protocol/date.ts";
import arrangement from "../src/admin/arrangement-assets.ts";
import accounts from "../src/admin/account-assets.ts";
import faces from "../src/admin/face-assets.ts";
import feedback from "../src/admin/feedback-assets.ts";
import { type AdminSetting, adminSettingProblem } from "../src/admin/setting.ts";
import { type AppDomain, appDomainProblem } from "../src/app-domain-setting.ts";
import { type FeedbackNotice, feedbackNoticeProblem } from "../src/feedback-notice-setting.ts";
import { ADMIN_HOSTS } from "../src/headers.ts";
import { ROUND_CPU_MS } from "../src/round-budget.ts";
import { APP_STORE, GOOGLE_PLAY } from "../src/pages/face.ts";
import { GOOGLE_PLAY_TEST } from "../src/pages/no-app.ts";
import { moduliInSpec } from "./issuers-in-spec.ts";
import { PROOF_DIR, type ProofPage, checkProofPage, readProofPage } from "./proof-page.ts";
import { type ProofLogKind, COUNT_FILE, DECK_FILE, DEMO_FILE, FAVICON_FILE, FEEDBACK_SCRIPT_FILE, FONT_FILES, MORE_FILE, OG_IMAGE_FILE, OG_IMAGE_SOURCE, RUN_WORKER_FIRST, SITE_FILES, SITE_REDIRECTS, fontSource, ogImagePath, siteHeaders } from "./site-files.ts";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export { moduliInSpec };

/** What a build directory holds, as the checks look at it. */
export interface BuildContents {
  /** The JavaScript modules, one after another. */
  readonly code: string;
  /** The other modules wrangler uploads: the name each was imported by, and its SHA-256. Not the source map or README.md, which are not uploaded. */
  readonly files: Readonly<Record<string, string>>;
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? filesUnder(p) : [p];
  });
}

export function readBuild(dir: string): BuildContents {
  const files = filesUnder(dir).filter((f) => !/\.map$|README\.md$/.test(f));
  const js = files.filter((f) => f.endsWith(".js"));
  assert.ok(js.length > 0, `${dir} has the build's JavaScript`);
  return {
    code: js.map((f) => readFileSync(f, "utf8")).join("\n"),
    // wrangler names such a module `<hash>-<the file's name>`.
    files: Object.fromEntries(
      files.filter((f) => !f.endsWith(".js")).map((f) => [basename(f).replace(/^[0-9a-f]{40}-/, ""), createHash("sha256").update(readFileSync(f)).digest("hex")]),
    ),
  };
}

/** The two addresses crl/README.md tells people to download MOICA's CRLs from. */
export function addressesInCrlReadme(): string[] {
  const readme = readFileSync(join(REPO, "crl", "README.md"), "utf8");
  const found = [...readme.matchAll(/^\s*- G[23]：`(http:\/\/[^`]+)`$/gm)].map((m) => m[1]!);
  assert.equal(found.length, 2, "crl/README.md lists two addresses");
  return found;
}

export const urlsIn = (code: string): string[] => [...new Set([...code.matchAll(/https?:\/\/[^\s"'`\\)]+/g)].map((m) => m[0]))].sort();

/** A 1024-bit modulus is 256 hex digits, 172 base64 characters or 309 decimal digits. */
const KEY_SIZED = 170;

/**
 * Every run of digits and letters in the code long enough to be an RSA
 * key, as often as it is there, with string literals that the code joins
 * by `+` put together first. A run of hex or decimal digits is one of
 * these too.
 */
function everyKeySizedRun(code: string): string[] {
  const joined = code.replace(/(["'`])\s*\+\s*\1/g, "");
  return [...joined.matchAll(new RegExp(`[A-Za-z0-9+/_=-]{${KEY_SIZED},}`, "g"))].map((m) => m[0].toLowerCase());
}

/** The different runs of `everyKeySizedRun`, sorted. */
export function keySizedRuns(code: string): string[] {
  return [...new Set(everyKeySizedRun(code))].sort();
}

/** The bindings wrangler lists for a build: name and kind, from the table it prints. */
export function bindingsIn(output: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const m of output.matchAll(/^env\.(\w+)\s.*?\s{2,}(\S.*?)\s*$/gm)) found[m[1]!] = m[2]!;
  return found;
}

/**
 * What only the test build holds, the build for a real card on this computer (local-build/, which sends the bucket's
 * files), and the measurement's build (measure-build/, whose doors write records no one verified: measure/README.md).
 */
export const NOT_DEPLOYED: readonly string[] = ["127.0.0.1", "localhost", "__IAMREAL_TEST", "/__test/", "setTestClock", "testClock", "test-build", "crl-paths", "/g2/complete.crl", "local-build", "measure-build", "/__measure/", "MEASURE_KEY", "testAccessCerts"];

/**
 * The addresses the pages and their headers write, each as the code has it
 * (`urlsIn` reads up to the next quote or space, so what follows an address
 * in the same string is part of it here). None of them is fetched: the
 * Worker requests nothing but MOICA's two CRLs and the keys of the Access
 * team domain of the setting `ADMIN` (src/admin/access.ts), whose address is
 * made from that setting and is not in the code.
 *
 *   - the repository, linked from every page (design/copy/home.md, 導覽列),
 *     iamreal-verify's README in it (how to verify, and its section 下載
 *     from the proof log page; the section's name is not ASCII and is not
 *     read here);
 *   - the maintainer's blog, which the FAQ's answer of who runs the
 *     service links to (design/copy/faq.md);
 *   - Threads: the profile a page of a card or of an account embeds and
 *     links to (design/copy/proof-page.md, section 2; account-page.md), the
 *     site /hang opens (hang.md), and the one origin the pages' policy
 *     allows a frame from (src/headers.ts);
 *   - the page of a card on this site, as 複製連結 of /hang/<short ID>
 *     copies it (hang.md, part 2), in the site's own domain;
 *   - the image of a page's link preview, in the site's own domain: the
 *     image of every page, site/og-image.png, at the path with the image's
 *     hash that src/pages/og-image-path.ts holds (`checkOgImagePath`), or
 *     the image of a card, at its path with its version
 *     (src/pages/card-image.ts) (proof-page.md, section 7, 預覽圖);
 *   - MOICA's site, which /prepare links to: its download page of the
 *     component and its home page (design/copy/prepare.md, sections 3 and
 *     4). Links only: the CRLs, the one thing fetched from MOICA, are on
 *     plain HTTP and in crl/README.md.
 *   - The privacy statement's links (design/copy/privacy/, sections 6, 13
 *     and 15): its own history on GitHub, and the privacy policies of
 *     Cloudflare, Apple and Google. Links only.
 *   - The page of the app domain for a phone without the app
 *     (design/copy/app-domain.md): the store's test (src/pages/no-app.ts)
 *     and the site's home page or the same card face, in the site's own
 *     domain. A card face page links to the same face on the app domain.
 *     Links only.
 *   - /developers and /llms.txt (design/copy/developers.md): the developer
 *     document on GitHub; and in /llms.txt, the same on every site, the
 *     production site's page for developers and the raw Markdown of the
 *     developer document and of spec/README.md. Links only.
 *   - The mail of new feedback (src/feedback-notice.ts): the admin's list,
 *     in the admin's own domain. A link only.
 *
 * The data domain, which the card proof page's policy lets it fetch from,
 * is not among them: that policy is sent by Static Assets (site/_headers),
 * and the Worker's code does not hold it.
 */
export const PAGE_ADDRESSES: readonly string[] = [
  "https://github.com/iamreal-tw/iamreal",
  "https://github.com/iamreal-tw/iamreal/blob/main/cmd/iamreal-verify/README.md",
  "https://github.com/iamreal-tw/iamreal/blob/main/cmd/iamreal-verify/README.md#",
  "https://opasschang.com",
  "https://www.threads.com/",
  "https://www.threads.com/@${account}",
  "https://www.threads.com/@${account}/embed/",
  "https://www.threads.com;",
  "https://${site.host}/p/${short}",
  "https://${site.host}${image.path}",
  "https://moica.nat.gov.tw/",
  "https://moica.nat.gov.tw/rac_plugin.html",
  // The government certificate policy, which /how links to for the date it advises against RSA keys from (design/copy/how.md, section 6). A link only.
  "https://grca.nat.gov.tw/download/gpki_CP_v2.0.3.pdf",
  "https://github.com/iamreal-tw/iamreal/commits/main/design/copy/privacy",
  // The terms' link to their past versions (src/pages/terms.tsx, 條款何時更新、哪一版適用). A link only.
  "https://github.com/iamreal-tw/iamreal/commits/main/design/copy/terms.md",
  // The privacy statement's link to the list of what a count can carry (src/pages/privacy/07-cookies-and-counts.ts). A link only.
  "https://github.com/iamreal-tw/iamreal/blob/main/spec/counts.md",
  // The privacy statement's links to what the connection log keeps and to what a feedback carries (src/pages/privacy/05-connection-log.ts, 12-feedback.ts). Links only.
  "https://github.com/iamreal-tw/iamreal/blob/main/docs/adr/0022-connection-log-keeps-ip-for-31-days.md",
  "https://github.com/iamreal-tw/iamreal/blob/main/docs/api/feedback.md",
  // The privacy statement's link to what each request of a card proof carries (src/pages/privacy/03-on-your-device.ts). A link only.
  "https://github.com/iamreal-tw/iamreal/blob/main/docs/api/card-proof.md",
  "https://www.cloudflare.com/privacypolicy/",
  "https://www.apple.com/legal/privacy/",
  "https://policies.google.com/privacy",
  GOOGLE_PLAY_TEST,
  // The store links on the page of a card face. The Worker fetches neither.
  GOOGLE_PLAY,
  APP_STORE,
  "https://${appHost}${facePath}",
  "https://${site.host}${facePath}",
  "https://${site.host}/",
  // The admin's overview, which the mail of new feedback links to (src/feedback-notice.ts). A link only.
  "https://${noticeAdminHost}/admin/",
  // The designers' studio's review pages, which the admin's sidebar and overview link to (src/admin/frame.tsx; ADR-0043). A link only.
  "https://${reviewStudioHost}/admin/${reviewDestination}",
  "https://${adminHost}${adminSectionPath}",
  // The sign-up page of the designers' studio, which the FAQ links to, the test studio's on a test log's site (src/pages/faq.tsx). Links only.
  "https://studio.iamreal.tw/signup",
  "https://test-studio.iamreal.tw/signup",
  // Production admin /admin/card-proofs: public log link only. The Worker sends no request.
  "https://data.iamreal.tw/card-proof-pauses.jsonl",
  // Test admin /admin/card-proofs: public log link only. The Worker sends no request.
  "https://test-data.iamreal.tw/card-proof-pauses.jsonl",
  // Production and test admin /admin/display-stops: public log links only. The Worker sends no request.
  "https://data.iamreal.tw/display-stops.jsonl",
  "https://test-data.iamreal.tw/display-stops.jsonl",
  // Production and test admin /admin/redactions: public log links only. The Worker sends no request.
  "https://data.iamreal.tw/proof-log/redactions.jsonl",
  "https://test-data.iamreal.tw/proof-log/redactions.jsonl",
  // The admin's links to the issues a feedback became (src/admin/pages.ts).
  "https://github.com/iamreal-tw/iamreal/issues/${n}",
  // For developers (src/pages/developers.tsx).
  "https://github.com/iamreal-tw/iamreal/blob/main/docs/developers.md",
  "https://github.com/iamreal-tw/iamreal/blob/main/spec/record.md",
  "https://github.com/iamreal-tw/iamreal/blob/main/spec/proof-verification.md",
  "https://iamreal.tw/developers",
  "https://raw.githubusercontent.com/iamreal-tw/iamreal/main/docs/developers.md",
  "https://raw.githubusercontent.com/iamreal-tw/iamreal/main/spec/README.md",
  "https://raw.githubusercontent.com/iamreal-tw/iamreal/main/spec/record.md",
  "https://raw.githubusercontent.com/iamreal-tw/iamreal/main/spec/proof-verification.md",
];

/**
 * What React writes as literals in the visitors' pages' server rendering
 * (src/pages/react.ts): the namespaces of SVG and MathML, and the addresses
 * its error messages point at. The Worker sends nothing to them.
 */
export const SERVER_REACT_LITERALS: readonly string[] = [
  "http://www.w3.org/1998/Math/MathML",
  "http://www.w3.org/2000/svg",
  "https://react.dev/errors/",
  "https://react.dev/link/dangerously-set-inner-html",
  "https://react.dev/link/invalid-hook-call",
  "https://react.dev/warnings/version-mismatch",
];

/**
 * `code` without its comments, as esbuild writes it again with no spaces between tokens: a package's
 * comments (tailwind-merge's, in the shared components) name the pages that
 * explain it, which the Worker never asks for. A string, a template and a
 * regular expression stay as they are, so an address the code writes is
 * still seen.
 */
export function withoutComments(code: string): string {
  return transformSync(code, { loader: "js", format: "esm", legalComments: "none", minifyWhitespace: true }).code;
}

export function checkAddresses(b: BuildContents): void {
  // React's DOM namespaces and error messages are literals, not Worker
  // destinations. Match the entire rebuilt
  // string in wrangler's esbuild spelling before separating the two checks.
  let code = b.code;
  for (const [name, assets] of Object.entries({ account: accounts, face: faces, arrangement, feedback })) {
    assert.deepEqual(urlsIn(assets.script), [
      "http://www.w3.org/1998/Math/MathML",
      "http://www.w3.org/1999/xlink",
      "http://www.w3.org/2000/svg",
      "http://www.w3.org/XML/1998/namespace",
      "https://react.dev/errors/",
    ]);
    // The utilities are in /admin/admin.css (src/admin/utilities.ts), without Tailwind's address.
    assert.deepEqual(urlsIn(assets.css), []);
    for (const content of [assets.script, assets.css]) {
      const literal = transformSync(`var x = ${JSON.stringify(content)}`).code.trim().slice("var x = ".length, -1);
      assert.ok(code.includes(literal), `the deploy build embeds the exact ${name} asset`);
      code = code.replace(literal, '""');
    }
  }
  assert.deepEqual(
    urlsIn(withoutComments(code)),
    [...addressesInCrlReadme(), ...PAGE_ADDRESSES, ...SERVER_REACT_LITERALS, "http://container", "http://container/crl-tree", "http://container/health"].sort(),
    "the deploy build may contact the internal Container, MOICA, and the page destinations; and has React's literals",
  );
}

/**
 * The image's path the pages give (`PAGE_ADDRESSES`) carries the hash of
 * design/screens/og-image.png (`ogImagePath`, #631): every path of the image
 * in the code is that one, so a deploy after a new image that
 * scripts/site-files.ts has not written into the code does not pass, and
 * platforms would not be left showing the old one. Like `urlsIn`, it sees
 * the paths the code writes out; one put together when the Worker runs is not
 * seen.
 */
export function checkOgImagePath(b: BuildContents): void {
  // Read up to a quote or a space, as `urlsIn` reads an address.
  const paths = [...b.code.matchAll(/\/og-image\.png[^\s"'`\\)]*/g)].map((m) => m[0]);
  assert.ok(paths.length > 0, `the deploy build gives the path of ${OG_IMAGE_FILE}`);
  assert.deepEqual([...new Set(paths)], [ogImagePath()], `every path of ${OG_IMAGE_FILE} in the deploy build has the hash of design/screens/og-image.png: run scripts/site-files.ts after changing the image`);
}

export function checkKeys(b: BuildContents): void {
  const runs = keySizedRuns(b.code);
  assert.deepEqual(runs, moduliInSpec().sort(), "the issuer keys in the deploy build are exactly the two of spec/vectors/issuers.json");
  for (const s of ["PRIVATE KEY", "PUBLIC KEY", "BEGIN CERTIFICATE", "pkcs8", "spki"]) assert.ok(!b.code.includes(s), `the deploy build contains ${JSON.stringify(s)}`);
}

export function checkNothingOfTheTestBuild(b: BuildContents): void {
  for (const s of NOT_DEPLOYED) assert.ok(!b.code.includes(s), `the deploy build contains ${JSON.stringify(s)}`);
}

/**
 * The deployed Worker holds only the bindings and variables of its target site.
 *
 * Both environments' settings are the proof log's object, the data
 * bucket, the object's name, which proof log it is, whether card proofs are
 * taken (`CARD_PROOFS_PAUSED`, which the maintainer changes on the dashboard,
 * and the object of the admin's switch: README.md, "停止和恢復收過卡"), the
 * name of a rebuild from the proof log the maintainer asks for
 * (`REBUILD_PROOF_LOG`, changed the same way: README.md, "從證明紀錄重建"), the
 * object that takes the counts and how many a minute holds (README.md, "使用統計"),
 * the object for private daily verifier totals (docs/count-totals.md),
 * the per-IP limits and the object that keeps the site-wide limit with its
 * number (README.md, "限流"), the admin's domain with the Access team domain
 * and AUD its JWT is checked against (README.md, "管理後台"), and the mail of
 * new feedback, its binding and its two addresses (README.md, "回饋";
 * `checkFeedbackNotices`). A test log's also has the date it was last cleared
 * on, the most records of one card it writes with one date
 * (`TEST_DAILY_LIMIT`, which the maintainer changes on the dashboard:
 * README.md, "一天的上限"), the live submit timing switch, and the app domain
 * with the apps it opens (README.md, "app 網域"). So the issuer keys, MOICA's
 * addresses and the clock cannot be read from a setting, and the Worker has
 * no binding to read the files of Static Assets by (`checkSiteFiles`). (A
 * secret set on the Worker with `wrangler secret` is not in the configuration
 * and is not seen here.)
 */
export function checkBindings(wranglerOutput: string, kind: ProofLogKind = "test"): void {
  const common = {
    PROOF_LOG: "Durable Object",
    PROOF_CONTAINER: "Durable Object",
    VERIFIER_STATS: "Durable Object",
    DATA: "R2 Bucket",
    CONNECTION_LOG: "R2 Bucket",
    RATE_CHALLENGES: "Rate Limit",
    RATE_CARD_STATE: "Rate Limit",
    RATE_RECORDS: "Rate Limit",
    RATE_CARD_FACE: "Rate Limit",
    RATE_PUBLIC_READS: "Rate Limit",
    RATE_PAGES: "Rate Limit",
    RATE_COUNTS: "Rate Limit",
    RATE_FEEDBACK: "Rate Limit",
    RATE_FACE_PREVIEWS: "Rate Limit",
    RATE_CARD_PAGES: "Rate Limit",
    COUNTS: "Durable Object",
    COUNT_EVENTS_PER_MINUTE: "Environment Variable",
    STARTS: "Durable Object",
    CARD_PROOFS_SWITCH: "Durable Object",
    DISPLAY_STOPS: "Durable Object",
    FACES: "Durable Object",
    CARD_PROOF_STARTS_PER_MINUTE: "Environment Variable",
    FEEDBACK_PER_DAY: "Environment Variable",
    FEEDBACK_MAIL: "Send Email",
    FEEDBACK_NOTICE: "Environment Variable",
    PROOF_LOG_OBJECT_NAME: "Environment Variable",
    PROOF_LOG_KIND: "Environment Variable",
    CARD_PROOFS_PAUSED: "Environment Variable",
    REBUILD_PROOF_LOG: "Environment Variable",
    ADMIN: "Environment Variable",
  };
  const testOnly = {
    TEST_PROOF_LOG_CLEARED_ON: "Environment Variable",
    SUBMIT_TIMING: "Environment Variable",
    TEST_DAILY_LIMIT: "Environment Variable",
    APP_DOMAIN: "Environment Variable",
  };
  assert.deepEqual(bindingsIn(wranglerOutput), kind === "test" ? { ...common, ...testOnly } : common, "the deploy build's bindings");
}

/** The verifier and tree builder run in the Container. */
export function checkBundleModules(b: BuildContents): void {
  assert.deepEqual(b.files, {}, "the deploy build bundles no additional modules");
}

const WRANGLER_CONFIG = join(REPO, "worker", "wrangler.jsonc");

/**
 * `limits.cpu_ms` of every environment of wrangler.jsonc, each read the
 * way wrangler reads it for `--env <name>`: the value an upload of that
 * environment sends (deploy.ts, `uploadArgs`). `undefined` where neither
 * the environment nor the top level sets one.
 *
 * This reads the configuration file with wrangler's own code, in this
 * process, not in a child: it starts no command and sends no request.
 */
export function configuredCpuMs(): Record<string, number | undefined> {
  const { rawConfig } = experimental_readRawConfig({ config: WRANGLER_CONFIG });
  const out: Record<string, number | undefined> = {};
  for (const env of Object.keys(rawConfig.env ?? {})) {
    // The file's one warning, that the top level has no name, is wrangler's to print when it bundles.
    out[env] = unstable_readConfig({ config: WRANGLER_CONFIG, env }, { hideWarnings: true }).limits?.cpu_ms;
  }
  return out;
}

/**
 * The CPU time the configuration gives one invocation is, in every
 * environment, the one a round of the CRL mirror counts on
 * (src/round-budget.ts). With less, a round is stopped in the middle of a
 * tree: with none set, after about 30 seconds, before the first tree is
 * built.
 */
export function checkCpuLimit(cpuMs: Readonly<Record<string, number | undefined>>): void {
  assert.ok(Object.keys(cpuMs).length > 0, "wrangler.jsonc has an environment");
  for (const [env, ms] of Object.entries(cpuMs)) assert.equal(ms, ROUND_CPU_MS, `limits.cpu_ms of the ${env} environment is the CPU time a round of the CRL mirror counts on`);
}

/**
 * `PROOF_LOG_KIND` and `TEST_PROOF_LOG_CLEARED_ON` of every environment of
 * wrangler.jsonc, each read the way wrangler reads it for `--env <name>`
 * (as `configuredCpuMs` reads).
 */
export function configuredClearedOn(): Record<string, { kind: unknown; clearedOn: unknown }> {
  const { rawConfig } = experimental_readRawConfig({ config: WRANGLER_CONFIG });
  const out: Record<string, { kind: unknown; clearedOn: unknown }> = {};
  for (const env of Object.keys(rawConfig.env ?? {})) {
    const { vars } = unstable_readConfig({ config: WRANGLER_CONFIG, env }, { hideWarnings: true });
    out[env] = { kind: vars.PROOF_LOG_KIND, clearedOn: vars.TEST_PROOF_LOG_CLEARED_ON };
  }
  return out;
}

/**
 * In every environment that serves a test log, `TEST_PROOF_LOG_CLEARED_ON`
 * is a date of the calendar, `YYYY-MM-DD`, read as the Worker reads it
 * (src/settings.ts): with any other value the deployed test site answers
 * nothing but 500, its API included, and that would only be seen after the
 * deploy.
 */
export function checkClearedOn(configured: Readonly<Record<string, { kind: unknown; clearedOn: unknown }>>): void {
  assert.ok(Object.keys(configured).length > 0, "wrangler.jsonc has an environment");
  for (const [env, { kind, clearedOn }] of Object.entries(configured)) {
    if (kind !== "test") continue;
    assert.ok(typeof clearedOn === "string" && parseDay(clearedOn) !== null, `TEST_PROOF_LOG_CLEARED_ON of the ${env} environment is a date, YYYY-MM-DD`);
  }
}

/** The app domain of one environment of wrangler.jsonc: `PROOF_LOG_KIND` and `APP_DOMAIN`, undefined where it has none. */
export interface ConfiguredAppDomain {
  readonly kind: unknown;
  readonly appDomain: unknown;
}

/** `PROOF_LOG_KIND` and `APP_DOMAIN` of every environment of wrangler.jsonc, each read the way wrangler reads it for `--env <name>` (as `configuredCpuMs` reads). */
export function configuredAppDomains(): Record<string, ConfiguredAppDomain> {
  const { rawConfig } = experimental_readRawConfig({ config: WRANGLER_CONFIG });
  const out: Record<string, ConfiguredAppDomain> = {};
  for (const env of Object.keys(rawConfig.env ?? {})) {
    const { vars } = unstable_readConfig({ config: WRANGLER_CONFIG, env }, { hideWarnings: true });
    out[env] = { kind: vars.PROOF_LOG_KIND, appDomain: vars.APP_DOMAIN };
  }
  return out;
}

/**
 * The app domain of each kind of proof log's site, and the apps it opens
 * (ADR-0036, "app 網域跟著連的網站"): the apps that connect to that site, and
 * never the development build. Before launch the production app connects
 * to the test site, so the test site's opens both; the production log's
 * site has none until launch day, when the production app moves to it
 * (README.md, "app 網域", 上線那天).
 */
export const APP_DOMAINS: Readonly<Record<"production" | "test", { readonly host: string; readonly apps: readonly string[] } | null>> = {
  production: null,
  test: { host: "test-app.iamreal.tw", apps: ["tw.iamreal.app", "tw.iamreal.app.test"] },
};

/**
 * The apps not on Google Play yet, which have no signing key to list: the
 * test app until it is made in Play Console (#479). An app here must have no
 * fingerprint, and every other app at least one; taking it off this list is
 * the same change as writing its fingerprint into wrangler.jsonc.
 */
export const APPS_NOT_ON_GOOGLE_PLAY_YET: readonly string[] = ["tw.iamreal.app.test"];

/**
 * In every environment the app domain is the one of its kind of proof log
 * (`APP_DOMAINS`), or none where that kind has none; its setting has the form
 * the Worker reads (src/app-domain-setting.ts, `appDomainProblem`): a team ID,
 * fingerprints written as Play Console writes them, each once; and it opens
 * exactly the apps of that site, each once, each with a signing key unless it
 * is not on Google Play yet (`APPS_NOT_ON_GOOGLE_PLAY_YET`). With another
 * setting the deployed app domain answers 500, or opens an app it should
 * not, or none, and that would only be seen after the deploy, on a phone.
 */
export function checkAppDomains(configured: Readonly<Record<string, ConfiguredAppDomain>>): void {
  assert.ok(Object.keys(configured).length > 0, "wrangler.jsonc has an environment");
  for (const [env, { kind, appDomain }] of Object.entries(configured)) {
    assert.ok(kind === "test" || kind === "production", `PROOF_LOG_KIND of the ${env} environment is test or production`);
    const want = APP_DOMAINS[kind];
    if (want === null) {
      assert.equal(appDomain, undefined, `the ${env} environment, of a ${kind} log, has no app domain yet`);
      continue;
    }
    assert.equal(appDomainProblem(appDomain), null, `APP_DOMAIN of the ${env} environment has the form src/app-domain.ts reads`);
    const d = appDomain as AppDomain;
    assert.equal(d.host, want.host, `the app domain of the ${env} environment is ${want.host}`);
    assert.deepEqual(d.apps.map((app) => app.id).sort(), [...want.apps].sort(), `the app domain of the ${env} environment opens ${want.apps.join(" and ")}, no other`);
    for (const app of d.apps) {
      if (APPS_NOT_ON_GOOGLE_PLAY_YET.includes(app.id)) assert.equal(app.android_sha256.length, 0, `${app.id} is not on Google Play yet: no signing key of it in the ${env} environment's app domain (take it off APPS_NOT_ON_GOOGLE_PLAY_YET with its key)`);
      else assert.ok(app.android_sha256.length > 0, `${app.id} has a signing key in the ${env} environment's app domain`);
    }
  }
}

/** `PROOF_LOG_KIND` and `ADMIN` of every environment of wrangler.jsonc, each read the way wrangler reads it for `--env <name>`. */
export function configuredAdmins(): Record<string, { readonly kind: unknown; readonly admin: unknown }> {
  const { rawConfig } = experimental_readRawConfig({ config: WRANGLER_CONFIG });
  const out: Record<string, { kind: unknown; admin: unknown }> = {};
  for (const env of Object.keys(rawConfig.env ?? {})) {
    const { vars } = unstable_readConfig({ config: WRANGLER_CONFIG, env }, { hideWarnings: true });
    out[env] = { kind: vars.PROOF_LOG_KIND, admin: vars.ADMIN };
  }
  return out;
}

/**
 * The admin's setting of every environment (README.md, "管理後台"): in the
 * form src/admin/setting.ts reads, and its domain that kind's (`ADMIN_HOSTS`,
 * src/headers.ts), the one on which site/_headers keeps the files of Static
 * Assets from running a script (`ADMIN_SITE_FILE_HEADERS`). Every
 * environment has one.
 */
export function checkAdmins(configured: Readonly<Record<string, { readonly kind: unknown; readonly admin: unknown }>>): void {
  assert.ok(Object.keys(configured).length > 0, "wrangler.jsonc has an environment");
  for (const [env, { kind, admin }] of Object.entries(configured)) {
    assert.ok(kind === "test" || kind === "production", `PROOF_LOG_KIND of the ${env} environment is test or production`);
    assert.equal(adminSettingProblem(admin), null, `ADMIN of the ${env} environment has the form src/admin/setting.ts reads`);
    assert.equal((admin as AdminSetting).host, ADMIN_HOSTS[kind], `the admin's domain of the ${env} environment is ${ADMIN_HOSTS[kind]}, the one site/_headers names`);
  }
}

/** `PROOF_LOG_KIND`, `ADMIN`, `FEEDBACK_NOTICE` and the `send_email` bindings of every environment of wrangler.jsonc, each read the way wrangler reads it for `--env <name>`. */
export function configuredFeedbackNotices(): Record<string, ConfiguredFeedbackNotice> {
  const { rawConfig } = experimental_readRawConfig({ config: WRANGLER_CONFIG });
  const out: Record<string, ConfiguredFeedbackNotice> = {};
  for (const env of Object.keys(rawConfig.env ?? {})) {
    const config = unstable_readConfig({ config: WRANGLER_CONFIG, env }, { hideWarnings: true });
    out[env] = { kind: config.vars.PROOF_LOG_KIND, admin: config.vars.ADMIN, notice: config.vars.FEEDBACK_NOTICE, sendEmail: config.send_email };
  }
  return out;
}

/** How one environment of wrangler.jsonc sends the mail of new feedback. */
export interface ConfiguredFeedbackNotice {
  readonly kind: unknown;
  readonly admin: unknown;
  /** The setting `FEEDBACK_NOTICE`. */
  readonly notice: unknown;
  /** Its `send_email` bindings, as wrangler reads them. */
  readonly sendEmail: unknown;
}

/** The address the mail of new feedback is sent from: on a subdomain of iamreal.tw, never iamreal.tw itself, whose null MX and DMARC stay as they are (ADR-0041). */
const NOTICE_SENDER = /^[a-z0-9._+-]+@([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+iamreal\.tw$/;

/**
 * The mail of new feedback of every environment (README.md, "回饋"): the
 * setting is in the form src/feedback-notice.ts reads, the environment has
 * an admin for the mail to link to, and its one `send_email` binding,
 * FEEDBACK_MAIL, holds the setting's two addresses and nothing more: it
 * sends to `to` alone and from `from` alone, whatever the Worker asks of it.
 * `from` is on a subdomain of iamreal.tw.
 */
export function checkFeedbackNotices(configured: Readonly<Record<string, ConfiguredFeedbackNotice>>): void {
  assert.ok(Object.keys(configured).length > 0, "wrangler.jsonc has an environment");
  for (const [env, { kind, admin, notice, sendEmail }] of Object.entries(configured)) {
    assert.ok(kind === "test" || kind === "production", `PROOF_LOG_KIND of the ${env} environment is test or production`);
    const bindings = sendEmail === undefined ? [] : sendEmail;
    assert.ok(Array.isArray(bindings), `send_email of the ${env} environment is a list`);
    assert.equal(feedbackNoticeProblem(notice), null, `FEEDBACK_NOTICE of the ${env} environment has the form src/feedback-notice.ts reads`);
    const { from, to } = notice as FeedbackNotice;
    assert.match(from, NOTICE_SENDER, `the mail of new feedback of the ${env} environment is sent from a subdomain of iamreal.tw`);
    assert.equal(adminSettingProblem(admin), null, `the ${env} environment, which sends the mail of new feedback, has the admin it links to`);
    assert.deepEqual(bindings, [{ name: "FEEDBACK_MAIL", destination_address: to, allowed_sender_addresses: [from] }], `the ${env} environment's one send_email binding is FEEDBACK_MAIL, to ${to} alone, from ${from} alone`);
  }
}

/** How one environment of wrangler.jsonc has Static Assets send the files of its directory. */
export interface ConfiguredSite {
  /** `PROOF_LOG_KIND`: which proof log the environment serves. */
  readonly kind: unknown;
  /** `assets.run_worker_first`, `assets.binding`, `assets.html_handling`, `assets.not_found_handling`. */
  readonly runWorkerFirst: unknown;
  readonly binding: unknown;
  readonly htmlHandling: unknown;
  readonly notFoundHandling: unknown;
  /** The text of `_headers` and of `_redirects` in `assets.directory`; null if the file is not there. */
  readonly headers: string | null;
  readonly redirects: string | null;
  /** Every file under `assets.directory` outside proof/, by its path under it, sorted: what wrangler finds there to upload besides the card proof page, which `configuredProofPages` reads. */
  readonly files: readonly string[];
  /** The SHA-256 of `pages.css` there; null if the file is not there. */
  readonly styleSheetSha256: string | null;
  /** The SHA-256 of `pages.css` there as the commit checked out holds it (`sha256InHead`); null if there is none to read. */
  readonly committedStyleSheetSha256: string | null;
  /** The SHA-256 of `copy.js` there; null if the file is not there. */
  readonly scriptSha256: string | null;
  /** The SHA-256 of `copy.js` there as the commit checked out holds it; null if there is none to read. */
  readonly committedScriptSha256: string | null;
  /** The SHA-256 of `count.js` there (`COUNT_FILE`); null if the file is not there. */
  readonly countSha256: string | null;
  /** The SHA-256 of `count.js` there as the commit checked out holds it; null if there is none to read. */
  readonly committedCountSha256: string | null;
  /** The SHA-256 of `more.js` there (`MORE_FILE`); null if the file is not there. */
  readonly moreSha256: string | null;
  /** The SHA-256 of `more.js` there as the commit checked out holds it; null if there is none to read. */
  readonly committedMoreSha256: string | null;
  /** The SHA-256 of `deck.js` there (`DECK_FILE`); null if the file is not there. */
  readonly deckSha256: string | null;
  /** The SHA-256 of `deck.js` there as the commit checked out holds it; null if there is none to read. */
  readonly committedDeckSha256: string | null;
  /** The SHA-256 of `demo.js` there (`DEMO_FILE`); null if the file is not there. */
  readonly demoSha256: string | null;
  /** The SHA-256 of `demo.js` there as the commit checked out holds it; null if there is none to read. */
  readonly committedDemoSha256: string | null;
  /** The SHA-256 of the icon there (`FAVICON_FILE`); null if the file is not there. */
  readonly faviconSha256: string | null;
  /** The SHA-256 of the icon there as the commit checked out holds it; null if there is none to read. */
  readonly committedFaviconSha256: string | null;
  /** The SHA-256 of the feedback form's script there (`FEEDBACK_SCRIPT_FILE`); null if the file is not there. */
  readonly feedbackSha256: string | null;
  /** The SHA-256 of the feedback form's script there as the commit checked out holds it; null if there is none to read. */
  readonly committedFeedbackSha256: string | null;
  /** The SHA-256 of each file of the typeface there (`FONT_FILES`), by its path; null if the file is not there. */
  readonly fontSha256s: Readonly<Record<string, string | null>>;
  /** The SHA-256 of the link preview's image there (`OG_IMAGE_FILE`); null if the file is not there. */
  readonly ogImageSha256: string | null;
}

/**
 * The SHA-256 of a file as the commit checked out (HEAD) holds it, at the
 * same path: what git has for it, not what the working tree has. Null if
 * there is none to read: the file is not in HEAD, or its directory is not
 * in a git checkout, or there is no git to ask. A file git keeps as other
 * bytes than the working tree's (a symbolic link, a filter of
 * .gitattributes; there is none) is not the same either: the check fails.
 */
export function sha256InHead(path: string): string | null {
  // git finds the repository from the file's directory, not from a GIT_DIR or GIT_WORK_TREE this process was started with (in a hook, say).
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));
  try {
    // `HEAD:./<name>` is the path from the directory git runs in, wherever that is in the repository.
    const held = execFileSync("git", ["show", `HEAD:./${basename(path)}`], { cwd: dirname(path), env, stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 });
    return createHash("sha256").update(held).digest("hex");
  } catch {
    return null;
  }
}

/**
 * Static Assets of the selected environment, or all if omitted. Read the way
 * wrangler reads it for `--env <name>`, with the two files of its directory
 * as they are in this checkout: what an upload of that environment sends
 * (deploy.ts, `uploadArgs`). Read as `configuredCpuMs` reads: in this
 * process, sending nothing.
 */
export function configuredSites(kind?: ProofLogKind): Record<string, ConfiguredSite> {
  const { rawConfig } = experimental_readRawConfig({ config: WRANGLER_CONFIG });
  const out: Record<string, ConfiguredSite> = {};
  for (const env of Object.keys(rawConfig.env ?? {})) {
    if (kind !== undefined && env !== kind) continue;
    const config = unstable_readConfig({ config: WRANGLER_CONFIG, env }, { hideWarnings: true });
    // wrangler resolves the directory against the configuration file's.
    const directory = config.assets?.directory === undefined ? undefined : join(dirname(WRANGLER_CONFIG), config.assets.directory);
    const textOf = (name: string): string | null => {
      if (directory === undefined) return null;
      const path = join(directory, name);
      return existsSync(path) ? readFileSync(path, "utf8") : null;
    };
    const sha256Of = (name: string): string | null => {
      if (directory === undefined) return null;
      const path = join(directory, name);
      return existsSync(path) ? createHash("sha256").update(readFileSync(path)).digest("hex") : null;
    };
    const committedSha256Of = (name: string): string | null => (directory === undefined ? null : sha256InHead(join(directory, name)));
    out[env] = {
      kind: config.vars.PROOF_LOG_KIND,
      runWorkerFirst: config.assets?.run_worker_first,
      binding: config.assets?.binding,
      htmlHandling: config.assets?.html_handling,
      notFoundHandling: config.assets?.not_found_handling,
      headers: textOf("_headers"),
      redirects: textOf("_redirects"),
      files: directory === undefined || !existsSync(directory) ? [] : filesUnder(directory).map((f) => relative(directory, f).split(sep).join("/")).filter((f) => !f.startsWith("proof/")).sort(),
      styleSheetSha256: sha256Of("pages.css"),
      committedStyleSheetSha256: committedSha256Of("pages.css"),
      scriptSha256: sha256Of("copy.js"),
      committedScriptSha256: committedSha256Of("copy.js"),
      countSha256: sha256Of(COUNT_FILE),
      committedCountSha256: committedSha256Of(COUNT_FILE),
      moreSha256: sha256Of(MORE_FILE),
      committedMoreSha256: committedSha256Of(MORE_FILE),
      deckSha256: sha256Of(DECK_FILE),
      committedDeckSha256: committedSha256Of(DECK_FILE),
      demoSha256: sha256Of(DEMO_FILE),
      committedDemoSha256: committedSha256Of(DEMO_FILE),
      faviconSha256: sha256Of(FAVICON_FILE),
      committedFaviconSha256: committedSha256Of(FAVICON_FILE),
      feedbackSha256: sha256Of(FEEDBACK_SCRIPT_FILE),
      committedFeedbackSha256: committedSha256Of(FEEDBACK_SCRIPT_FILE),
      fontSha256s: Object.fromEntries(FONT_FILES.map((file) => [file, sha256Of(file)])),
      ogImageSha256: sha256Of(OG_IMAGE_FILE),
    };
  }
  return out;
}

/**
 * In every environment, Cloudflare sends the card proof page's files, the
 * style sheet, the scripts (the copy buttons', the counts', the deck's, the proof log page's, the demonstration's player, the feedback form's), the icon, the typeface and the link preview's image itself, and the Worker's code has no part in what a file
 * is sent as (README.md, "Static Assets"):
 *
 *   - their paths are kept out of the Worker's (`RUN_WORKER_FIRST`), and
 *     the Worker has no binding to read them by. In the local workerd a
 *     request for one of those paths never runs the Worker; on Cloudflare
 *     that is not confirmed for a file that is not there (README.md);
 *   - the files of the directory outside proof/ are the ones listed
 *     (`SITE_FILES`) and no other; the style sheet, the scripts and the icon are the
 *     ones the commit checked out holds (`sha256InHead`), so a deploy
 *     uploads the ones that were reviewed, not a change that was not
 *     committed or one a build made, and one git cannot read from HEAD does
 *     not pass; the typeface's files are the slices of
 *     design/fonts/web/ and their style sheet (`fontSource`) and the image is design/screens/og-image.png
 *     (`OG_IMAGE_SOURCE`), byte for byte. What is under proof/, which is not in the
 *     repository, is the card proof page's build: `checkProofPages` looks
 *     at it;
 *   - a path is a file's own or nothing, but for the redirects of
 *     site-files.ts (`SITE_REDIRECTS`);
 *   - their headers are the ones written from src/headers.ts for the
 *     environment's kind of proof log (`siteHeaders`): a test log's site
 *     says noindex and a production log's does not.
 *
 * `_headers` is one file of one directory. Two environments that serve
 * different kinds of proof log from the same directory do not pass: each then
 * needs a directory of its own, or its files written before the upload.
 */
export function checkSiteFiles(sites: Readonly<Record<string, ConfiguredSite>>): void {
  assert.ok(Object.keys(sites).length > 0, "wrangler.jsonc has an environment");
  for (const [env, site] of Object.entries(sites)) {
    assert.deepEqual(site.runWorkerFirst, RUN_WORKER_FIRST, `assets.run_worker_first of the ${env} environment keeps the Worker from the files of Static Assets`);
    assert.equal(site.binding, undefined, `the ${env} environment gives the Worker no binding to the files of Static Assets`);
    assert.equal(site.htmlHandling, "none", `assets.html_handling of the ${env} environment`);
    assert.equal(site.notFoundHandling, "none", `assets.not_found_handling of the ${env} environment`);
    assert.ok(site.kind === "test" || site.kind === "production", `PROOF_LOG_KIND of the ${env} environment is test or production`);
    assert.equal(site.headers, siteHeaders(site.kind), `_headers of the ${env} environment is the one scripts/site-files.ts writes for a ${site.kind} log's site`);
    assert.equal(site.redirects, SITE_REDIRECTS, `_redirects of the ${env} environment is the one of scripts/site-files.ts`);
    assert.deepEqual(site.files, SITE_FILES, `the files of the ${env} environment's Static Assets outside proof/ are the ones scripts/site-files.ts lists, no more and no fewer`);
    for (const [name, there, committed] of [
      ["pages.css", site.styleSheetSha256, site.committedStyleSheetSha256],
      ["copy.js", site.scriptSha256, site.committedScriptSha256],
      [COUNT_FILE, site.countSha256, site.committedCountSha256],
      [DECK_FILE, site.deckSha256, site.committedDeckSha256],
      [MORE_FILE, site.moreSha256, site.committedMoreSha256],
      [DEMO_FILE, site.demoSha256, site.committedDemoSha256],
      [FAVICON_FILE, site.faviconSha256, site.committedFaviconSha256],
      [FEEDBACK_SCRIPT_FILE, site.feedbackSha256, site.committedFeedbackSha256],
    ] as const) {
      const message = `${name} of the ${env} environment is the one of HEAD, byte for byte: commit it before a deploy, and have nothing change it after`;
      assert.notEqual(committed, null, message);
      assert.equal(there, committed, message);
    }
    for (const file of FONT_FILES) {
      const source = createHash("sha256").update(readFileSync(fontSource(file))).digest("hex");
      assert.equal(site.fontSha256s[file], source, `${file} of the ${env} environment is the one of design/fonts/web/`);
    }
    assert.equal(site.ogImageSha256, createHash("sha256").update(readFileSync(OG_IMAGE_SOURCE)).digest("hex"), `${OG_IMAGE_FILE} of the ${env} environment is design/screens/og-image.png`);
  }
}

/** The card proof page of one environment of wrangler.jsonc, as an upload of that environment would send it. */
export interface ConfiguredProofPage {
  /** `PROOF_LOG_KIND` and `TEST_PROOF_LOG_CLEARED_ON`. */
  readonly kind: unknown;
  readonly clearedOn: unknown;
  /** The build under proof/ of `assets.directory`; null if there is none. */
  readonly page: ProofPage | null;
}

/**
 * The card proof page of the selected environment, or all if omitted: the build
 * under proof/ of its `assets.directory`, in this checkout, with the kind
 * of proof log and the date it is to be checked against. Read as
 * `configuredSites` reads.
 */
export function configuredProofPages(kind?: ProofLogKind): Record<string, ConfiguredProofPage> {
  const { rawConfig } = experimental_readRawConfig({ config: WRANGLER_CONFIG });
  const out: Record<string, ConfiguredProofPage> = {};
  for (const env of Object.keys(rawConfig.env ?? {})) {
    if (kind !== undefined && env !== kind) continue;
    const config = unstable_readConfig({ config: WRANGLER_CONFIG, env }, { hideWarnings: true });
    const directory = config.assets?.directory === undefined ? undefined : join(dirname(WRANGLER_CONFIG), config.assets.directory);
    out[env] = { kind: config.vars.PROOF_LOG_KIND, clearedOn: config.vars.TEST_PROOF_LOG_CLEARED_ON, page: directory === undefined ? null : readProofPage(join(directory, "proof")) };
  }
  return out;
}

/**
 * In every environment the card proof page is there and is the build of
 * its kind of proof log's site, with the date of its settings beside the mark
 * (proof-page.ts, `checkProofPage`): a deploy with no page (where /proof
 * would answer 404), with what a computer happened to have under
 * site/proof/, or with a build of another target does not pass.
 */
export function checkProofPages(pages: Readonly<Record<string, ConfiguredProofPage>>): void {
  assert.ok(Object.keys(pages).length > 0, "wrangler.jsonc has an environment");
  for (const [env, { kind, clearedOn, page }] of Object.entries(pages)) {
    assert.ok(kind === "test" || kind === "production", `PROOF_LOG_KIND of the ${env} environment is test or production`);
    assert.ok(clearedOn === undefined || typeof clearedOn === "string", `TEST_PROOF_LOG_CLEARED_ON of the ${env} environment is text`);
    try {
      checkProofPage(page, kind, clearedOn ?? null, APP_DOMAINS[kind]?.host ?? null);
    } catch (e) {
      throw new assert.AssertionError({ message: `the ${env} environment: ${(e as Error).message}` });
    }
  }
}

/** Where the checks expect the page: the directory `buildSite` builds into (deploy.ts). */
export { PROOF_DIR };

/** Every check above but the card proof page's, on the build in `dir`; throws on the first that fails. */
export function checkDeployBuild(dir: string, wranglerOutput: string, kind: ProofLogKind = "test"): void {
  const b = readBuild(dir);
  checkAddresses(b);
  checkOgImagePath(b);
  checkKeys(b);
  checkNothingOfTheTestBuild(b);
  checkBindings(wranglerOutput, kind);
  checkBundleModules(b);
  checkCpuLimit(configuredCpuMs());
  checkSiteFiles(configuredSites(kind));
  checkClearedOn(configuredClearedOn());
  checkAppDomains(configuredAppDomains());
  checkAdmins(configuredAdmins());
  checkFeedbackNotices(configuredFeedbackNotices());
}
