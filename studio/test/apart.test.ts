// The studio and the back end are apart (issue #767; #764, "兩邊分得開"):
// both in the local workerd at once, the back end by its own test's tool
// (worker/test/harness.ts) with a record of a fake card in its proof log.
//
// - The studio's paths are not there on the site, on the app domain or on
//   the admin's domain: the back end answers none of them.
// - While a designer signs up, submits a work and withdraws it, nothing
//   of the back end changes: the public data's files, the proof log's and
//   its fingerprint's among them, are the same byte for byte, and the
//   connection log has no entry more. Only the review-counts snapshot changes.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "../../worker/test/access.ts";
import { type TestWorker } from "../../worker/test/harness.ts";
import { darkPicture } from "../../worker/test/face-pictures.ts";
import { START, checkProofLog, day, mustSubmit, newCard, publishG3, sub } from "../../worker/test/records.ts";
import { REVIEW_ROUTES } from "../src/review/routes.ts";
import { STUDIO_ROUTES } from "../src/routes.ts";
import { mailedCode, ORIGIN, type TestStudio, startWithBackEnd } from "./harness.ts";
import { confirmRegistration } from "./registration.ts";
import { AGREED, uploadFile } from "./work-forms.ts";

const SITE = "https://test.iamreal.tw";
const APP = "https://test-app.iamreal.tw";
const ADMIN_ORIGIN = `https://${ADMIN.host}`;

let backEnd: TestWorker;
let studio: TestStudio;
let jwt: string;
let key: Awaited<ReturnType<typeof signingKey>>;

before(async () => {
  ({ backEnd, studio } = await startWithBackEnd());
  await backEnd.setVerifier("stand-in");
  await backEnd.setClock(START);
  key = await signingKey("test-key-1");
  await backEnd.setAccessCerts(certsOf(key));
  jwt = await accessJwt(key, maintainerClaims(START));
});
after(async () => {
  await studio?.close();
});

/** A route's path, with the ID of a work where it names one. */
const pathOf = (route: { readonly path: string }): string => route.path.replace(":work", "0".repeat(32));
/** The studio's paths, each once: every route but `/`, which the site has a page of its own at. */
const PATHS = [...new Set(STUDIO_ROUTES.map(pathOf))].filter((p) => p !== "/");

describe("the studio's paths", () => {
  test("are the account, sign-up, Threads, login, work, order and public guideline paths, and the studio assets", () => {
    const work = `/works/${"0".repeat(32)}`;
    assert.deepEqual(PATHS, [
      "/account", "/account/email", "/account/email/code", "/account/delete",
      "/signup", "/threads", "/threads/code", "/copy-registration.js", "/threads/change", "/login", "/login/code", "/logout",
      "/works/upload", "/works", work, `${work}/picture`, `${work}/delete`, `${work}/submit`, `${work}/topics`, `${work}/offering`, `${work}/withdraw`,
      `${work}/short.png`, `${work}/long.png`, `${work}/copy.png`, `${work}/original.png`, `${work}/thumbnail.png`, "/order",
      "/guidelines", "/guidelines/none.png", "/guidelines/light.png", "/guidelines/standard.png", "/guidelines/deep.png",
      "/guidelines/lily.png", "/guidelines/low-contrast.svg", "/guidelines/assurance.svg", "/studio.css", "/desk.js", "/editor.js",
      "/trial", "/trial.js", "/trial.css",
    ]);
  });

  test("are not there on the site", async () => {
    for (const route of STUDIO_ROUTES.filter((r) => r.path !== "/")) {
      const res = await backEnd.fetch(`${SITE}${pathOf(route)}`, { method: route.method, headers: { "Sec-Fetch-Site": "same-origin", ...(route.method === "POST" && { "Content-Type": "application/x-www-form-urlencoded" }) }, ...(route.method === "POST" && { body: "email=alice@example.com" }) });
      assert.ok(res.status === 404 || res.status === 405, `${route.method} ${route.path}: ${res.status}`);
      assert.equal(res.headers.get("Set-Cookie"), null);
      assert.ok(!(await res.text()).includes("設計師"), `${route.method} ${route.path}`);
    }
  });

  test("are not there on the app domain: every address of it is the page for a phone without the app, or 404", async () => {
    for (const path of PATHS) {
      const res = await backEnd.fetch(`${APP}${path}`);
      const page = await res.text();
      assert.ok(!page.includes("設計師") && !page.includes("<form"), path);
      assert.equal(res.headers.get("Set-Cookie"), null);
    }
  });

  test("are not there on the admin's domain: 404 to a maintainer, 403 to anyone else", async () => {
    for (const path of PATHS) {
      assert.equal((await backEnd.fetch(`${ADMIN_ORIGIN}${path}`, { headers: { "Cf-Access-Jwt-Assertion": jwt } })).status, 404, path);
      assert.equal((await backEnd.fetch(`${ADMIN_ORIGIN}${path}`)).status, 403, path);
    }
  });

  test("the review pages' are not there on the back end either: the admin's domain has its own overview and shared stylesheet, and a JWT of the admin is no way in to the studio's", async () => {
    const paths = [...new Set(REVIEW_ROUTES.map(pathOf))];
    const work = `/admin/works/${"0".repeat(32)}`;
    assert.deepEqual(paths, ["/admin/", "/admin/admin.css", "/admin/review.js", "/admin/designers", "/admin/designers/disable", "/admin/registrations", "/admin/registrations/confirm", "/admin/registrations/reject", "/admin/works", work, `${work}/picture.png`, `${work}/short.png`, `${work}/long.png`, `${work}/thumbnail.png`, `${work}/small.png`, `${work}/approve`, `${work}/list`, `${work}/return`]);
    /** The back end's own style sheet, at the version its overview writes (worker/src/admin/assets.ts). */
    let stylesheet = "";
    for (const route of REVIEW_ROUTES) {
      const init = { method: route.method, headers: { "Cf-Access-Jwt-Assertion": jwt, "Sec-Fetch-Site": "same-origin", ...(route.method === "POST" && { "Content-Type": "application/x-www-form-urlencoded" }) }, ...(route.method === "POST" && { body: "email=alice@example.com&confirm=yes" }) };
      for (const origin of [SITE, APP]) {
        const res = await backEnd.fetch(`${origin}${pathOf(route)}`, init);
        assert.ok(!(await res.text()).includes("設計師"), `${route.method} ${route.path} on ${origin}`);
      }
      assert.equal((await backEnd.fetch(`${SITE}${pathOf(route)}`, init)).status, 404, `${route.method} ${route.path} on the site`);
      // The admin's own overview is at /admin/, which links to the review pages and has nothing of theirs; nothing else of them is on its domain.
      const onAdmin = await backEnd.fetch(`${ADMIN_ORIGIN}${pathOf(route)}`, init);
      if (route.path === "/admin/") {
        const overview = await onAdmin.text();
        assert.ok(overview.includes("<h1>總覽</h1>") && !overview.includes("/admin/signups/") && !overview.includes("等待核准"));
        stylesheet = /<link rel="stylesheet" href="(\/admin\/admin\.css\?v=[0-9a-f]+)">/.exec(overview)?.[1] ?? "";
      }
      else if (route.path === "/admin/admin.css") {
        // Only at the version the back end's pages write: the bare path is 400, the versioned one is its own sheet.
        assert.equal(onAdmin.status, 400, `${route.method} ${route.path} on the admin's domain`);
        assert.ok(stylesheet !== "", "the overview links its own style sheet at a version");
        assert.equal((await backEnd.fetch(`${ADMIN_ORIGIN}${stylesheet}`, init)).status, 200, `${route.method} ${stylesheet} on the admin's domain`);
      }
      else assert.equal(onAdmin.status, 404, `${route.method} ${route.path} on the admin's domain`);
    }
    // The studio trusts the same key here, and its review pages have an Access application of their own: the JWT a maintainer sends the admin is refused.
    await studio.setAccessCerts(certsOf(key));
    await studio.setClock(START);
    await studio.setSettings({ REVIEW: { team_domain: ADMIN.team_domain, aud: "ab".repeat(32), notify_to: "maintainer@example.com" } });
    try {
      assert.equal((await studio.fetch("/admin/", { headers: { "Cf-Access-Jwt-Assertion": jwt } })).status, 403);
      assert.equal((await studio.fetch("/admin/", { headers: { "Cf-Access-Jwt-Assertion": await accessJwt(key, { ...maintainerClaims(START), aud: ["ab".repeat(32)] }) } })).status, 303);
      // The admin's own pages are not among them, for a maintainer who is logged in either.
      for (const path of ["/admin/faces", "/admin/card-proofs"]) assert.equal((await studio.fetch(path, { headers: { "Cf-Access-Jwt-Assertion": await accessJwt(key, { ...maintainerClaims(START), aud: ["ab".repeat(32)] }) } })).status, 404, path);
    } finally {
      await studio.setSettings({});
    }
  });

  test("and the studio answers none of the back end's: the API, the pages, the admin", async () => {
    // Under /admin/ are the review pages here: everything is 403 to who is not logged in.
    for (const path of ["/api/v1/config", "/api/v1/records", "/p/7K2Q9FM4XD", "/privacy", "/proof", "/pages.css"]) assert.equal((await studio.fetch(path)).status, 404, path);
    for (const path of ["/admin/", "/admin/faces", "/admin/card-proofs"]) assert.equal((await studio.fetch(path)).status, 403, path);
  });
});

describe("while a designer signs up, logs in and submits a work", () => {
  /** Everything the back end keeps that a test can read: the public data's files and the connection log's entries. */
  const kept = async (): Promise<{ files: string[]; connectionLog: string[] }> => ({
    files: (await backEnd.files()).map((f) => `${f.key} ${f.cacheControl} ${f.contentType} ${Buffer.from(f.bytes).toString("base64")}`),
    connectionLog: (await backEnd.connectionLog()).filter((e) => e.key !== "admin/review-counts.json").map((e) => `${e.key} ${e.etag} ${e.text}`),
  });

  async function checkCounts(registrations: number, works: number) {
    const counts = (await backEnd.connectionLog()).find((e) => e.key === "admin/review-counts.json");
    assert.deepEqual(JSON.parse(counts?.text ?? "{}"), { registrations, works, receivedAt: new Date(START.getTime() + 86_400_000).toISOString() });
  }

  test("only review counts change before publication, including on withdrawal and account deletion", async () => {
    // A proof log with a record in it, published: its files and the fingerprint's are in the public data.
    await backEnd.setClock(START);
    const root = await publishG3(backEnd);
    await mustSubmit(backEnd, await sub(backEnd, newCard(), root, "threads:alice"), "threads first");
    // The next day: the object's alarm publishes the day's log file, the card state's and the fingerprint's line.
    await day(backEnd, 1);
    await backEnd.proofLog.runAlarm();
    assert.equal((await checkProofLog(backEnd)).length, 1);
    assert.equal(await backEnd.faces.setCategory("plants", "植物", 1, []), "done");
    const before = await kept();
    await studio.setClock(START);
    await studio.setAccessCerts(certsOf(key));
    const aud = "ab".repeat(32);
    await studio.setSettings({ REVIEW: { team_domain: ADMIN.team_domain, aud, notify_to: "maintainer@example.com" } });
    assert.ok(before.files.some((f) => f.startsWith("proof-log/fingerprints.jsonl ")), "the fingerprint's file is there");
    assert.ok(before.files.filter((f) => f.startsWith("proof-log/")).length >= 3, "and the proof log's files");
    assert.equal(before.connectionLog.length, 1, "the one record's entry");

    const post = (path: string, fields: Record<string, string>, cookie?: string): Promise<Response> =>
      studio.fetch(path, { method: "POST", headers: { "CF-Connecting-IP": "203.0.113.9", "Content-Type": "application/x-www-form-urlencoded", "Sec-Fetch-Site": "same-origin", Origin: ORIGIN, ...(cookie !== undefined && { Cookie: cookie }) }, body: new URLSearchParams(fields).toString() });
    assert.equal((await post("/signup", { email: "alice@example.com", threads: "alice" })).status, 200);
    const code = await mailedCode(studio, "alice@example.com");
    assert.equal((await post("/login/code", { email: "alice@example.com", code: code === "000000" ? "000001" : "000000" })).status, 400);
    const login = await post("/login/code", { contact_notice: "shown", email: "alice@example.com", threads: "alice", code });
    assert.equal(login.status, 303);
    const cookie = login.headers.get("Set-Cookie")!.split(";")[0]!;
    assert.equal((await studio.fetch("/", { headers: { Cookie: cookie } })).status, 200);
    await checkCounts(1, 0);
    assert.equal((await post("/logout", {}, cookie)).status, 303);
    assert.equal((await post("/login", { email: "nobody@example.com" })).status, 200);
    await checkCounts(1, 0);
    assert.deepEqual(await kept(), before);
    await studio.mails();
    const email = "alice@example.com";
    assert.equal((await post("/login", { email })).status, 200);
    const again = await mailedCode(studio, "alice@example.com");
    const session = (await post("/login/code", { email, code: again })).headers.get("Set-Cookie")!.split(";")[0]!;
    const reviewer = { "Cf-Access-Jwt-Assertion": await accessJwt(key, { ...maintainerClaims(START), aud: [aud] }) };
    await confirmRegistration(studio, session, reviewer);
    await checkCounts(0, 0);
    const upload = await uploadFile(studio, "/works", await darkPicture(),
      { Cookie: session, Origin: ORIGIN, "Sec-Fetch-Site": "same-origin" });
    assert.equal(upload.status, 303);
    const path = upload.headers.get("Location")!;
    assert.deepEqual(await kept(), before, "a draft never reaches the back end");
    const inQueue = async () => {
      const response = await studio.fetch("/admin/works", { headers: reviewer });
      assert.equal(response.status, 200);
      return (await response.text()).includes(`/admin${path}`);
    };
    assert.equal((await post(path, { name: "百合", ink: "light", shade: "standard", subject: "plants" }, session)).status, 303);
    await checkCounts(0, 0);
    assert.deepEqual(await kept(), before);
    assert.equal((await post(`${path}/submit`, { ...AGREED, revision: "2" }, session)).status, 303);
    await checkCounts(0, 1);
    assert.ok(await inQueue());
    assert.deepEqual(await kept(), before);
    assert.equal((await post(`${path}/withdraw`, { revision: "3" }, session)).status, 303);
    assert.ok(!await inQueue());
    // Withdrawal changes the queue immediately. The hourly report refreshes the back end's snapshot.
    await studio.scheduled();
    await checkCounts(0, 0);
    assert.equal((await post(`${path}/submit`, { ...AGREED, revision: "4" }, session)).status, 303);
    await checkCounts(0, 1);
    assert.equal((await post("/account/delete", { confirm: "yes" }, session)).status, 303);
    await checkCounts(0, 0);
    assert.equal((await studio.fetch(path, { headers: { Cookie: session } })).headers.get("Location"), "/login");
    assert.deepEqual(await kept(), before);
    assert.equal((await checkProofLog(backEnd)).length, 1, "and the proof log still verifies, with its one record");
  });
});
