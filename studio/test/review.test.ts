// The review pages (issue #768; ADR-0043, "審核頁"): approving sign-ups,
// disabling accounts and reviewing works (#770), through the Worker's HTTP in the local workerd
// (test/harness.ts), under /admin/ on the studio's domain. The JWTs are
// signed with a key the test makes, which the test build is told to trust in
// place of the team domain's (worker/test/access.ts): the same tool the back
// end's admin is tested with, as the check of the JWT is the same file.
//
// Every route of the review pages' table (src/review/routes.ts,
// REVIEW_ROUTES) is listed here, ROUTES, and each is refused without a
// maintainer's valid JWT, with a service token's, from another site when it
// changes something, and on every other domain. A route added to the table
// and not here fails the first test.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { ADMIN, type SigningKey, accessJwt, certsOf, maintainerClaims, serviceTokenClaims, signingKey } from "../../worker/test/access.ts";
import { darkPicture } from "../../worker/test/face-pictures.ts";
import { copySection } from "../../worker/test/copy.ts";
import { REVIEW_ROUTES } from "../src/review/routes.ts";
import { type Mail, ORIGIN, type TestStudio, VARS, startStudio } from "./harness.ts";
import { workInReview } from "./work-forms.ts";

/** Every route of the review pages, as `<method> <path>`: the table of src/review/routes.ts, written out again. */
const ROUTES = ["GET /admin/", "GET /admin/admin.css", "GET /admin/designers", "POST /admin/signups/approve", "POST /admin/signups/reject", "POST /admin/designers/disable", "GET /admin/works", "GET /admin/works/:work", "GET /admin/works/:work/picture.png", "GET /admin/works/:work/short.png", "GET /admin/works/:work/long.png", "GET /admin/works/:work/thumbnail.png", "POST /admin/works/:work/approve", "POST /admin/works/:work/list", "POST /admin/works/:work/return"];
/** What each answers a maintainer, when what it is asked for is there. */
const ANSWERED: Readonly<Record<string, number>> = Object.fromEntries(ROUTES.map((route) => [route, route.startsWith("POST") ? 303 : 200]));

/** The review pages' setting the tests lay over the environment's: an Access application of their own, of the admin's team and not of its AUD. */
const REVIEW = { team_domain: ADMIN.team_domain, aud: "ab".repeat(32), notify_to: "maintainer@example.com" };

const CSP = "default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const COOKIE = "__Host-studio-session";
const DAY = 24 * 3_600_000;
/** 2026-12-01 03:04:05.678 UTC. */
const START = new Date(Date.UTC(2026, 11, 1, 3, 4, 5, 678));

let studio: TestStudio;
let key: SigningKey;
let tests = 0;
let time = START;
let IP = "203.0.113.0";
let picture: Uint8Array;
/** The ID of the work in review the routes of one are asked for; of none until a test makes it. */
const NO_WORK = "0".repeat(32);
let work = NO_WORK;

before(async () => {
  picture = await darkPicture();
  studio = await startStudio({ rateLimits: { RATE_STUDIO: 100000, RATE_STUDIO_CODES: 100000 } });
  key = await signingKey("test-key-1");
});
after(() => studio.close());

beforeEach(async () => {
  tests++;
  work = NO_WORK;
  IP = `203.0.113.${tests}`;
  // 40 days of each test's own: the keys kept from the one before are more than an hour old, and no test's sign-ups run out in another's.
  time = new Date(START.getTime() + tests * 40 * DAY);
  await studio.setClock(time);
  await studio.setSettings({ REVIEW });
  await studio.setAccessCerts(certsOf(key));
  await studio.failMail(false);
  await studio.empty();
  await studio.mails();
  await studio.accessCertsAsked();
});

async function later(ms: number): Promise<void> {
  time = new Date(time.getTime() + ms);
  await studio.setClock(time);
}

/** A maintainer's claims at the test's time, of the review pages' application. */
const claims = (): Record<string, unknown> => ({ ...maintainerClaims(time), aud: [REVIEW.aud] });
const maintainer = (): Promise<string> => accessJwt(key, claims());
const serviceToken = (): Promise<string> => accessJwt(key, { ...serviceTokenClaims(time), aud: [REVIEW.aud] });

/** A request to a review page, with a maintainer's JWT unless `jwt` is given (null for none), sent the way the pages' own form sends one. */
async function ask(path: string, init: { method?: string; jwt?: string | null; headers?: Record<string, string>; body?: string; host?: string } = {}): Promise<Response> {
  const jwt = init.jwt === undefined ? await maintainer() : init.jwt;
  const method = init.method ?? "GET";
  const host = init.host ?? ORIGIN;
  return studio.fetch(`${host}${path}`, {
    method,
    headers: { ...(jwt !== null && { "Cf-Access-Jwt-Assertion": jwt }), ...(method === "POST" && { "Content-Type": "application/x-www-form-urlencoded", "Sec-Fetch-Site": "same-origin", Origin: host }), ...init.headers },
    ...(init.body !== undefined && { body: init.body }),
  });
}

const ALICE = { email: "alice@example.com", name: "Alice", link: "@alice" };
const BOB = { email: "bob@example.com", name: "Bob", link: "https://example.com/bob" };

/** A form sent the way the studio's own page sends one, by a designer. */
const post = (path: string, fields: Record<string, string>, cookie?: string): Promise<Response> =>
  studio.fetch(`${ORIGIN}${path}`, {
    method: "POST",
    headers: { "CF-Connecting-IP": IP, "Content-Type": "application/x-www-form-urlencoded", "Sec-Fetch-Site": "same-origin", Origin: ORIGIN, ...(cookie !== undefined && { Cookie: `${COOKIE}=${cookie}` }) },
    body: new URLSearchParams(fields).toString(),
  });
const home = (cookie: string): Promise<Response> => studio.fetch(`${ORIGIN}/`, { headers: { "CF-Connecting-IP": IP, Cookie: `${COOKIE}=${cookie}` } });

const codeIn = (mail: Mail | undefined): string => /驗證碼是 ([0-9]{6})，/.exec(mail?.text ?? "")?.[1] ?? "";

/** Signs up `who` and logs in with the mailed code; the session's token. */
async function signUp(who = ALICE): Promise<string> {
  assert.equal((await post("/signup", who)).status, 200);
  const res = await post("/login/code", { ...who, code: codeIn((await studio.mails())[0]) });
  assert.equal(res.status, 303, await res.text());
  return /^__Host-studio-session=([A-Za-z0-9_-]{43});/.exec(res.headers.get("Set-Cookie") ?? "")![1]!;
}

const form = (fields: Record<string, string>): string => new URLSearchParams(fields).toString();
const approve = (email: string): Promise<Response> => ask("/admin/signups/approve", { method: "POST", body: form({ email }) });
const reject = (email: string): Promise<Response> => ask("/admin/signups/reject", { method: "POST", body: form({ email }) });
const disable = (email: string): Promise<Response> => ask("/admin/designers/disable", { method: "POST", body: form({ email, confirm: "yes" }) });

const methodOf = (route: string): string => route.slice(0, route.indexOf(" "));
const pathOf = (route: string): string => route.slice(route.indexOf(" ") + 1).replace(":work", work);
/** The body a route that changes something is sent, to do what it does to ALICE. */
const BODIES: Readonly<Record<string, string>> = {
  "POST /admin/signups/approve": form({ email: ALICE.email }),
  "POST /admin/signups/reject": form({ email: ALICE.email }),
  "POST /admin/designers/disable": form({ email: ALICE.email, confirm: "yes" }),
  // A work that was uploaded, saved and submitted is at its third revision.
  "POST /admin/works/:work/approve": form({ revision: "3", subject: "plants", code: "" }),
  "POST /admin/works/:work/list": "",
  "POST /admin/works/:work/return": form({ revision: "3", reason: "花太密。" }),
};
/** Puts a work of the designer whose session this is in review. */
async function submit(token: string): Promise<void> {
  work = await workInReview(studio, picture, { "CF-Connecting-IP": IP, "Sec-Fetch-Site": "same-origin", Origin: ORIGIN, Cookie: `${COOKIE}=${token}` });
}
/** Makes ALICE's account one that `route` does what it does to: waiting; approved for the route that disables; with a work in review for the ones of works, or an approved one for the route that asks for it to be listed. */
async function readyFor(route: string): Promise<void> {
  await studio.empty();
  await studio.mails();
  const token = await signUp();
  if (route === "POST /admin/designers/disable" || route.includes("/works")) assert.equal((await approve(ALICE.email)).status, 303);
  if (route.includes("/works")) await submit(token);
  // The route that asks the back end again: of a work it did not answer for.
  if (route === "POST /admin/works/:work/list") {
    await studio.setBackEnd("throws");
    assert.equal((await ask(`/admin/works/${work}/approve`, { method: "POST", body: BODIES["POST /admin/works/:work/approve"]! })).status, 502);
    await studio.setBackEnd(null);
  }
  await studio.mails();
}

test("the review pages' table of routes is the one this test goes through, and every route is the maintainers' only", () => {
  assert.deepEqual(REVIEW_ROUTES.map((r) => `${r.method} ${r.path}`), ROUTES);
  for (const r of REVIEW_ROUTES) {
    assert.equal(r.changes, r.method === "POST", `${r.method} ${r.path}: a route changes something if and only if it is a POST`);
    assert.deepEqual(r.who, ["maintainer"], `${r.method} ${r.path}: no route is the AI's`);
  }
  assert.deepEqual(Object.keys(ANSWERED), ROUTES);
  assert.deepEqual(Object.keys(BODIES), ROUTES.filter((r) => methodOf(r) === "POST"));
});

describe("every route answers a maintainer", () => {
  for (const route of ROUTES) {
    test(`${route}: ${ANSWERED[route]}, with the studio's headers and no cookie`, async () => {
      await readyFor(route);
      const res = await ask(pathOf(route), { method: methodOf(route), ...(BODIES[route] !== undefined && { body: BODIES[route] }) });
      assert.equal(res.status, ANSWERED[route], await res.clone().text());
      assert.equal(res.headers.get("Content-Security-Policy"), CSP);
      assert.equal(res.headers.get("Cache-Control"), "no-store");
      assert.equal(res.headers.get("Referrer-Policy"), "same-origin");
      assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
      assert.equal(res.headers.get("X-Robots-Tag"), "noindex");
      assert.equal(res.headers.get("Set-Cookie"), null);
    });
  }
});

describe("a request without a maintainer's valid JWT is refused, on every route and every other path under /admin/", () => {
  const BAD: readonly [string, () => Promise<string | null>][] = [
    ["no JWT", async () => null],
    ["a JWT that is not three parts", async () => "not-a-jwt"],
    ["a signature of another key", async () => accessJwt(await signingKey(key.kid), claims())],
    ["a kid not among the team domain's keys", async () => accessJwt(key, claims(), { alg: "RS256", kid: "made-up" })],
    ["alg none", async () => `${Buffer.from(JSON.stringify({ alg: "none", kid: key.kid })).toString("base64url")}.${(await maintainer()).split(".")[1]}.`],
    ["alg HS256", async () => accessJwt(key, claims(), { alg: "HS256", kid: key.kid })],
    ["the AUD of the back end's admin: a JWT a maintainer sent the admin is not taken here", async () => accessJwt(key, maintainerClaims(time))],
    ["no aud", async () => accessJwt(key, { ...claims(), aud: undefined })],
    ["another iss", async () => accessJwt(key, { ...claims(), iss: "https://another-team.cloudflareaccess.com" })],
    ["expired", async () => accessJwt(key, { ...claims(), exp: Math.floor(time.getTime() / 1000) - 1 })],
    ["not yet valid (nbf)", async () => accessJwt(key, { ...claims(), nbf: Math.floor(time.getTime() / 1000) + 60 })],
    ["no email", async () => accessJwt(key, { ...claims(), email: undefined })],
    ["a maintainer's with a common_name", async () => accessJwt(key, { ...claims(), common_name: "0123456789abcdef0123456789abcdef.access" })],
    ["a service token's of the back end's admin", async () => accessJwt(key, serviceTokenClaims(time))],
  ];
  const paths = [...ROUTES, "GET /admin", "GET /admin/nothing", "GET /admin/signups/approve", "POST /admin/", "DELETE /admin/designers"];
  for (const [what, jwt] of BAD) {
    test(`${what}: 403 for each, and nothing changes`, async () => {
      await signUp();
      const bob = await signUp(BOB);
      assert.equal((await approve(BOB.email)).status, 303);
      await submit(bob);
      await studio.mails();
      const before = await studio.stored();
      for (const route of paths) {
        const body = BODIES[route] ?? (route === "POST /admin/" ? "" : undefined);
        const res = await ask(pathOf(route), { method: methodOf(route), jwt: await jwt(), ...(body !== undefined && { body }) });
        assert.equal(res.status, 403, `${route}: ${res.status}`);
        assert.equal(await res.text(), "forbidden\n");
        assert.equal(res.headers.get("Content-Security-Policy"), CSP);
      }
      assert.deepEqual(await studio.stored(), before);
      assert.deepEqual(await studio.mails(), []);
    });
  }

  test("a service token's valid JWT, of the review pages' own application: 403 on every route, as the AI may ask none, and nothing changes", async () => {
    await signUp();
    const bob = await signUp(BOB);
    assert.equal((await approve(BOB.email)).status, 303);
    await submit(bob);
    await studio.mails();
    const before = await studio.stored();
    for (const route of ROUTES) {
      const res = await ask(pathOf(route), { method: methodOf(route), jwt: await serviceToken(), ...(BODIES[route] !== undefined && { body: BODIES[route] }) });
      assert.equal(res.status, 403, route);
      // As the back end's AI sends a request: from a command line, with neither header a browser adds.
      const bare = await studio.fetch(`${ORIGIN}${pathOf(route)}`, { method: methodOf(route), headers: { "Cf-Access-Jwt-Assertion": await serviceToken(), ...(BODIES[route] !== undefined && { "Content-Type": "application/x-www-form-urlencoded" }) }, ...(BODIES[route] !== undefined && { body: BODIES[route] }) });
      assert.equal(bare.status, 403, route);
    }
    assert.deepEqual(await studio.stored(), before);
    assert.deepEqual(await studio.mails(), []);
  });

  test("a maintainer's JWT in a cookie only, not in Cf-Access-Jwt-Assertion: 403", async () => {
    assert.equal((await ask("/admin/", { jwt: null, headers: { Cookie: `CF_Designerization=${await maintainer()}` } })).status, 403);
  });

  test("a designer's session is no way in: 403 with the cookie of an approved account", async () => {
    const token = await signUp();
    assert.equal((await approve(ALICE.email)).status, 303);
    await submit(token);
    for (const route of ROUTES) {
      const res = await ask(pathOf(route), { method: methodOf(route), jwt: null, headers: { Cookie: `${COOKIE}=${token}` }, ...(BODIES[route] !== undefined && { body: BODIES[route] }) });
      assert.equal(res.status, 403, route);
    }
  });

  test("with a maintainer's JWT, a path under /admin/ that is no route is 404, and so is a route by another method", async () => {
    for (const [method, path] of [["GET", "/admin"], ["GET", "/admin/nothing"], ["GET", "/admin/signups/approve"], ["POST", "/admin/"], ["GET", "/admin/designers/"], ["GET", "/admin/works/"], ["GET", "/admin/works/1"], ["GET", `/admin/works/${NO_WORK}/approve`], ["GET", `/admin/works/${NO_WORK}/whole.png`]] as const) {
      assert.equal((await ask(path, { method, ...(method === "POST" && { body: "" }) })).status, 404, `${method} ${path}`);
    }
  });

  test("the keys are asked of the team domain of the setting, at its certs", async () => {
    assert.equal((await ask("/admin/")).status, 200);
    assert.deepEqual(await studio.accessCertsAsked(), [`${REVIEW.team_domain}/cdn-cgi/access/certs`]);
  });
});

describe("a route that changes something takes only what the review pages themselves sent", () => {
  const SITE = "https://test.iamreal.tw";
  const FROM_ELSEWHERE: readonly [string, Record<string, string>][] = [
    ["Sec-Fetch-Site cross-site", { "Sec-Fetch-Site": "cross-site" }],
    ["Sec-Fetch-Site same-site (another domain of iamreal.tw)", { "Sec-Fetch-Site": "same-site", Origin: SITE }],
    ["Sec-Fetch-Site none", { "Sec-Fetch-Site": "none" }],
    ["Origin of another site", { Origin: "https://evil.example" }],
    ["Origin of the admin", { Origin: `https://${ADMIN.host}` }],
    ["Origin null", { Origin: "null" }],
    ["neither Sec-Fetch-Site nor Origin", {}],
  ];
  const send = async (route: string, headers: Record<string, string>): Promise<Response> =>
    studio.fetch(`${ORIGIN}${pathOf(route)}`, { method: "POST", body: BODIES[route]!, headers: { "Cf-Access-Jwt-Assertion": await maintainer(), "Content-Type": "application/x-www-form-urlencoded", ...headers } });
  for (const route of ROUTES.filter((r) => methodOf(r) === "POST")) {
    test(`${route}: 403 from anywhere else, and nothing changes`, async () => {
      await readyFor(route);
      const before = await studio.stored();
      for (const [what, headers] of FROM_ELSEWHERE) assert.equal((await send(route, headers)).status, 403, what);
      assert.deepEqual(await studio.stored(), before);
      assert.deepEqual(await studio.mails(), []);
    });
    test(`${route}, only one of the two headers, and it is this site's: taken`, async () => {
      for (const headers of [{ "Sec-Fetch-Site": "same-origin" }, { Origin: ORIGIN }] as Record<string, string>[]) {
        await readyFor(route);
        assert.equal((await send(route, headers)).status, 303);
      }
    });
  }
});

describe("the review pages are on the studio's own domain only, and only where they are set", () => {
  test("on any other host every route is 404, with a maintainer's JWT too", async () => {
    for (const host of ["https://test.iamreal.tw", "https://test-app.iamreal.tw", `https://${ADMIN.host}`, "https://studio.iamreal.tw"]) {
      for (const route of ROUTES) {
        const res = await ask(pathOf(route), { host, method: methodOf(route), ...(BODIES[route] !== undefined && { body: BODIES[route] }) });
        assert.equal(res.status, 404, `${route} on ${host}`);
      }
    }
  });

  test("an environment without the setting REVIEW has no review pages: 404 for everything under /admin/, and no mail of new sign-ups", async () => {
    await signUp();
    await studio.mails();
    await studio.setSettings({ REVIEW: null });
    for (const route of [...ROUTES, "GET /admin", "GET /admin/nothing"]) {
      const res = await ask(pathOf(route), { method: methodOf(route), ...(BODIES[route] !== undefined && { body: BODIES[route] }) });
      assert.equal(res.status, 404, route);
    }
    await studio.scheduled();
    assert.deepEqual(await studio.mails(), []);
  });

  test("a setting REVIEW that is not in its form: 500, and the designers' pages are as they were", async () => {
    await studio.setSettings({ REVIEW: { ...REVIEW, aud: "not-an-aud" } });
    assert.equal((await ask("/admin/")).status, 500);
    assert.equal((await studio.fetch(`${ORIGIN}/login`)).status, 200);
  });
});

describe("approving a sign-up", () => {
  test("sign up, see it on the review page, approve: the designer gets a mail, and the account's page waits no more", async () => {
    const token = await signUp();
    assert.match(await (await home(token)).text(), /<h1>等待核准<\/h1>/);
    const list = await (await ask("/admin/")).text();
    assert.match(list, /<p>1 筆註冊等待核准。<\/p>/);
    assert.ok(list.includes("<h2>alice@example.com</h2>") && list.includes("<p>署名：Alice</p>") && list.includes("<p>Threads 帳號或作品集的連結：@alice</p>"), list);
    // The time is Taiwan's: 03:04 UTC is 11:04 there.
    assert.match(list, /<p class="note">\d{4}-\d{2}-\d{2} 11:04 註冊，30 天後刪除<\/p>/);

    const res = await approve(ALICE.email);
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("Location"), "/admin/");
    const mails = await studio.mails();
    assert.equal(mails.length, 1);
    assert.equal(mails[0]!.to, ALICE.email);
    assert.equal(mails[0]!.from, VARS.STUDIO.mail_from);
    assert.equal(mails[0]!.subject, "你的設計師帳號已經核准");
    assert.ok(mails[0]!.text.includes(`${ORIGIN}/login`));

    const page = await (await home(token)).text();
    assert.match(page, /<h1>設計師後台<\/h1>/);
    assert.ok(!page.includes("等待核准"));
    assert.match(await (await ask("/admin/")).text(), /<p>現在沒有等待核准的註冊。<\/p>/);
    const designers = await (await ask("/admin/designers")).text();
    assert.match(designers, /<p>已核准的設計師：1 位。已停用的帳號：0 個。<\/p>/);
    assert.ok(designers.includes("<h2>alice@example.com</h2>"));
  });

  test("approving again, or an email that never signed up, changes nothing and mails nobody", async () => {
    await signUp();
    assert.equal((await approve(ALICE.email)).status, 303);
    await studio.mails();
    for (const email of [ALICE.email, "nobody@example.com"]) {
      const res = await approve(email);
      assert.equal(res.status, 409);
      assert.ok((await res.text()).includes("這個註冊已經不在等待核准的清單裡。"));
    }
    assert.deepEqual(await studio.mails(), []);
    assert.equal((await ask("/admin/signups/approve", { method: "POST", body: "email=not-an-email" })).status, 400);
    assert.equal((await ask("/admin/signups/approve", { method: "POST", body: "" })).status, 400);
  });

  test("when the mail cannot be sent the account is approved all the same, and the page says the mail did not go", async () => {
    const token = await signUp();
    await studio.failMail(true);
    const res = await approve(ALICE.email);
    assert.equal(res.status, 502);
    assert.ok((await res.text()).includes("帳號已經核准，但通知信沒有寄出。設計師登入後，畫面不再顯示「等待核准」。"));
    assert.match(await (await home(token)).text(), /<h1>設計師後台<\/h1>/);
  });

  test("what a designer typed is shown as text on the review pages, and the link is no link", async () => {
    await signUp({ email: "eve@example.com", name: '<b>"Eve"</b>', link: "https://evil.example/<script>alert(1)</script>" });
    const pending = await (await ask("/admin/")).text();
    assert.ok(pending.includes("署名：&lt;b&gt;&#34;Eve&#34;&lt;/b&gt;"));
    assert.equal((await approve("eve@example.com")).status, 303);
    for (const page of [pending, await (await ask("/admin/designers")).text()]) {
      assert.ok(!/<script|<style|\sstyle=|\son[a-z]+=|<img|<iframe/i.test(page));
      const main = /<main>([\s\S]+)<\/main>/.exec(page)![1]!;
      assert.deepEqual([...main.matchAll(/(?:href|src|action)="([^"]*)"/g)].map((m) => m[1]).filter((u) => !u!.startsWith("/")), []);
    }
  });
});

describe("not approving a sign-up, and one left for 30 days", () => {
  test("a sign-up that is not approved is deleted: nothing stored holds the email, no mail is sent, and its session is over", async () => {
    const token = await signUp();
    await studio.mails();
    const res = await reject(ALICE.email);
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("Location"), "/admin/");
    assert.ok(!JSON.stringify(await studio.stored()).includes("alice"), JSON.stringify(await studio.stored()));
    assert.deepEqual(await studio.mails(), []);
    assert.equal((await home(token)).status, 303, "the cookie logs in no more");
    assert.match(await (await ask("/admin/")).text(), /現在沒有等待核准的註冊。/);
    assert.equal((await reject(ALICE.email)).status, 409);
  });

  test("the email may sign up again after it, and is given another designer number: nothing kept ties the two", async () => {
    await signUp();
    const first = (await studio.stored()).accounts[0]!.designer;
    assert.equal((await reject(ALICE.email)).status, 303);
    assert.ok(!JSON.stringify(await studio.stored()).includes(String(first)), "the number is deleted with the account");
    const token = await signUp();
    assert.notEqual((await studio.stored()).accounts[0]!.designer, first);
    assert.match(await (await home(token)).text(), /<h1>等待核准<\/h1>/);
  });

  test("an approved account is not one to reject", async () => {
    await signUp();
    assert.equal((await approve(ALICE.email)).status, 303);
    assert.equal((await reject(ALICE.email)).status, 409);
    assert.equal((await studio.stored()).accounts.length, 1);
  });

  test("a sign-up left for 30 days is deleted, and the review page does not show it even before the nightly sweep", async () => {
    await signUp();
    await later(29 * DAY);
    assert.match(await (await ask("/admin/")).text(), /1 天後刪除/);
    await later(DAY);
    assert.match(await (await ask("/admin/")).text(), /現在沒有等待核准的註冊。/);
    assert.ok(!JSON.stringify(await studio.stored()).includes("alice"));
    assert.equal((await approve(ALICE.email)).status, 409, "and it cannot be approved any more");
  });

  test("an approved account is kept past 30 days", async () => {
    await signUp();
    assert.equal((await approve(ALICE.email)).status, 303);
    await later(31 * DAY);
    await studio.sweep();
    assert.equal((await studio.stored()).accounts.length, 1);
  });
});

describe("disabling an account", () => {
  /** The designer number ALICE's account had before it was disabled. */
  let designer: string;
  /** Signs ALICE up, approves and disables her; her session's token. */
  async function disabled(): Promise<string> {
    const token = await signUp();
    assert.equal((await approve(ALICE.email)).status, 303);
    designer = String((await studio.stored()).accounts[0]!.designer);
    assert.ok((await (await ask("/admin/designers")).text()).includes(`<p>設計師編號：${designer}</p>`), "the list of designers says whose number it is");
    const res = await disable(ALICE.email);
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("Location"), "/admin/designers");
    await studio.mails();
    return token;
  }

  test("the account is deleted and only a hash of its email is kept, with when", async () => {
    const token = await disabled();
    const stored = await studio.stored();
    assert.deepEqual(stored.accounts, []);
    assert.deepEqual(stored.sessions, []);
    assert.equal(stored.disabled.length, 1);
    assert.match(String(stored.disabled[0]!.hash), /^[0-9a-f]{64}$/);
    assert.equal(stored.disabled[0]!.at, time.getTime());
    assert.ok(!JSON.stringify(stored).includes("alice") && !JSON.stringify(stored).includes("Alice"), JSON.stringify(stored));
    assert.match(designer, /^ds-[a-z0-9]{8}$/);
    assert.ok(!JSON.stringify(stored).includes(designer), "the designer number is deleted with the account");
    assert.equal((await home(token)).status, 303, "the session is over");
    assert.match(await (await ask("/admin/designers")).text(), /<p>現在沒有已核准的設計師。已停用的帳號：1 個。<\/p>/);
  });

  test("it cannot log in: the login form answers as for any email, and the mail says the account is disabled, with no code", async () => {
    await disabled();
    await signUp(BOB);
    const res = await post("/login", { email: ALICE.email });
    const other = await post("/login", { email: BOB.email });
    assert.equal(res.status, 200);
    assert.equal((await res.text()).replaceAll(ALICE.email, "EMAIL"), (await other.text()).replaceAll(BOB.email, "EMAIL"), "the same page as for an email with an account");
    const [mail] = await studio.mails();
    assert.equal(mail!.to, ALICE.email);
    assert.equal(mail!.subject, "這個 Email 的設計師帳號已經停用");
    assert.ok(mail!.text.includes("已經停用，無法登入，也無法再註冊") && mail!.text.includes(`https://${VARS.STUDIO.site}/privacy`));
    assert.ok(!/[0-9]{6}/.test(mail!.text), "no code");
    assert.deepEqual((await studio.stored()).codes.filter((c) => c.email === ALICE.email), []);
    for (const code of ["000000", "123456"]) assert.equal((await post("/login/code", { email: ALICE.email, code })).status, 400);
  });

  test("the same email cannot sign up again: the same page, the same mail, and no account", async () => {
    await disabled();
    const res = await post("/signup", { ...ALICE, name: "Alice again" });
    assert.equal(res.status, 200);
    assert.match(await res.text(), /<h1>輸入驗證碼<\/h1>/);
    const mails = await studio.mails();
    assert.equal(mails.length, 1);
    assert.equal(mails[0]!.subject, "這個 Email 的設計師帳號已經停用");
    const stored = await studio.stored();
    assert.deepEqual(stored.accounts, []);
    assert.deepEqual(stored.codes, []);
    assert.ok(!JSON.stringify(stored).includes("Alice again"), "nothing of the form is kept");
  });

  test("the mail of a disabled email is counted in the day's limits as any, and a mail that fails says so as any", async () => {
    await disabled();
    await studio.failMail(true);
    const res = await post("/login", { email: ALICE.email });
    assert.equal(res.status, 503);
    assert.ok((await res.text()).includes("現在寄不出驗證碼，請稍後再試。"));
    await studio.failMail(false);
    await studio.setSettings({ REVIEW, CODES_PER_EMAIL_PER_DAY: "1" });
    assert.equal((await post("/login", { email: ALICE.email })).status, 429);
  });

  test("without the box ticked nothing is disabled; an email with no account is not on the list", async () => {
    await signUp();
    assert.equal((await approve(ALICE.email)).status, 303);
    const res = await ask("/admin/designers/disable", { method: "POST", body: form({ email: ALICE.email }) });
    assert.equal(res.status, 400);
    assert.ok((await res.text()).includes("請先勾選「確定停用這個帳號」。"));
    assert.equal((await studio.stored()).accounts.length, 1);
    const none = await disable("nobody@example.com");
    assert.equal(none.status, 409);
    assert.ok((await none.text()).includes("這個帳號已經不在設計師的清單裡。"));
    assert.deepEqual((await studio.stored()).disabled, []);
  });

  test("a sign-up that still waits is not one to disable: it is approved or not approved", async () => {
    await signUp();
    const res = await disable(ALICE.email);
    assert.equal(res.status, 409);
    const stored = await studio.stored();
    assert.equal(stored.accounts.length, 1);
    assert.deepEqual(stored.disabled, []);
  });

  test("the hash stays past the nightly sweep and past 30 days", async () => {
    await disabled();
    await later(400 * DAY);
    await studio.sweep();
    assert.equal((await studio.stored()).disabled.length, 1);
    assert.equal((await post("/signup", ALICE)).status, 200);
    assert.equal((await studio.mails())[0]!.subject, "這個 Email 的設計師帳號已經停用");
  });
});

describe("the mail that tells the maintainers of new sign-ups", () => {
  test("the hourly schedule sends one for the sign-ups not told of, to the setting's address, with nothing of a designer in it", async () => {
    await signUp();
    await signUp(BOB);
    await studio.mails();
    await studio.scheduled();
    const mails = await studio.mails();
    assert.equal(mails.length, 1);
    const mail = mails[0]!;
    assert.equal(mail.to, REVIEW.notify_to);
    assert.equal(mail.from, VARS.STUDIO.mail_from);
    assert.deepEqual(Object.keys(mail).sort(), ["from", "subject", "text", "to"]);
    assert.equal(mail.subject, "設計師後台有 2 筆新的註冊");
    assert.equal(mail.text, `設計師後台（${VARS.STUDIO.host}）有 2 筆還沒通知過的註冊，等待核准。\n\n審核頁：${ORIGIN}/admin/\n`);
    for (const who of [ALICE, BOB]) for (const value of Object.values(who)) assert.ok(!`${mail.subject}\n${mail.text}`.includes(value), value);
  });

  test("no mail when there is nothing new; a sign-up is told of once", async () => {
    await studio.scheduled();
    assert.deepEqual(await studio.mails(), []);
    await signUp();
    await studio.mails();
    await studio.scheduled();
    assert.equal((await studio.mails()).length, 1);
    await later(3_600_000);
    await studio.scheduled();
    assert.deepEqual(await studio.mails(), [], "the next hour: nothing new");
    await signUp(BOB);
    await studio.mails();
    await later(3_600_000);
    await studio.scheduled();
    assert.equal((await studio.mails())[0]!.subject, "設計師後台有 1 筆新的註冊");
  });

  test("a sign-up already approved or not approved before the mail is not counted", async () => {
    await signUp();
    await signUp(BOB);
    assert.equal((await approve(ALICE.email)).status, 303);
    assert.equal((await reject(BOB.email)).status, 303);
    await studio.mails();
    await studio.scheduled();
    assert.deepEqual(await studio.mails(), []);
  });

  test("a mail that fails is not tried again in that hour, and the next hour's counts those sign-ups too", async () => {
    await signUp();
    await studio.mails();
    await studio.failMail(true);
    await studio.scheduled();
    await studio.failMail(false);
    await studio.scheduled();
    assert.deepEqual(await studio.mails(), [], "the same hour");
    await signUp(BOB);
    await studio.mails();
    await later(3_600_000);
    await studio.scheduled();
    assert.equal((await studio.mails())[0]!.subject, "設計師後台有 2 筆新的註冊");
  });
});

test("review lists share the admin sidebar, stylesheet and current section", async () => {
  for (const path of ["/admin/", "/admin/designers", "/admin/works"]) {
    const body = await (await ask(path)).text();
    assert.match(body, /href="\/admin\/admin\.css"/);
    assert.match(body, /class="side"/);
    assert.match(body, /href="\/admin\/" aria-current="true"[^>]*>審核/);
    for (const link of ["/admin/", "/admin/feedback", "/admin/faces", "/admin/face-settings", "/admin/card-proofs"]) {
      assert.ok(body.includes(`href="https://test-admin.iamreal.tw${link}"`), link);
    }
  }
});

test("review navigation uses the site's environment on a local studio origin", async () => {
  await studio.setSettings({ STUDIO: { ...VARS.STUDIO, host: "127.0.0.1" }, REVIEW });
  const res = await ask("/admin/", { host: "http://127.0.0.1" });
  assert.equal(res.status, 200);
  assert.match(await res.text(), /href="https:\/\/test-admin\.iamreal\.tw\/admin\/card-proofs"/);
});

test("review counts follow registration, submission and decisions even when reporting fails", async () => {
  await studio.reviewCountsAsked();
  const token = await signUp();
  assert.deepEqual(await studio.reviewCountsAsked(), [{ registrations: 1, works: 0 }]);

  await studio.setBackEnd("throws");
  assert.equal((await approve(ALICE.email)).status, 303);
  assert.deepEqual(await studio.reviewCountsAsked(), [{ registrations: 0, works: 0 }]);
  await studio.setBackEnd(null);
  await studio.mails();

  await signUp(BOB);
  await studio.reviewCountsAsked();
  assert.equal((await reject(BOB.email)).status, 303);
  assert.deepEqual(await studio.reviewCountsAsked(), [{ registrations: 0, works: 0 }]);

  await submit(token);
  assert.deepEqual(await studio.reviewCountsAsked(), [{ registrations: 0, works: 1 }]);
  assert.equal((await ask(`/admin/works/${work}/return`, { method: "POST", body: BODIES["POST /admin/works/:work/return"] })).status, 303);
  assert.deepEqual(await studio.reviewCountsAsked(), [{ registrations: 0, works: 0 }]);

  await submit(token);
  assert.deepEqual(await studio.reviewCountsAsked(), [{ registrations: 0, works: 1 }]);
  const detail = await (await ask(`/admin/works/${work}`)).text();
  const approveButton = /^\[ (通過[^\n]+) \]$/m.exec(copySection("studio.md", "審核頁"))![1];
  assert.ok(detail.includes(`>${approveButton}</button>`));
  assert.doesNotMatch(detail, /島民證明提供/);
  assert.equal((await ask(`/admin/works/${work}/approve`, { method: "POST", body: BODIES["POST /admin/works/:work/approve"] })).status, 303);
  assert.deepEqual(await studio.reviewCountsAsked(), [{ registrations: 0, works: 0 }]);
});
