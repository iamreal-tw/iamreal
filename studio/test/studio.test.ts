// The studio (issue #767): signing up and logging in, through the Worker's
// HTTP in the local workerd (test/harness.ts), on the studio's domain. The
// mails are read from the test build's stand-in for the mail binding.
//
// Every route of the studio's table (src/routes.ts, STUDIO_ROUTES) is listed
// here, ROUTES; a route added to the table and not here fails the first
// test.
import contract from "../../design/face-contract.json" with { type: "json" };
import { substituteFaceContract } from "../scripts/face-contract-copy.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, test } from "node:test";
import { checkWords, contrastsOf, tooFaint } from "../../worker/src/face-check.ts";
import { readPng } from "../../worker/src/png-read.ts";
import { cardImagePng } from "../../worker/src/pages/card-image.ts";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "../../worker/test/access.ts";
import { assertSameBytes } from "../../worker/test/same-bytes.ts";
import { confirmRegistration, registrationCode } from "./registration.ts";
import { ACCOUNT_PROBLEMS } from "../src/account-pages.ts";
import { STUDIO_ROUTES } from "../src/routes.ts";
import { block } from "../../worker/test/copy.ts";
import { type Mail, ORIGIN, type TestStudio, VARS, startStudio } from "./harness.ts";

/** The opening tag of the first element with all of `attributes`, in any order, or null. */
function tagWith(page: string, attributes: readonly string[]): RegExpExecArray | null {
  return new RegExp(`<[a-z]+${attributes.map((a) => `(?=[^>]*\\s${a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`).join("")}[^>]*>`).exec(page);
}

/** The hidden fields of the first form with all of `attributes`, in order. */
function hiddenFieldsOf(page: string, attributes: readonly string[]): [string, string][] {
  const open = tagWith(page, attributes);
  assert.ok(open, `a form with ${attributes.join(" ")}`);
  const form = page.slice(open.index, page.indexOf("</form>", open.index));
  return [...form.matchAll(/<input type="hidden" name="(\w+)" value="([^"]*)"/g)].map((m) => [m[1]!, m[2]!]);
}

/** Whether the page says `problem` above its form, where the fields can point to it. */
const saysEntryProblem = (page: string, problem: string): boolean => {
  const open = tagWith(page, ['role="alert"', 'id="entry-problem"', 'tabindex="0"']);
  return open !== null && page.slice(open.index).replace(/<[^>]*>/g, "").startsWith(problem);
};


/** The faces in the guidelines' thumbnail example, in order; the lily stands for the designer's own work. */
const THUMBNAILS = ["p-turtle-2", "p-temple", "p-hsr", "p-magpie", "lily", "p-bear-face"];
/** Every route of the studio, as `<method> <path>`: the table of src/routes.ts, written out again. */
const ROUTES = ["GET /", "POST /", "GET /account", "GET /account/email", "POST /account/email", "POST /account/email/code", "GET /account/delete", "POST /account/delete", "GET /signup", "POST /signup", "POST /threads", "POST /threads/code", "GET /copy-registration.js", "GET /threads/change", "POST /threads/change", "GET /login", "POST /login", "POST /login/code", "POST /logout", "GET /works/upload", "POST /works", "GET /works/:work", "POST /works/:work", "POST /works/:work/picture", "POST /works/:work/delete", "GET /works/:work/submit", "POST /works/:work/submit", "GET /works/:work/topics", "POST /works/:work/topics", "POST /works/:work/offering", "POST /works/:work/withdraw", "GET /works/:work/short.png", "GET /works/:work/long.png", "GET /works/:work/copy.png", "GET /works/:work/original.png", "GET /works/:work/thumbnail.png", "GET /order", "POST /order", "GET /guidelines", "GET /guidelines/none.png", "GET /guidelines/light.png", "GET /guidelines/standard.png", "GET /guidelines/deep.png", "GET /guidelines/lily.png", "GET /guidelines/layers.svg", "GET /guidelines/mini-card.svg", "GET /studio.css", "GET /desk.js", "GET /editor.js", "GET /trial", "GET /trial.js", "GET /trial.css"];
/** The routes that change something. */
const CHANGING = ["POST /", "POST /account/email", "POST /account/email/code", "POST /account/delete", "POST /signup", "POST /threads", "POST /threads/code", "POST /threads/change", "POST /login", "POST /login/code", "POST /logout", "POST /works", "POST /works/:work", "POST /works/:work/picture", "POST /works/:work/delete", "POST /works/:work/submit", "POST /works/:work/topics", "POST /works/:work/offering", "POST /works/:work/withdraw", "POST /order"];

const CSP = "default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const COOKIE = "__Host-studio-session";
/** 2026-12-01 03:04:05.678 UTC. */
const START = new Date(Date.UTC(2026, 11, 1, 3, 4, 5, 678));

let studio: TestStudio;
let tests = 0;
let time = START;
let IP = "203.0.113.0";

before(async () => {
  // The per-IP limits are another file's (test/limits.test.ts): here they are out of the way.
  studio = await startStudio({ rateLimits: { RATE_STUDIO: 100000, RATE_STUDIO_CODES: 100000 } });
});
after(() => studio.close());

beforeEach(async () => {
  tests++;
  IP = `203.0.113.${tests}`;
  time = new Date(START.getTime() + tests * 24 * 3_600_000);
  await studio.setClock(time);
  await studio.setSettings({});
  await studio.failMail(false);
  await studio.empty();
  await studio.mails();
});

/** Moves the test's clock on. */
async function later(ms: number): Promise<void> {
  time = new Date(time.getTime() + ms);
  await studio.setClock(time);
}

interface Init {
  readonly cookie?: string | null;
  readonly headers?: Record<string, string>;
  readonly host?: string;
}

const get = (path: string, init: Init = {}): Promise<Response> =>
  studio.fetch(`${init.host ?? ORIGIN}${path}`, { headers: { "CF-Connecting-IP": IP, ...(init.cookie != null && { Cookie: `${COOKIE}=${init.cookie}` }), ...init.headers } });

/** A form sent the way the studio's own page sends one. */
const post = (path: string, fields: Record<string, string>, init: Init = {}): Promise<Response> =>
  studio.fetch(`${init.host ?? ORIGIN}${path}`, {
    method: "POST",
    headers: { "CF-Connecting-IP": IP, "Content-Type": "application/x-www-form-urlencoded", "Sec-Fetch-Site": "same-origin", Origin: ORIGIN, ...(init.cookie != null && { Cookie: `${COOKIE}=${init.cookie}` }), ...init.headers },
    body: new URLSearchParams(fields).toString(),
  });

const ALICE = { email: "alice@example.com", threads: "alice" };

/** The six digits of the one mail sent since the mails were last read. */
async function mailedCode(): Promise<string> {
  const mails = await studio.mails();
  assert.equal(mails.length, 1, "one mail");
  const m = /驗證碼是 ([0-9]{6})，/.exec(mails[0]!.text);
  assert.ok(m, `the mail has a code: ${mails[0]!.text}`);
  return m[1]!;
}

/** The session's token a response sets, after checking the cookie's attributes. */
function tokenOf(res: Response): string {
  const set = res.headers.get("Set-Cookie") ?? "";
  const m = /^__Host-studio-session=([A-Za-z0-9_-]{43}); Path=\/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax$/.exec(set);
  assert.ok(m, `the session's cookie: ${set}`);
  return m[1]!;
}

/** Signs up `who` and logs in with the mailed code; the session's token. */
async function signUp(who = ALICE): Promise<string> {
  assert.equal((await post("/signup", who)).status, 200);
  const res = await post("/login/code", { contact_notice: "shown", ...who, code: await mailedCode() });
  assert.equal(res.status, 303, await res.text());
  return tokenOf(res);
}

/** Asks for a code by the login form and returns it. */
async function askCode(email = ALICE.email): Promise<string> {
  assert.equal((await post("/login", { email })).status, 200);
  return mailedCode();
}

const review = { team_domain: ADMIN.team_domain, aud: "ab".repeat(32), notify_to: "maintainer@example.com" };
const key = await signingKey("studio-registration");

async function confirm(token: string): Promise<void> {
  await studio.setSettings({ REVIEW: review });
  await studio.setAccessCerts(certsOf(key));
  await confirmRegistration(studio, `${COOKIE}=${token}`, { "Cf-Access-Jwt-Assertion": await accessJwt(key, { ...maintainerClaims(time), aud: [review.aud] }) });
  await mailedNotice();
}

async function mailedNotice(): Promise<void> {
  const [notice] = await studio.mails();
  assert.equal(notice?.subject, "島民證明設計師帳號已確認");
}

async function confirmedSignUp(who = ALICE): Promise<string> {
  const token = await signUp(who);
  await confirm(token);
  return token;
}

const wrongCodeFor = (code: string): string => (code === "000000" ? "000001" : "000000");

test("sign-up shows a Threads message and blocks work until confirmation", async () => {
  const who = { email: ALICE.email, threads: "@alice" };
  assert.equal((await post("/signup", who)).status, 200);
  const session = await post("/login/code", { contact_notice: "shown", ...who, code: await mailedCode() });
  assert.equal(session.status, 303);
  const desk = await get("/", { cookie: tokenOf(session) });
  const html = await desk.text();
  assert.match(html, /我申請成為島民證明設計師，代碼：[A-HJ-NP-Z2-9]{6}/);
  assert.doesNotMatch(html, /action="\/works"/);
  const cookie = tokenOf(session);
  const guidelines = await get("/guidelines", { cookie });
  assert.equal(guidelines.status, 200);
  const reading = await guidelines.text();
  assert.doesNotMatch(reading, /id="desk-nav"/);
  assert.match(reading, /id="template-downloads"/);
  assert.match(reading, /href="\/trial#guidelines"/);
  for (const path of ["/works", `/works/${"a".repeat(32)}`, `/works/${"a".repeat(32)}/submit`]) {
    const blocked = await post(path, {}, { cookie });
    assert.equal(blocked.status, 303);
    assert.equal(blocked.headers.get("Location"), "/");
  }
});

test("a designer present before the migration needs confirmation and retains their account", async () => {
  const cookie = await confirmedSignUp();
  const before = (await studio.stored()).accounts[0]!;
  assert.match(await (await get("/", { cookie })).text(), /action="\/works"/);
  await studio.beforeThreadsConfirmation();
  const page = await (await get("/", { cookie })).text();
  assert.match(page, /<h1>等待確認<\/h1>/);
  registrationCode(page);
  assert.equal((await studio.stored()).accounts[0]!.designer, before.designer);
  assert.equal((await post("/works", {}, { cookie })).headers.get("Location"), "/");
});

test("a waiting designer can delete their own account", async () => {
  const cookie = await signUp();
  assert.equal((await get("/account/delete", { cookie })).status, 200);
  assert.equal((await post("/account/delete", { confirm: "yes" }, { cookie })).headers.get("Location"), "/login");
  assert.equal((await get("/", { cookie })).headers.get("Location"), "/login");
});

for (const pending of [true, false]) {
  test(`a legacy ${pending ? "pending" : "approved"} account can request Threads confirmation after login`, async () => {
    const token = await signUp();
    const { designer } = (await studio.stored()).accounts[0]!;
    await studio.asLegacyAccount(ALICE.email, pending);
    await later(31 * 24 * 3_600_000);
    await studio.sweep();
    assert.equal((await get("/", { cookie: token })).status, 303);
    const cookie = tokenOf(await post("/login/code", { email: ALICE.email, code: await askCode() }));
    const page = await get("/", { cookie });
    assert.match(await page.text(), /補填 Threads 帳號/);
    assert.equal((await get("/threads/change", { cookie })).headers.get("Location"), "/");
    const unavailable = await post("/threads", { threads: "no_proof" }, { cookie });
    assert.equal(unavailable.status, 400);
    assert.equal((await post("/threads", { threads: " @ALICE " }, { cookie })).status, 303);
    registrationCode(await (await get("/", { cookie })).text());
    assert.equal((await post("/threads", { threads: "bob" }, { cookie })).status, 303);
    assert.deepEqual((await studio.stored()).accounts.map((account) => [account.designer, account.threads]), [[designer, "alice"]]);
  });
}

describe("the routes", () => {
  test("are the ones listed here", () => {
    assert.deepEqual(STUDIO_ROUTES.map((r) => `${r.method} ${r.path}`), ROUTES);
    assert.deepEqual(STUDIO_ROUTES.filter((r) => r.changes).map((r) => `${r.method} ${r.path}`), CHANGING);
  });

  test("every answer has the studio's headers", async () => {
    const requests = [
      () => get("/login"),
      () => get("/"),
      () => get("/nothing"),
      () => get("/studio.css"),
      () => post("/login", { email: "nobody" }),
      () => get("/login", { host: "https://test.iamreal.tw" }),
    ];
    for (const request of requests) {
      const res = await request();
      assert.equal(res.headers.get("Content-Security-Policy"), CSP);
      assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
      assert.equal(res.headers.get("Cache-Control"), "no-store");
      assert.equal(res.headers.get("Referrer-Policy"), "same-origin");
      assert.equal(res.headers.get("Cross-Origin-Opener-Policy"), "same-origin");
      assert.equal(res.headers.get("X-Robots-Tag"), "noindex");
      await res.arrayBuffer();
    }
  });

  test("a path that is not a route is 404, and so is a route by another method", async () => {
    for (const path of ["/nothing", "/login/", "/login/code", "/logout", "/api/v1/config", "/__nothing"]) assert.equal((await get(path)).status, 404, path);
    // What is in a work's place in a path is an ID of one, or no route.
    for (const path of ["/works", "/works/", "/works/1", `/works/${"A".repeat(32)}`, `/works/${"0".repeat(32)}/whole.png`, `/works/${"0".repeat(32)}/shortxpng`, `/works/${"0".repeat(32)}/`]) assert.equal((await get(path)).status, 404, path);
    assert.equal((await post("/", {})).status, 404);
    assert.equal((await post("/studio.css", {})).status, 404);
  });

  test("on any host but the studio's, every route is 404", async () => {
    for (const host of ["https://test.iamreal.tw", "https://test-app.iamreal.tw", "https://test-admin.iamreal.tw", "https://studio.iamreal.tw", "https://iamreal-studio-test.example.workers.dev"]) {
      for (const route of STUDIO_ROUTES) {
        const path = route.path.replace(":work", "0".repeat(32));
        const res = route.method === "GET" ? await get(path, { host }) : await post(path, ALICE, { host, headers: { Origin: host } });
        assert.equal(res.status, 404, `${route.method} ${route.path} on ${host}`);
      }
    }
    assert.deepEqual(await studio.mails(), []);
  });
});

test("the guidelines are public, with stable rule links and the source text", async () => {
  const response = await get("/guidelines");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Content-Security-Policy"), CSP);
  const html = await response.text();
  assert.doesNotMatch(html, /<script\b/);
  const content = html.match(/<article[\s\S]+<\/article>/)?.[0] ?? "";
  assert.deepEqual([...content.matchAll(/<(?:p|li|span) id="([a-z-]+)"/g)].map((m) => m[1]), Object.keys(contract.rules));
  assert.match(html, /<a href="https:\/\/github\.com\/iamreal-tw\/iamreal\/blob\/main\/design\/face-terms\.md"[^>]*>卡面投稿及授權條款<\/a>/);
  assert.deepEqual([...content.matchAll(/<li id="([a-z-]+)"><a class="rule-link" href="#([a-z-]+)">/g)].map((m) => [m[1], m[2]]),
    ["targeted-attacks", "impersonation", "implied-assurance", "submission-rights", "account-stance", "brand-marks"].map((id) => [id, id]));
  assert.match(content, /<a href="\/">studio\.iamreal\.tw<\/a>/);
  const source = substituteFaceContract(readFileSync(new URL("../../design/face-guidelines.md", import.meta.url), "utf8"));
  const visible = (html.match(/<main>([\s\S]+)<\/main>/)?.[1] ?? "")
    .replace(/<nav[\s\S]*?<\/nav>/, "")
    .replace(/<\/(?:p|h[1-3]|li|figcaption|th|td)>/g, "\n").replace(/<[^>]+>/g, "").split("\n").map((line) => line.trim()).filter(Boolean);
  const original = source.split("\n").flatMap((line) => {
    if (line === "|---|---|") return [];
    return line.startsWith("|") ? line.slice(1, -1).split("|") : [line];
  }).map((line) => line
    .replace(/^(?:#+ |- |\d+\. )?(?:\{#[a-z-]+\} )*/, "")
    .replace(/^!\[([^\]]+)\]\([^)]+\)$/, "$1")
    .replace(/\*\*([^*]+)\*\* ?/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim()).filter(Boolean);
  assert.deepEqual(visible, original);
  assert.deepEqual([...html.matchAll(/<img src="([^"]+)"/g)].map((m) => m[1]), [
    "/guidelines/layers.svg", "/guidelines/lily.png",
    ...Object.entries(contract.shade.levels).sort(([, a], [, b]) => a.displayOrder - b.displayOrder).map(([level]) => `/guidelines/${level}.png`),
    ...THUMBNAILS.map((code) => `/guidelines/lily.png?artwork=${code}`), "/guidelines/mini-card.svg",
  ]);
  for (const [name, words] of [["layers", block("studio.md", "卡面設計規範的示意圖")], ["mini-card", block("studio.md", "卡面設計規範的示意圖", 1)]] as const) {
    const illustration = await get(`/guidelines/${name}.svg`);
    assert.equal(illustration.status, 200);
    assert.equal(illustration.headers.get("Content-Type"), "image/svg+xml");
    const svg = await illustration.text();
    assert.match(svg, /^<svg\b/);
    assert.doesNotMatch(svg, /<(?:image|use|script|foreignObject)\b/);
    assert.deepEqual([...svg.matchAll(/<text[^>]*>([^<]+)<\/text>/g)].map(([, text]) => text), words);
  }
  assert.equal((await get("/guidelines/unknown.png")).status, 404);
  for (const path of ["/signup", "/login"]) {
    const res = await get(path);
    assert.equal(res.headers.get("X-Robots-Tag"), "noindex");
    const body = await res.text();
    assert.match(body, /<meta name="robots" content="noindex">/);
    assert.match(body, /<header[^>]*>[^\n]*href="\/guidelines"/);
  }
});

test("the thumbnail example sets one marked work among other listed faces", async () => {
  const page = await (await get("/guidelines")).text();
  const example = page.match(/<div class="guideline-examples guideline-thumbnails">[\s\S]*?<\/div>/)?.[0] ?? "";
  const figures = [...example.matchAll(/<figure><img src="[^"]+artwork=([a-z0-9-]+)"([^>]*)><figcaption>([^<]+)<\/figcaption><\/figure>/g)];
  assert.deepEqual(figures.map(([, code]) => code), THUMBNAILS);
  assert.deepEqual(figures.filter(([, , attributes]) => attributes!.includes('class="current-face"')).map(([, code, , caption]) => [code, caption]), [["lily", "你的作品"]]);
  for (const code of THUMBNAILS) {
    const response = await get(`/guidelines/lily.png?artwork=${code}`);
    assert.equal(response.status, 200, code);
    assertSameBytes(await response.arrayBuffer(), readFileSync(new URL(`../../design/faces/${code}.png`, import.meta.url)), code);
  }
  assert.equal((await get("/guidelines/lily.png?artwork=unknown")).status, 404);
});

test("the guidelines outline links to keyboard-focusable headings for each topic", async () => {
  const page = await (await get("/guidelines")).text();
  const outline = page.match(/<nav[^>]*aria-label="章節目錄"[\s\S]*?<\/nav>/)?.[0] ?? "";
  const items = [...outline.matchAll(/<a href="#([a-z-]+)">([^<]+)<\/a>/g)].map(([, id, label]) => [id, label]);
  assert.deepEqual(items, [
    ["quick-start", "快速開始"],
    ["template-downloads", "依工具選用樣板"],
    ["welcome", "歡迎的題材"],
    ["content", "內容規範"],
    ["legibility", "字和 logo 要看得清楚"],
    ["templates", "縮圖和 mini 卡面"],
    ["technical", "技術規格"],
    ["review", "送審和審查"],
  ]);
  for (const [id, label] of items) assert.match(page, new RegExp(`<h[23] id="${id}" tabindex="-1">${label}</h[23]>`));
  assert.match(page, /<table[^>]*>[\s\S]*<th scope="row">建議的創作尺寸<\/th><td>2022 × 1276 像素<\/td>/);
});

test("quick start offers direct trial before the six optional template downloads", async () => {
  const page = await (await get("/guidelines")).text();
  const quickStart = page.match(/<h2 id="quick-start"[\s\S]*?<\/section>/)?.[0] ?? "";
  const downloads = [...quickStart.matchAll(/href="https:\/\/github\.com\/iamreal-tw\/iamreal\/raw\/main\/design\/face-template\/([^"]+)"/g)]
    .map(([, file]) => file!);
  assert.match(quickStart, /href="\/trial#guidelines"[\s\S]*id="template-downloads"/);
  assert.deepEqual(downloads, [
    "face-template.psd",
    "face-template.svg",
    "face-template-white-short.png",
    "face-template-white-long.png",
    "face-template-ink-short.png",
    "face-template-ink-long.png",
  ]);

  const { widthPx, heightPx } = contract.submission;
  for (const file of downloads) {
    const bytes = readFileSync(new URL(`../../design/face-template/${file}`, import.meta.url));
    if (file.endsWith(".psd")) {
      assert.equal(bytes.toString("ascii", 0, 4), "8BPS");
      assert.equal(bytes.readUInt32BE(14), heightPx);
      assert.equal(bytes.readUInt32BE(18), widthPx);
      // Skip the color-mode data and image resources to reach the layer and mask section.
      const resources = 30 + bytes.readUInt32BE(26);
      const layers = resources + 4 + bytes.readUInt32BE(resources);
      assert.ok(bytes.readUInt32BE(layers) > 0 && bytes.readUInt32BE(layers + 4) > 0, "PSD has layer data");
      assert.notEqual(bytes.readInt16BE(layers + 8), 0, "PSD has layers");
    } else if (file.endsWith(".svg")) {
      assert.match(bytes.toString(), new RegExp(`<svg [^>]*width="${widthPx}" height="${heightPx}"`));
    } else {
      assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
      assert.equal(bytes.readUInt32BE(16), widthPx);
      assert.equal(bytes.readUInt32BE(20), heightPx);
    }
  }
});

test("a confirmed designer can open the guidelines in the desk directly", async () => {
  const cookie = await confirmedSignUp();
  const host = "studio.iamreal.tw";
  await studio.setSettings({ STUDIO: { ...VARS.STUDIO, host, site: "iamreal.tw", data: "data.iamreal.tw" } });
  const response = await get("/guidelines", { cookie, host: `https://${host}` });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("X-Robots-Tag"), "noindex");
  const body = await response.text();
  assert.match(body, /<aside[^>]*id="desk-nav"/);
  assert.ok(tagWith(body, ['href="/guidelines"', 'aria-current="page"']));
  assert.ok(tagWith(body, ['id="trial-entry"', 'tabindex="-1"']));
  assert.match(body, /id="text-contrast"/);
  assert.match(body, /href="\/trial#guidelines"/);
});

test("the guidelines can only be indexed with the production settings", async () => {
  const testPage = await get("/guidelines");
  assert.equal(testPage.status, 200);
  assert.equal(testPage.headers.get("X-Robots-Tag"), "noindex");
  assert.match(await testPage.text(), /<meta name="robots" content="noindex">/);

  const production = { ...VARS.STUDIO, host: "studio.iamreal.tw", site: "iamreal.tw", data: "data.iamreal.tw" };
  await studio.setSettings({ STUDIO: production });
  const host = `https://${production.host}`;
  const productionPage = await get("/guidelines", { host });
  assert.equal(productionPage.status, 200);
  assert.equal(productionPage.headers.get("X-Robots-Tag"), null);
  assert.doesNotMatch(await productionPage.text(), /<meta name="robots"/);
});

test("the public examples match the backend card renderer byte for byte", async () => {
  const lily = readFileSync(new URL("../../design/faces/lily.png", import.meta.url));
  const picture = await readPng(lily, 1200, 757);
  const variants = [
    ["none", "light", "none"],
    ["light", "light", "light"],
    ["standard", "light", "standard"],
    ["deep", "light", "deep"],
    ["lily", "dark", "none"],
  ] as const;
  for (const [name, ink, shade] of variants) {
    const face = { name: "lily", sha256: "", listed: { name: "", credit: "", designer: null }, ink, shade };
    // Render the reference first so Miniflare's response body can be read immediately.
    const expected = await cardImagePng({ words: checkWords("alice"), face, over: "none", picture });
    const response = await get(`/guidelines/${name}.png`);
    assert.equal(response.status, 200, name);
    assert.equal(response.headers.get("Content-Type"), "image/png");
    assertSameBytes(await response.arrayBuffer(), expected, name);
    if (name === "lily") assert.deepEqual(tooFaint(contrastsOf(face, picture)), []);
  }
});

describe("signing up and logging in", () => {
  test("sign up, get the email code, log in to the confirmation page, log out", async () => {
    const form = await get("/signup");
    assert.equal(form.status, 200);
    assert.ok(tagWith(await form.text(), ['method="post"', 'action="/signup"']));

    const sent = await post("/signup", { email: " Alice@Example.com ", threads: " @Alice " });
    assert.equal(sent.status, 200);
    assert.match(await sent.text(), /信已寄到 alice@example\.com。/);
    const mails = await studio.mails();
    assert.equal(mails.length, 1);
    const mail = mails[0] as Mail;
    assert.equal(mail.to, "alice@example.com");
    assert.equal(mail.from, VARS.STUDIO.mail_from);
    assert.deepEqual(Object.keys(mail).sort(), ["from", "subject", "text", "to"], "plain text only");
    const code = /驗證碼是 ([0-9]{6})，/.exec(mail.text)![1]!;
    assert.ok(!mail.subject.includes(code), "the code is not in the subject");

    // No account before the code is entered.
    assert.deepEqual((await studio.stored()).accounts, []);

    const login = await post("/login/code", { contact_notice: "shown", ...ALICE, code });
    assert.equal(login.status, 303);
    assert.equal(login.headers.get("Location"), "/");
    const token = tokenOf(login);

    const home = await get("/", { cookie: token });
    assert.equal(home.status, 200);
    const page = await home.text();
    assert.match(page, /<h1>等待確認<\/h1>/);
    assert.match(page, /Threads 帳號 @alice/);
    registrationCode(page);
    const [{ designer, ...account }] = (await studio.stored()).accounts as [Record<string, unknown>];
    assert.deepEqual(account, { email: "alice@example.com", name: "", link: "", threads: "alice", pending_threads: null, threads_revision: 0, threads_confirmed: null, state: "approved", created: time.getTime(), told: 0, contact_notice_shown: 1 });
    // The designer number (#919): made at random with the account, and nothing of the email is in it.
    assert.match(String(designer), /^ds-[a-z0-9]{8}$/);

    const out = await post("/logout", {}, { cookie: token });
    assert.equal(out.status, 303);
    assert.equal(out.headers.get("Location"), "/login");
    assert.equal(out.headers.get("Set-Cookie"), "__Host-studio-session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax");
    const after = await get("/", { cookie: token });
    assert.equal(after.status, 303, "the cookie logs in no more, though a copy of it is sent");
    assert.equal(after.headers.get("Location"), "/login");
  });

  test("log in again with a new code; the account is as it was signed up", async () => {
    await signUp();
    const made = (await studio.stored()).accounts;
    const token = tokenOf(await post("/login/code", { email: ALICE.email, code: await askCode() }));
    assert.match(await (await get("/", { cookie: token })).text(), /Threads 帳號 @alice/);
    assert.deepEqual((await studio.stored()).accounts, made, "the designer number with it");
  });

  test("each account has a designer number of its own; so do the accounts that were made before there were any", async () => {
    await signUp();
    await signUp({ email: "bob@example.com", threads: "bob" });
    const designers = async (): Promise<string[]> => (await studio.stored()).accounts.map((a) => String(a.designer));
    assert.equal(new Set(await designers()).size, 2);
    await studio.beforeDesigners();
    const given = await designers();
    assert.ok(given.every((a) => /^ds-[a-z0-9]{8}$/.test(a)) && new Set(given).size === 2, given.join(" "));
  });

  test("signing up again with a registered email changes nothing of the account, and logs in to it", async () => {
    await signUp();
    assert.equal((await post("/signup", { email: ALICE.email, threads: "mallory" })).status, 200);
    assert.ok(!JSON.stringify(await studio.stored()).includes("mallory"), "what the form said is not kept, not even with the code");
    const token = tokenOf(await post("/login/code", { email: ALICE.email, code: await mailedCode() }));
    const page = await (await get("/", { cookie: token })).text();
    assert.ok(!page.includes("mallory"));
    assert.equal((await studio.stored()).accounts.length, 1);
  });

  test("the invalid Threads field is escaped when shown again", async () => {
    const page = await (await post("/signup", { ...ALICE, threads: '<script>"' })).text();
    assert.match(page, /value="&lt;script&gt;(?:&#34;|&quot;)"/);
    assert.ok(!page.includes("<script"));
  });

  test("an account without a proof is refused before mail, but a normalized duplicate can wait", async () => {
    const unqualified = await post("/signup", { ...ALICE, threads: "no_proof" });
    assert.equal(unqualified.status, 400);
    assert.match(await unqualified.text(), /請先辦一張列著這個 Threads 帳號的島民證明/);
    assert.deepEqual(await studio.mails(), []);
    await signUp();
    const duplicate = { email: "bob@example.com", threads: " @ALICE " };
    assert.equal((await post("/signup", duplicate)).status, 200);
    const result = await post("/login/code", { contact_notice: "shown", ...duplicate, code: await mailedCode() });
    assert.equal(result.status, 303);
    assert.match(await (await get("/", { cookie: tokenOf(result) })).text(), /Threads 帳號 @alice/);
  });

  test("a form that is not filled in right is shown again with what is wrong, and nothing is mailed", async () => {
    const cases: [Record<string, string>, string][] = [
      [{ ...ALICE, email: "alice" }, "請輸入有效的 Email。"],
      [{ ...ALICE, email: "alice@example" }, "請輸入有效的 Email。"],
      [{ ...ALICE, email: "alice@example.com\r\nBcc: bob@example.com" }, "請輸入有效的 Email。"],
      ...["", "字", "x".repeat(31), "https://www.threads.com/@alice", "a\nb"].map((threads): [Record<string, string>, string] =>
        [{ ...ALICE, threads }, "請輸入 Threads 帳號名稱，例如 @alice。"]),
    ];
    for (const [fields, problem] of cases) {
      const res = await post("/signup", fields);
      assert.equal(res.status, 400, JSON.stringify(fields));
      assert.ok(saysEntryProblem(await res.text(), problem), JSON.stringify(fields));
    }
    const res = await post("/login", { email: "not an email" });
    assert.equal(res.status, 400);
    assert.ok((await res.text()).includes("請輸入有效的 Email。"));
    assert.equal((await studio.fetch("/signup", { method: "POST", headers: { "Sec-Fetch-Site": "same-origin", "Content-Type": "text/plain" }, body: "email=alice@example.com" })).status, 400);
    assert.equal((await post("/signup", { ...ALICE, threads: "x".repeat(5000) })).status, 400, "a form too large to read");
    assert.deepEqual(await studio.mails(), []);
    assert.deepEqual((await studio.stored()).codes, []);
  });
});

describe("a code", () => {
  test("a wrong code is refused, and the right one still logs in after it", async () => {
    await signUp();
    const code = await askCode();
    const wrong = await post("/login/code", { email: ALICE.email, code: wrongCodeFor(code) });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.headers.get("Set-Cookie"), null);
    assert.ok((await wrong.text()).includes("驗證碼不正確或已經過期，請按「重新寄送驗證碼」。"));
    assert.equal((await post("/login/code", { email: ALICE.email, code })).status, 303);
  });

  test("a code that ran out is refused: valid at 10 minutes less a millisecond, not at 10 minutes", async () => {
    await signUp();
    const first = await askCode();
    await later(10 * 60_000 - 1);
    assert.equal((await post("/login/code", { email: ALICE.email, code: first })).status, 303);
    const second = await askCode();
    await later(10 * 60_000);
    assert.equal((await post("/login/code", { email: ALICE.email, code: second })).status, 400);
  });

  test("a code that was used is refused", async () => {
    await signUp();
    const code = await askCode();
    assert.equal((await post("/login/code", { email: ALICE.email, code })).status, 303);
    assert.equal((await post("/login/code", { email: ALICE.email, code })).status, 400);
  });

  test("five wrong tries and the code is gone: the right one is refused then", async () => {
    await signUp();
    const code = await askCode();
    for (let i = 0; i < 5; i++) assert.equal((await post("/login/code", { email: ALICE.email, code: wrongCodeFor(code) })).status, 400);
    assert.equal((await post("/login/code", { email: ALICE.email, code })).status, 400);
    assert.deepEqual((await studio.stored()).codes, []);
  });

  test("four wrong tries, and the right one still logs in", async () => {
    await signUp();
    const code = await askCode();
    for (let i = 0; i < 4; i++) assert.equal((await post("/login/code", { email: ALICE.email, code: wrongCodeFor(code) })).status, 400);
    assert.equal((await post("/login/code", { email: ALICE.email, code })).status, 303);
  });

  test("what is not six digits is refused and is no try", async () => {
    await signUp();
    const code = await askCode();
    for (const typed of ["", "12345", "1234567", "abcdef", `${code}x`, `x${code}`]) assert.equal((await post("/login/code", { email: ALICE.email, code: typed })).status, 400, JSON.stringify(typed));
    for (let i = 0; i < 6; i++) assert.equal((await post("/login/code", { email: ALICE.email, code: "12 456" })).status, 400);
    assert.equal((await post("/login/code", { email: ALICE.email, code })).status, 303);
  });

  test("sent at once: a code logs in once, and wrong tries are each counted", async () => {
    await signUp();
    const code = await askCode();
    const both = await Promise.all([0, 1, 2, 3].map(() => post("/login/code", { email: ALICE.email, code })));
    assert.deepEqual(both.map((r) => r.status).sort(), [303, 400, 400, 400], "the same code sent four times at once");
    const next = await askCode();
    const wrong = await Promise.all(Array.from({ length: 8 }, () => post("/login/code", { email: ALICE.email, code: wrongCodeFor(next) })));
    assert.ok(wrong.every((r) => r.status === 400));
    assert.equal((await post("/login/code", { email: ALICE.email, code: next })).status, 400, "eight wrong tries at once are more than five");
  });

  test("the codes are not one code: six asked for are not all the same", async () => {
    await signUp();
    const codes: string[] = [];
    for (let i = 0; i < 6; i++) {
      codes.push(await askCode());
      await later(24 * 3_600_000);
    }
    assert.ok(codes.every((c) => /^[0-9]{6}$/.test(c)));
    assert.ok(new Set(codes).size > 1, codes.join(" "));
  });

  test("a mail that fails takes away its own code and no other", async () => {
    await signUp();
    await signUp({ email: "bob@example.com", threads: "bob" });
    const code = await askCode();
    await studio.failMail(true);
    assert.equal((await post("/login", { email: "bob@example.com" })).status, 503, "another email's mail of a code fails");
    await studio.failMail(false);
    assert.deepEqual((await studio.stored()).codes.map((c) => c.email), [ALICE.email], "the code whose mail failed is gone, the other is kept");
    assert.equal((await post("/login/code", { email: ALICE.email, code })).status, 303);
  });

  test("a new code takes the place of the one before", async () => {
    await signUp();
    const first = await askCode();
    const second = await askCode();
    if (first !== second) assert.equal((await post("/login/code", { email: ALICE.email, code: first })).status, 400);
    assert.equal((await post("/login/code", { email: ALICE.email, code: second })).status, 303);
  });

  test("one email's code logs in no other email", async () => {
    await signUp();
    await signUp({ email: "bob@example.com", threads: "bob" });
    const code = await askCode(ALICE.email);
    assert.equal((await post("/login/code", { email: "bob@example.com", code })).status, 400);
  });

  test("only hashes of the code and of the session's token are stored", async () => {
    assert.equal((await post("/signup", ALICE)).status, 200);
    const code = await mailedCode();
    const withCode = JSON.stringify(await studio.stored());
    assert.ok(!withCode.includes(code), "the code is not in what is stored");
    assert.match(String((await studio.stored()).codes[0]!.hash), /^[0-9a-f]{64}$/);
    const token = tokenOf(await post("/login/code", { contact_notice: "shown", ...ALICE, code }));
    const stored = await studio.stored();
    assert.ok(!JSON.stringify(stored).includes(token), "the token is not in what is stored");
    assert.equal(stored.sessions.length, 1);
    assert.match(String(stored.sessions[0]!.hash), /^[0-9a-f]{64}$/);
    assert.equal(stored.sessions[0]!.expires, time.getTime() + 30 * 24 * 3_600_000);
    assert.ok(!studio.logLines().some((l) => l.includes(code) || l.includes(token) || l.includes(ALICE.email)), "nothing of them in the live log");
  });
});

describe("an email with an account and one without", () => {
  /** Everything of a response a client can see. */
  const seen = async (res: Response): Promise<string> => JSON.stringify([res.status, [...res.headers].sort(), await res.text()]);

  test("asking for a code answers the same, byte for byte", async () => {
    await signUp();
    const registered = await seen(await post("/login", { email: ALICE.email }));
    const [code] = await studio.mails();
    await studio.empty();
    const unregistered = await seen(await post("/login", { email: ALICE.email }));
    const [notice] = await studio.mails();
    assert.equal(unregistered, registered);
    // A mail goes to both, so that the time it takes and what is shown when it cannot be sent are the same too.
    assert.match(code!.text, /驗證碼是 [0-9]{6}，/);
    assert.equal(notice!.to, ALICE.email);
    assert.ok(!/[0-9]{6}/.test(notice!.text), "the mail to an email with no account has no code");
    assert.match(notice!.text, /還沒有註冊/);
    assert.deepEqual((await studio.stored()).codes, [], "and no code is kept for it");
  });

  test("signing up answers the same, byte for byte", async () => {
    const fresh = await seen(await post("/signup", ALICE));
    assert.equal((await post("/login/code", { contact_notice: "shown", ...ALICE, code: await mailedCode() })).status, 303);
    const again = await seen(await post("/signup", ALICE));
    assert.equal(again, fresh);
    assert.equal((await studio.mails()).length, 1);
  });

  test("a wrong code answers the same, byte for byte, from the first try to the sixth", async () => {
    await signUp();
    const code = await askCode();
    const registered: string[] = [];
    for (let i = 0; i < 6; i++) registered.push(await seen(await post("/login/code", { email: ALICE.email, code: wrongCodeFor(code) })));
    await studio.empty();
    await post("/login", { email: ALICE.email });
    const unregistered: string[] = [];
    for (let i = 0; i < 6; i++) unregistered.push(await seen(await post("/login/code", { email: ALICE.email, code: wrongCodeFor(code) })));
    assert.deepEqual(unregistered, registered);
  });

  test("a mail that cannot be sent answers the same, byte for byte", async () => {
    await signUp();
    await studio.failMail(true);
    const registered = await post("/login", { email: ALICE.email });
    assert.equal(registered.status, 503);
    const a = await seen(registered);
    assert.ok(a.includes("現在寄不出驗證碼，請稍後再試。"));
    await studio.failMail(false);
    await studio.empty();
    await studio.failMail(true);
    assert.equal(await seen(await post("/login", { email: ALICE.email })), a);
  });

  test("重新寄送驗證碼 after the sign-up form sends the form again: a new code, and the account is what the form said", async () => {
    const first = await post("/signup", ALICE);
    assert.deepEqual(hiddenFieldsOf(await first.text(), ['action="/signup"', 'class="again"']).slice(0, 2), [["email", "alice@example.com"], ["threads", "alice"]]);
    const code = await mailedCode();
    assert.equal((await post("/signup", ALICE)).status, 200);
    const next = await mailedCode();
    if (code !== next) assert.equal((await post("/login/code", { email: ALICE.email, code })).status, 400, "the earlier code is no good");
    const token = tokenOf(await post("/login/code", { contact_notice: "shown", ...ALICE, code: next }));
    assert.match(await (await get("/", { cookie: token })).text(), /Threads 帳號 @alice/);
  });

  test("a wrong code after the sign-up form: the page still carries the form for 重新寄送驗證碼", async () => {
    await post("/signup", ALICE);
    const code = await mailedCode();
    const wrong = await post("/login/code", { contact_notice: "shown", ...ALICE, code: wrongCodeFor(code) });
    assert.equal(wrong.status, 400);
    assert.deepEqual(hiddenFieldsOf(await wrong.text(), ['action="/signup"', 'class="again"']).slice(0, 2), [["email", "alice@example.com"], ["threads", "alice"]]);
  });

  test("a code of a sign-up another sent, typed on the page that came of the login form, makes no account", async () => {
    // The owner of the email asks to log in first, and has that page open; then another signs up with the email.
    assert.equal((await post("/login", { email: ALICE.email })).status, 200);
    await studio.mails();
    assert.equal((await post("/signup", { email: ALICE.email, threads: "mallory" })).status, 200);
    const res = await post("/login/code", { email: ALICE.email, code: await mailedCode() });
    assert.equal(res.status, 400);
    assert.equal(res.headers.get("Set-Cookie"), null);
    assert.deepEqual((await studio.stored()).accounts, []);
    // Nor from a page of another sign-up form: the account is of the form its page came of.
    assert.equal((await post("/signup", { email: ALICE.email, threads: "mallory" })).status, 200);
    assert.equal((await post("/login/code", { contact_notice: "shown", ...ALICE, code: await mailedCode() })).status, 400);
    assert.deepEqual((await studio.stored()).accounts, []);
  });

  test("a sign-up another sent with this email is gone when its owner asks to log in: nobody is signed up under what another typed", async () => {
    assert.equal((await post("/signup", { email: ALICE.email, threads: "mallory" })).status, 200);
    const mallorys = await mailedCode();
    assert.equal((await post("/login", { email: ALICE.email })).status, 200);
    const [mail] = await studio.mails();
    assert.match(mail!.text, /還沒有註冊/);
    assert.equal((await post("/login/code", { email: ALICE.email, code: mallorys })).status, 400);
    const stored = await studio.stored();
    assert.deepEqual(stored.accounts, []);
    assert.ok(!JSON.stringify(stored).includes("mallory"));
  });

  test("after its 10 minutes a sign-up that waited is gone: the login form mails that the email is not registered", async () => {
    assert.equal((await post("/signup", ALICE)).status, 200);
    await studio.mails();
    await later(10 * 60_000);
    assert.equal((await post("/login", { email: ALICE.email })).status, 200);
    const [mail] = await studio.mails();
    assert.match(mail!.text, /還沒有註冊/);
    assert.ok(!JSON.stringify(await studio.stored()).includes("Alice"), "nothing of the form is kept");
  });

  test("the code of an email with no account logs nobody in: no account is made by the login form", async () => {
    await post("/login", { email: ALICE.email });
    for (const code of ["000000", "123456"]) assert.equal((await post("/login/code", { email: ALICE.email, code })).status, 400);
    assert.deepEqual((await studio.stored()).accounts, []);
  });
});

describe("a mail that cannot be sent", () => {
  test("the designer is told, the code is dropped, and the live log says why with no address", async () => {
    await studio.failMail(true);
    const res = await post("/signup", ALICE);
    assert.equal(res.status, 503);
    const page = await res.text();
    assert.ok(saysEntryProblem(page, "現在寄不出驗證碼，請稍後再試。"));
    assert.ok(page.includes('value="alice@example.com"'), "the form keeps what was typed");
    assert.deepEqual((await studio.stored()).codes, []);
    const line = studio.logLines().filter((l) => l.includes("mail_not_sent")).at(-1);
    assert.equal(line, JSON.stringify({ event: "mail_not_sent", mail: "code", error: "E_DELIVERY_FAILED" }));
  });
});

describe("a session", () => {
  test("a designer changes email with a code sent to the new address", async () => {
    const cookie = await confirmedSignUp();
    const before = (await studio.stored()).accounts[0]!.designer;
    const other = await confirmedSignUp({ email: "bob@example.com", threads: "bob" });
    const email = "alice.new@example.com";
    assert.match(await (await get("/", { cookie })).text(), /href="\/account"/);
    const account = await get("/account", { cookie });
    assert.equal(account.status, 200);
    assert.match(await account.text(), /alice@example.com[\s\S]+@alice/);
    const taken = await post("/account/email", { email: "bob@example.com" }, { cookie });
    assert.equal(taken.status, 200);
    const takenPage = (await taken.text()).replaceAll("bob@example.com", email);
    assert.deepEqual(await studio.mails(), []);
    const available = await post("/account/email", { email }, { cookie });
    assert.equal(available.status, 200);
    assert.equal(takenPage, await available.text());
    const [sent] = await studio.mails();
    assert.equal(sent?.to, email);
    const code = /驗證碼是 ([0-9]{6})，/.exec(sent?.text ?? "")![1]!;
    assert.equal((await post("/login/code", { email, code })).status, 400, "a change code cannot log in");
    assert.equal((await post("/account/email/code", { email, code }, { cookie: other })).status, 400);
    assert.equal((await post("/account/email/code", { email, code: wrongCodeFor(code) }, { cookie })).status, 400);
    assert.match(await (await get("/account", { cookie })).text(), /alice@example.com/);
    assert.equal((await post("/account/email/code", { email, code }, { cookie })).status, 303);
    const [notice] = await studio.mails();
    assert.equal(notice?.to, ALICE.email);
    assert.ok(!(notice?.text ?? "").includes(email), "the previous address does not receive the new one");
    const changed = (await studio.stored()).accounts.find((row) => row.email === email);
    assert.equal(changed?.designer, before);
    assert.equal(changed?.threads, "alice");
    assert.equal((await post("/login/code", { email, code: await askCode(email) })).status, 303);
    IP = `198.51.100.${tests}`; // Another network: this one has asked for its day's mails (CODES_PER_NETWORK_PER_DAY).
    assert.equal((await post("/login", { email: ALICE.email })).status, 200);
    assert.doesNotMatch((await studio.mails())[0]!.text, /驗證碼是/);
  });

  test("account deletion requires confirmation, ends all sessions, and blocks the email", async () => {
    const other = await confirmedSignUp({ email: "bob@example.com", threads: "bob" });
    assert.equal((await post("/account/email", { email: ALICE.email }, { cookie: other })).status, 200);
    await studio.mails();
    const cookie = await confirmedSignUp();
    const second = tokenOf(await post("/login/code", { email: ALICE.email, code: await askCode() }));
    assert.equal((await post("/account/delete", {}, { cookie })).status, 400);
    await studio.setBackEnd("throws");
    try {
      const failed = await post("/account/delete", { confirm: "yes" }, { cookie });
      assert.equal(failed.status, 503, "the back end could not stop the account's faces: nothing is deleted (#1691)");
      assert.ok((await failed.text()).includes(ACCOUNT_PROBLEMS.unconfirmed));
    } finally {
      await studio.setBackEnd(null);
    }
    assert.ok((await studio.stored()).accounts.some(({ email }) => email === ALICE.email));
    assert.equal((await post("/account/email", { email: "alice.new@example.com" }, { cookie })).status, 200);
    await studio.mails();
    assert.equal((await get("/account", { cookie })).status, 200);
    assert.equal((await post("/account/delete", { confirm: "yes" }, { cookie })).status, 303);
    assert.equal((await get("/account", { cookie })).headers.get("Location"), "/login");
    assert.equal((await get("/account", { cookie: second })).headers.get("Location"), "/login");
    const kept = await studio.stored();
    assert.deepEqual(kept.accounts.map(({ email }) => email), ["bob@example.com"]);
    assert.deepEqual(kept.sessions.map(({ email }) => email), ["bob@example.com"]);
    assert.deepEqual([kept.codes, kept.email_changes], [[], []], "including other requests that held Alice's email");
    assert.equal(kept.disabled.length, 1);
    IP = `198.51.100.${tests}`; // Another network: this one has asked for its day's mails (CODES_PER_NETWORK_PER_DAY).
    assert.equal((await post("/signup", ALICE)).status, 200);
    assert.match((await studio.mails())[0]!.text, /無法再註冊/);
  });

  test("without a cookie, with a made-up one, with one of a wrong form: to the login page", async () => {
    await signUp();
    for (const cookie of [null, "A".repeat(43), "x", "", `${"A".repeat(43)}; other=1`]) {
      const res = await get("/", { cookie });
      assert.equal(res.status, 303, String(cookie));
      assert.equal(res.headers.get("Location"), "/login");
    }
  });

  test("each cookie is its own account's: another's shows the other's account, and logging out ends one session only", async () => {
    const alice = await confirmedSignUp();
    const bob = await confirmedSignUp({ email: "bob@example.com", threads: "bob" });
    assert.notEqual(alice, bob);
    const alicePage = await (await get("/account", { cookie: alice })).text();
    assert.ok(alicePage.includes("alice@example.com") && !alicePage.includes("bob@example.com"));
    const bobPage = await (await get("/account", { cookie: bob })).text();
    assert.ok(bobPage.includes("bob@example.com") && !bobPage.includes("alice@example.com"));
    await post("/logout", {}, { cookie: alice });
    assert.equal((await get("/", { cookie: alice })).status, 303);
    assert.equal((await get("/", { cookie: bob })).status, 200);
  });

  test("lasts 30 days: there at 30 days less a millisecond, gone at 30 days", async () => {
    const token = await signUp();
    await later(30 * 24 * 3_600_000 - 1);
    assert.equal((await get("/", { cookie: token })).status, 200);
    await later(1);
    assert.equal((await get("/", { cookie: token })).status, 303);
  });

  test("logging out without a session is no error", async () => {
    const res = await post("/logout", {});
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("Location"), "/login");
  });
});

describe("a request another site sent", () => {
  const OTHER = "https://evil.example";
  /** The ways a browser says a form is not the studio's own, and a request with neither header. */
  const FROM_ELSEWHERE: Record<string, string | undefined>[] = [
    { "Sec-Fetch-Site": "cross-site", Origin: OTHER },
    { "Sec-Fetch-Site": "same-site", Origin: "https://test.iamreal.tw" },
    { "Sec-Fetch-Site": "none", Origin: undefined },
    { "Sec-Fetch-Site": "same-origin", Origin: OTHER },
    { "Sec-Fetch-Site": "same-origin", Origin: "null" },
    { "Sec-Fetch-Site": undefined, Origin: OTHER },
    { "Sec-Fetch-Site": undefined, Origin: undefined },
  ];
  const send = (path: string, fields: Record<string, string>, said: Record<string, string | undefined>, cookie?: string): Promise<Response> =>
    studio.fetch(path, {
      method: "POST",
      headers: { "CF-Connecting-IP": IP, "Content-Type": "application/x-www-form-urlencoded", ...(cookie !== undefined && { Cookie: `${COOKIE}=${cookie}` }), ...(Object.fromEntries(Object.entries(said).filter(([, v]) => v !== undefined)) as Record<string, string>) },
      body: new URLSearchParams(fields).toString(),
    });

  test("is refused on every route that changes something, and changes nothing", async () => {
    const token = await confirmedSignUp();
    const code = await askCode();
    for (const said of FROM_ELSEWHERE) {
      const name = JSON.stringify(said);
      assert.equal((await send("/signup", { email: "bob@example.com", threads: "bob" }, said)).status, 403, name);
      assert.equal((await send("/login", { email: ALICE.email }, said)).status, 403, name);
      assert.equal((await send("/login/code", { email: ALICE.email, code }, said)).status, 403, name);
      assert.equal((await send("/threads", { threads: "bob" }, said, token)).status, 403, name);
      assert.equal((await send("/threads/change", { threads: "bob" }, said, token)).status, 403, name);
      assert.equal((await send("/logout", {}, said, token)).status, 403, name);
    }
    assert.deepEqual(await studio.mails(), [], "no mail was sent");
    assert.equal((await get("/", { cookie: token })).status, 200, "the session was not ended");
    assert.equal((await post("/login/code", { email: ALICE.email, code })).status, 303, "the code was not tried");
  });

  test("with one of the two headers, and it the studio's own, is taken", async () => {
    assert.equal((await send("/login", { email: ALICE.email }, { "Sec-Fetch-Site": "same-origin", Origin: undefined })).status, 200);
    assert.equal((await send("/login", { email: ALICE.email }, { "Sec-Fetch-Site": undefined, Origin: ORIGIN })).status, 200);
  });
});

test("the trial is public, with local pictures only, no forms or connections, and no session", async () => {
  for (const path of ["/guidelines", "/login", "/signup"]) {
    assert.match(await (await get(path)).text(), /href="\/trial#/, path);
  }
  const response = await get("/trial");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Set-Cookie"), null);
  assert.equal(response.headers.get("Content-Security-Policy"),
    "default-src 'none'; style-src 'self'; img-src blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; script-src 'self'; connect-src 'none'; worker-src blob:");
  const html = await response.text();
  assert.doesNotMatch(html, /<form|<style|\sstyle=|\son[a-z]+=|通過/);
  assert.deepEqual([...html.matchAll(/<script[^>]*>/g)].map(m => m[0]), ['<script src="/trial.js" defer>']);
  for (const path of ["/trial.js", "/trial.css"]) assert.equal((await get(path)).status, 200);
  assert.equal((await post("/trial", {})).status, 404);
  assert.deepEqual((await studio.stored()).accounts, []);
});
