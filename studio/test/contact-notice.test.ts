import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { block } from "../../worker/test/copy.ts";
import { mailedCode, ORIGIN, startStudio, type TestStudio, PRODUCTION } from "./harness.ts";

const ALICE = { email: "alice@example.com", threads: "alice" };
const SIGNUP = { ...ALICE, contact_notice: "shown" };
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

const get = (path: string, cookie = "") => studio.fetch(origin + path, { headers: { Cookie: cookie } });
const post = (path: string, fields: Record<string, string>, cookie = "") => studio.fetch(origin + path, {
  method: "POST",
  headers: { Cookie: cookie, Origin: origin, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(fields),
});

async function verifyCode(signup: boolean) {
  const asked = await post(signup ? "/signup" : "/login", signup ? SIGNUP : { email: ALICE.email });
  assert.equal(asked.status, 200);
  assert.ok(!(await asked.text()).includes(notice!));
  const code = await mailedCode(studio, ALICE.email);
  return post("/login/code", signup ? { ...SIGNUP, code } : { email: ALICE.email, code });
}

function sessionOf(response: Response): string {
  const cookie = response.headers.get("Set-Cookie")?.split(";")[0];
  assert.ok(cookie?.startsWith("__Host-studio-session="));
  return cookie!;
}

test("signup shows the exact notice before sending, without repeating it after login", async () => {
  const signup = await (await get("/signup")).text();
  const form = /<form(?=[^>]*\smethod="post")(?=[^>]*\saction="\/signup")[^>]*>([\s\S]*?)<\/form>/.exec(signup)?.[1] ?? "";
  assert.ok(form.includes(`<p id="contact-notice">${notice}</p>`));
  assert.ok(form.indexOf(notice) < form.search(/<button[^>]*\stype="submit"/));
  assert.doesNotMatch(form, /type="checkbox"/);

  const login = await verifyCode(true);
  assert.equal(login.headers.get("Location"), "/");
  assert.ok(!(await (await get("/", sessionOf(login))).text()).includes(notice));
  assert.equal((await verifyCode(false)).headers.get("Location"), "/");
  assert.deepEqual((await studio.stored()).collaboration_consents, []);
});

for (const legacyChoices of [[], [true], [true, false]]) {
  test(`an existing test account sees the notice once with old choices ${JSON.stringify(legacyChoices)}`, async () => {
    const oldSession = sessionOf(await verifyCode(true));
    await studio.beforeContactNotice(ALICE.email, legacyChoices);
    const before = await studio.stored();
    assert.ok(!(await (await get("/", oldSession)).text()).includes(notice!));

    const login = await verifyCode(false);
    const cookie = sessionOf(login);
    assert.equal(login.status, 200);
    const shown = await login.text();
    assert.ok(shown.includes(`<p id="contact-notice">${notice}</p>`));
    assert.doesNotMatch(shown, /<form|type="checkbox"/);
    assert.ok(!(await (await get("/", cookie)).text()).includes(notice!));
    assert.equal((await verifyCode(false)).headers.get("Location"), "/");
    assert.equal((await post("/account/collaboration", { collaboration: "yes" }, cookie)).status, 404);
    assert.deepEqual((await studio.stored()).collaboration_consents, before.collaboration_consents);
    assert.equal((await post("/account/delete", { confirm: "yes" }, cookie)).headers.get("Location"), "/login");
    assert.deepEqual((await studio.stored()).collaboration_consents, []);
  });
}

test("an old signup tab shows the notice before the verification code is submitted", async () => {
  const asked = await post("/signup", ALICE);
  assert.equal(asked.status, 200);
  const form = /<form(?=[^>]*\smethod="post")(?=[^>]*\saction="\/login\/code")[^>]*>([\s\S]*?)<\/form>/.exec(await asked.text())?.[1] ?? "";
  assert.ok(form.includes(`<p id="contact-notice">${notice}</p>`));
  assert.ok(form.indexOf(notice!) < form.search(/<button[^>]*\stype="submit"/));
  assert.deepEqual((await studio.stored()).accounts, []);
  const login = await post("/login/code", { ...SIGNUP, code: await mailedCode(studio, ALICE.email) });
  assert.equal(login.headers.get("Location"), "/");
  assert.ok(!(await (await get("/", sessionOf(login))).text()).includes(notice!));
});

test("an old verification page cannot use a fresh signup code until it shows the notice", async () => {
  assert.equal((await post("/signup", SIGNUP)).status, 200);
  const code = await mailedCode(studio, ALICE.email);
  const old = await post("/login/code", { ...ALICE, code });
  assert.equal(old.status, 200);
  const shown = await old.text();
  assert.ok(shown.includes(`<p id="contact-notice">${notice}</p>`));
  assert.ok(shown.includes('name="contact_notice" value="shown"'));
  assert.equal(old.headers.get("Set-Cookie"), null);
  assert.deepEqual((await studio.stored()).accounts, []);

  const login = await post("/login/code", { ...SIGNUP, code });
  assert.equal(login.headers.get("Location"), "/");
  assert.ok(!(await (await get("/", sessionOf(login))).text()).includes(notice!));
});

test("an empty production studio registers and logs in without a test account", async () => {
  origin = "https://studio.iamreal.tw";
  await studio.setSettings(PRODUCTION);
  assert.equal((await studio.fetch(ORIGIN + "/login")).status, 404);
  for (const path of ["/signup", "/login", "/guidelines"]) {
    const page = await get(path);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.ok(html.includes("studio.iamreal.tw"));
    assert.doesNotMatch(html, /test(-studio|-data)?\.iamreal\.tw/);
  }
  assert.deepEqual((await studio.stored()).accounts, []);
  assert.ok((await (await get("/signup")).text()).includes(notice));
  assert.equal((await verifyCode(true)).headers.get("Location"), "/");
  assert.equal((await verifyCode(false)).headers.get("Location"), "/");
});
