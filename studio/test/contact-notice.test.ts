import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { block } from "../../worker/test/copy.ts";
import { mailedCode, ORIGIN, startStudio, type TestStudio, VARS } from "./harness.ts";

const ALICE = { email: "alice@example.com", threads: "alice" };
const [, notice] = block("studio.md", "保留的測試帳號首次登入");
assert.ok(notice);
let studio: TestStudio;
let origin: string;

before(async () => { studio = await startStudio(); });
beforeEach(async () => {
  origin = ORIGIN;
  await studio.setSettings({});
  await studio.empty();
});
after(() => studio.close());

const get = (path: string, cookie = "", site = "same-origin") =>
  studio.fetch(origin + path, { headers: { Cookie: cookie, "Sec-Fetch-Site": site } });
const post = (path: string, fields: Record<string, string>, cookie = "") => studio.fetch(origin + path, {
  method: "POST",
  headers: { Cookie: cookie, Origin: origin, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(fields),
});

async function verifyCode(signup: boolean) {
  assert.equal((await post(signup ? "/signup" : "/login", signup ? ALICE : { email: ALICE.email })).status, 200);
  const code = await mailedCode(studio, ALICE.email);
  const result = await post("/login/code", signup ? { ...ALICE, code } : { email: ALICE.email, code });
  assert.equal(result.status, 303);
  return { location: result.headers.get("Location")!, cookie: result.headers.get("Set-Cookie")!.split(";")[0]! };
}

test("signup shows the exact notice before sending, without repeating it after login", async () => {
  const signup = await (await get("/signup")).text();
  const form = /<form method="post" action="\/signup">([\s\S]*?)<\/form>/.exec(signup)?.[1] ?? "";
  assert.ok(form.includes(`<p id="contact-notice">${notice}</p>`));
  assert.ok(form.indexOf(notice) < form.indexOf('<button type="submit">'));
  assert.doesNotMatch(form, /type="checkbox"/);

  const login = await verifyCode(true);
  assert.equal(login.location, "/");
  assert.ok(!(await (await get(login.location, login.cookie)).text()).includes(notice));
  assert.equal((await verifyCode(false)).location, "/");
  assert.deepEqual((await studio.stored()).collaboration_consents, []);
});

for (const legacyChoices of [[], [true], [true, false]]) {
  test(`an existing test account sees the notice once with old choices ${JSON.stringify(legacyChoices)}`, async () => {
    const oldSession = await verifyCode(true);
    await studio.beforeContactNotice(ALICE.email, legacyChoices);
    const before = await studio.stored();

    const login = await verifyCode(false);
    assert.notEqual(login.location, "/");
    assert.equal((await get(login.location)).headers.get("Location"), "/login");
    assert.equal((await get(login.location, oldSession.cookie)).headers.get("Location"), "/");
    assert.equal((await get(login.location, login.cookie, "cross-site")).headers.get("Location"), "/");
    // An interrupted redirect can be retried. Concurrent requests consume the notice once.
    const retry = await verifyCode(false);
    assert.equal(retry.location, login.location);
    const results = await Promise.all([get(login.location, login.cookie), get(retry.location, retry.cookie)]);
    assert.deepEqual(results.map(({ status }) => status).sort(), [200, 303]);
    const shown = await results.find(({ status }) => status === 200)!.text();
    assert.ok(shown.includes(`<p id="contact-notice">${notice}</p>`));
    assert.doesNotMatch(shown, /<form|type="checkbox"/);
    assert.equal(results.find(({ status }) => status === 303)!.headers.get("Location"), "/");
    assert.equal((await verifyCode(false)).location, "/");
    assert.equal((await post("/account/collaboration", { collaboration: "yes" }, login.cookie)).status, 404);
    assert.deepEqual((await studio.stored()).collaboration_consents, before.collaboration_consents);
  });
}

test("an empty production studio registers and logs in without a test account", async () => {
  origin = "https://studio.iamreal.tw";
  await studio.setSettings({ STUDIO: { ...VARS.STUDIO, host: "studio.iamreal.tw", site: "iamreal.tw" } });
  assert.deepEqual((await studio.stored()).accounts, []);
  assert.ok((await (await get("/signup")).text()).includes(notice));
  assert.equal((await verifyCode(true)).location, "/");
  assert.equal((await verifyCode(false)).location, "/");
});
