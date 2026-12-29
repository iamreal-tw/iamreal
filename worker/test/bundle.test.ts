// The checks of the deploy build (scripts/deploy-build-checks.ts), on a
// fresh deploy build made the way every deploy makes it (`bundleWorker`,
// scripts/deploy.ts, as test/build.ts calls it), and on the test build, to
// see that they can fail. Deploying runs the same checks on the build it
// uploads (`buildDeploy`).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  type BuildContents,
  PAGE_ADDRESSES,
  addressesInCrlReadme,
  bindingsIn,
  checkAddresses,
  checkBindings,
  checkDeployBuild,
  checkBundleModules,
  checkKeys,
  checkNothingOfTheTestBuild,
  checkOgImagePath,
  keySizedRuns,
  moduliInSpec,
  readBuild,
  urlsIn,
} from "../scripts/deploy-build-checks.ts";
import { WRANGLER, buildDeploy, bundleWorker, uploadArgs, wranglerEnv } from "../scripts/deploy.ts";
import { ogImagePath } from "../scripts/site-files.ts";
import { type TestBuildValues, WORKER_DIR, buildWorker } from "./build.ts";
import { testIssuers } from "./harness.ts";

interface Build extends BuildContents {
  /** What wrangler printed. */
  readonly output: string;
}

function build(kind: "deploy" | "test", values: TestBuildValues): Build {
  mkdirSync(join(WORKER_DIR, "test-output"), { recursive: true });
  const out = mkdtempSync(join(WORKER_DIR, "test-output", `bundle-${kind}-`));
  try {
    const output = kind === "deploy" ? buildWorker("deploy", out) : buildWorker("test", out, values);
    return { ...readBuild(out), output };
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

const values: TestBuildValues = { moica: "http://127.0.0.1:59999", issuers: testIssuers(), crlTimeoutMs: 1234, crlCatchUpMs: 5678 };

const deploy = build("deploy", values);
const testBuild = build("test", values);

test("the deploy build reaches MOICA, the private verifier and the pages' declared destinations", () => {
  checkAddresses(deploy);
  assert.throws(() => checkAddresses({ ...deploy, code: deploy.code.replaceAll("react.dev/errors/", "example.org/") }), /exact (account|face|arrangement) asset/);
  assert.throws(() => checkAddresses({ ...deploy, code: deploy.code + 'fetch("https://tailwindcss.com");' }));
  // The pages' are the repository, Threads, the site's own domain (the link /hang/<short ID> copies), MOICA's site
  // (the two links of /prepare), the government's certificate policy (the one link of /how's section 6), the one video /why cites, the maintainer's blog (the FAQ's 誰在做島民證明？), the gallery's guidelines and the sign-up page of the designers' studio (the FAQ's 我想支持島民證明) and the privacy policies /privacy links to
  // (Cloudflare's, Apple's, Google's), the production app's closed test on Google Play, which the app domain's page links to, the store pages and the face on the app domain linked from a card face, the same face on the site linked from the fallback, and what /llms.txt
  // lists: the production site's /developers and the repository's raw Markdown, and the admin's list the mail of new feedback
  // links to, each over HTTPS. The admin links to exactly two public logs per environment: card proof pauses and redactions.
  // The link preview's image is in the site's own domain: the image of every page at the path
  // src/pages/og-image-path.ts holds, which the next test checks, or the image of a card at its path.
  // /developers links to both summaries. The admin pages link to the four logs below.
  const publicFiles = [
    "https://data.iamreal.tw/summary/latest.jsonl",
    "https://test-data.iamreal.tw/summary/latest.jsonl",
    "https://data.iamreal.tw/card-proof-pauses.jsonl",
    "https://test-data.iamreal.tw/card-proof-pauses.jsonl",
    "https://data.iamreal.tw/proof-log/redactions.jsonl",
    "https://test-data.iamreal.tw/proof-log/redactions.jsonl",
  ];
  for (const address of PAGE_ADDRESSES) {
    if (publicFiles.includes(address)) continue;
    assert.match(address, /^https:\/\/((github\.com|www\.threads\.com|moica\.nat\.gov\.tw|\$\{site\.host\})[/;]|\$\{site\.host\}\$\{image\.path\}$|\$\{(?:site\.host|appHost)\}\$\{facePath\}$|\$\{noticeAdminHost\}\/admin\/$|\$\{reviewStudioHost\}\/admin\/\$\{reviewDestination\}$|\$\{adminHost\}\$\{adminSectionPath\}$|opasschang\.com$|(test-)?studio\.iamreal\.tw\/signup$|studio\.iamreal\.tw\/guidelines$|grca\.nat\.gov\.tw\/download\/gpki_CP_v2\.0\.3\.pdf$|www\.youtube\.com\/watch\?v=jiIN4ZdYm8A$|www\.cloudflare\.com\/privacypolicy\/$|www\.apple\.com\/legal\/privacy\/$|policies\.google\.com\/privacy$|play\.google\.com\/(apps\/testing\/tw\.iamreal\.app\.test|store\/apps\/details\?id=tw\.iamreal\.app)$|apps\.apple\.com\/app\/id6837606453$|iamreal\.tw\/(developers|threads\/@alice|llms\.txt)$|raw\.githubusercontent\.com\/iamreal-tw\/iamreal\/main\/)/);
  }
  // Remove a single exact occurrence of each link, retaining the check for
  // policy origins, duplicate occurrences and any other data-domain path.
  let withoutFiles = deploy.code;
  for (const url of publicFiles) {
    assert.ok(PAGE_ADDRESSES.includes(url));
    assert.ok(withoutFiles.includes(url));
    withoutFiles = withoutFiles.replace(url, "");
    assert.throws(() => checkAddresses({ ...deploy, code: deploy.code.replace(url, url + "/other") }));
  }
  // The data domains as origins, the way the card proof page's policy writes them: the privacy statement names them as words
  // (design/copy/privacy/, sections 1 and 5). A policy that wrote one without its scheme would no longer be caught here.
  assert.ok(!withoutFiles.includes("https://data.iamreal.tw") && !withoutFiles.includes("https://test-data.iamreal.tw") && !deploy.code.includes("Document-Isolation-Policy"), "the deploy build has nothing of the card proof page's headers");
  assert.throws(() => checkAddresses({ ...deploy, code: `${deploy.code}\nfetch("https://example.org/");` }));
  // A package's comment names a page; the Worker never asks for it (deploy-build-checks.ts, `withoutComments`).
  checkAddresses({ ...deploy, code: `${deploy.code}\n/** @see https://example.org/ */\n// https://example.org/other\n` });
  assert.throws(() => checkAddresses({ ...deploy, code: `${deploy.code}\nconst a = "// https://example.org/";` }));
});

test("the link preview's image in the deploy build is at the path with the hash of design/screens/og-image.png, and at no other (#631)", () => {
  checkOgImagePath(deploy);
  assert.match(ogImagePath(), /^\/og-image\.png\?v=[0-9a-f]{12}$/);
  // The code from before a new image: the hash of the old one.
  const stale = ogImagePath().replace(/[0-9a-f]{12}$/, "000000000000");
  assert.throws(() => checkOgImagePath({ ...deploy, code: deploy.code.replaceAll(ogImagePath(), stale) }), /has the hash of design\/screens\/og-image\.png/);
  // The path without the hash, beside the one with it.
  assert.throws(() => checkOgImagePath({ ...deploy, code: `${deploy.code}\nconst image = "/og-image.png";` }), /has the hash/);
  assert.throws(() => checkOgImagePath({ ...deploy, code: deploy.code.replaceAll(ogImagePath(), "/preview.png") }), /gives the path/);
});

test("the issuer keys in the deploy build are exactly the two of spec/vectors/issuers.json", () => {
  checkKeys(deploy);
});

test("the deploy build holds nothing of the test build", () => {
  checkNothingOfTheTestBuild(deploy);
});

test("neither deploy environment can opt into the local iOS proof recorder", () => {
  const recorder = /IAMREAL_IOS_PROOF_ARTIFACT|ios-proof-recording|startIosProofRecording/;
  assert.doesNotMatch(deploy.code, recorder);
  assert.doesNotMatch(testBuild.code, recorder);
  assert.doesNotMatch(readFileSync(join(WORKER_DIR, "wrangler.jsonc"), "utf8"), recorder);
});

test("the test environment's only settings are the proof log's object, the data bucket, the connection log's bucket, the ten per-IP limits, the counts' object and how many counts a minute holds, the verifier stats' object, the site-wide limit's object and its number, how many verifiers are kept awake, which verifier verifies, its objects and how many, what builds the CRLs' trees and its object, the version deployed, the object of the admin's switch that stops taking card proofs, how many feedback a day holds, the mail of new feedback and its two addresses, the object's name, which proof log it is, the date it was last cleared on, the most records of a card a day, whether card proofs are taken, the live submit timing switch, whether the face map is published, the name of a rebuild asked for, the app domain and the admin's domain", () => {
  const bindings = bindingsIn(deploy.output);
  checkBindings(deploy.output, "test", "test");
  // Not the files of Static Assets: with a binding to them the Worker could read and send them itself.
  assert.deepEqual(Object.keys(bindings).sort(), ["ADMIN", "APP_DOMAIN", "CARD_PROOFS_PAUSED", "CARD_PROOFS_SWITCH", "CARD_PROOF_STARTS_PER_MINUTE", "CF_VERSION_METADATA", "CONNECTION_LOG", "COUNTS", "COUNT_EVENTS_PER_MINUTE", "CRL_TREE_BUILDER", "DATA", "DISPLAY_STOPS", "FACE_CATALOG", "FEEDBACK_MAIL", "FEEDBACK_NOTICE", "FEEDBACK_PER_DAY", "PROOF_CONTAINER", "PROOF_LOG", "PROOF_LOG_KIND", "PROOF_LOG_OBJECT_NAME", "PROOF_VERIFIER", "PUBLISH_FACE_MAP", "RATE_CARD_FACE", "RATE_CARD_PAGES", "RATE_CARD_STATE", "RATE_CHALLENGES", "RATE_COUNTS", "RATE_FACE_PREVIEWS", "RATE_FEEDBACK", "RATE_PAGES", "RATE_PUBLIC_READS", "RATE_RECORDS", "REBUILD_PROOF_LOG", "STARTS", "SUBMIT_TIMING", "TEST_DAILY_LIMIT", "TEST_PROOF_LOG_CLEARED_ON", "VERIFIERS_KEPT_AWAKE", "VERIFIER_STATS", "WORKER_CRL_TREE", "WORKER_VERIFIER", "WORKER_VERIFIERS_PER_ISSUER"]);
  assert.throws(() => checkBindings(`${deploy.output}\nenv.ASSETS      Assets\n`, "test", "test"));
});

test("the production environment's settings are the test environment's without the three test-only ones, the app domain and the face map included", () => {
  const production = deploy.output.split("\n").filter((line) => !/\b(TEST_PROOF_LOG_CLEARED_ON|SUBMIT_TIMING|TEST_DAILY_LIMIT)\b/.test(line)).join("\n");
  checkBindings(production, "production", "production");
  assert.throws(() => checkBindings(production.split("\n").filter((line) => !/\bAPP_DOMAIN\b/.test(line)).join("\n"), "production", "production"));
});

test("face map approval is optional and specific to the deployed environment", () => {
  const off = deploy.output.split("\n").filter(line => !line.includes("PUBLISH_FACE_MAP")).join("\n");
  const on = off + '\nenv.PUBLISH_FACE_MAP ("test")      Environment Variable\n';
  checkBindings(off, "test");
  checkBindings(on, "test", "test");
  assert.throws(() => checkBindings(on, "test", "production"), /PUBLISH_FACE_MAP must match/);
  assert.throws(() => checkBindings(on, "test"));
  assert.throws(() => checkBindings(off, "test", "test"));
});

test("a build made without the verifier's files has no module, and is not one to deploy", () => {
  checkBundleModules(deploy, false);
  checkBundleModules(testBuild, false);
  assert.throws(() => checkBundleModules({ ...deploy, files: { "extra.wasm": "0".repeat(64) } }, false));
});

test("the test build holds another key, the fake MOICA and the clock's switch: the checks above can fail", () => {
  for (const s of [values.moica, "/__test/clock", "setTestClock", "/g2/complete.crl"]) assert.ok(testBuild.code.includes(s), `the test build lacks ${JSON.stringify(s)}`);
  // The test's keys are found by the same search that finds only MOICA's in the deploy build.
  const runs = keySizedRuns(testBuild.code);
  for (const k of values.issuers) assert.ok(runs.includes(k.modulus), `the search does not find the test's ${k.name} key`);
  assert.notDeepEqual(runs, moduliInSpec().sort());
  assert.notDeepEqual(urlsIn(testBuild.code), [...addressesInCrlReadme(), ...PAGE_ADDRESSES].sort());
  assert.deepEqual(bindingsIn(testBuild.output), bindingsIn(deploy.output));
  for (const check of [checkAddresses, checkKeys, checkNothingOfTheTestBuild]) assert.throws(() => check(testBuild), check.name);
});

test("the build for a real card on this computer (local-build/index.ts, `pnpm local`) is the deploy build and a door to the bucket's files: the check of the deploy build finds it", () => {
  mkdirSync(join(WORKER_DIR, "test-output"), { recursive: true });
  const out = mkdtempSync(join(WORKER_DIR, "test-output", "bundle-local-"));
  try {
    bundleWorker(out, { entry: "local-build/index.ts", extraArgs: [] }, "test", false);
    const local = readBuild(out);
    // The local build keeps the deployed issuer keys and adds only the test proving key origin.
    checkKeys(local);
    assert.deepEqual(urlsIn(local.code), [...urlsIn(deploy.code), "https://test-keys.iamreal.tw"].sort());
    assert.ok(local.code.includes("writeHttpMetadata"), "the local build sends the bucket's files");
    assert.ok(!deploy.code.includes("writeHttpMetadata"), "the deploy build has no route to the bucket's files (ADR-0027)");
    assert.throws(() => checkNothingOfTheTestBuild(local), /local-build/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("the measurement's build (measure-build/index.ts) is not a deploy build: the check of the deploy build finds it", () => {
  mkdirSync(join(WORKER_DIR, "test-output"), { recursive: true });
  const out = mkdtempSync(join(WORKER_DIR, "test-output", "bundle-measure-"));
  try {
    bundleWorker(out, { entry: "measure-build/index.ts", extraArgs: [] }, "test", false);
    const measure = readBuild(out);
    checkKeys(measure);
    assert.ok(measure.code.includes("/__measure/"), "the measurement's build has its doors");
    assert.throws(() => checkNothingOfTheTestBuild(measure), /measure-build|__measure|MEASURE_KEY/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("the upload has no additional bundle modules", () => {
  mkdirSync(join(WORKER_DIR, "test-output"), { recursive: true });
  const dir = mkdtempSync(join(WORKER_DIR, "test-output", "upload-"));
  try {
    const out = join(dir, "build");
    buildWorker("test", out, values);
    const sent = join(dir, "sent");
    const r = spawnSync(WRANGLER, [...uploadArgs(join(out, "index.js")), "--dry-run", "--containers-rollout=none", "--outdir", sent], { cwd: WORKER_DIR, encoding: "utf8", env: wranglerEnv(process.env) });
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.deepEqual(readBuild(sent).files, {});
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("buildDeploy makes a build that passes the checks, and the upload sends that build as it is", () => {
  mkdirSync(join(WORKER_DIR, "test-output"), { recursive: true });
  const dir = mkdtempSync(join(WORKER_DIR, "test-output", "deploy-"));
  try {
    const out = join(dir, "build");
    const output = buildDeploy(out, "test", false);
    checkDeployBuild(out, output, "test", false);
    // What the upload would send, as a dry run of its own arguments: the same JavaScript and bindings.
    const sent = join(dir, "sent");
    const r = spawnSync(WRANGLER, [...uploadArgs(join(out, "index.js")), "--dry-run", "--containers-rollout=none", "--outdir", sent], { cwd: WORKER_DIR, encoding: "utf8", env: wranglerEnv(process.env) });
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.equal(readFileSync(join(sent, "index.js"), "utf8"), readFileSync(join(out, "index.js"), "utf8"));
    assert.deepEqual(readBuild(sent).files, readBuild(out).files);
    assert.deepEqual(bindingsIn(r.stdout), bindingsIn(output));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
