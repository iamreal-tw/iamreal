import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "../../worker/test/access.ts";
import { block } from "../../worker/test/copy.ts";
import { darkPicture, lightPicture } from "../../worker/test/face-pictures.ts";
import { CARD_A, cardStarting, getPage, pagesWorld, r } from "../../worker/test/pages.ts";
import { START, mustSubmit, newCard, publishG3, sub } from "../../worker/test/records.ts";
import { seriesOperation } from "../../worker/src/studio-listing.ts";
import { FACE_CACHE, faceKey } from "../../worker/src/face-list.ts";
import type { TestWorker } from "../../worker/test/harness.ts";
import { WORK_PROBLEMS, publicationPage, submitPage, workPage } from "../src/work-pages.ts";
import { WORKS_MOST, type Work } from "../src/work.ts";
import { originalTopics } from "../test-build/topics.ts";
import { TERMS_SHA256 } from "../src/terms.ts";
import { publicationText } from "../test-build/publication-text.ts";
import { mailedCode, ORIGIN, VARS, type TestStudio, startStudio, startWithBackEnd } from "./harness.ts";
import { disableFields, confirmRegistration } from "./registration.ts";
import { AGREED, uploadFile } from "./work-forms.ts";

const terms = createHash("sha256").update(publicationText.join("")).digest("hex");
const REVIEW = { team_domain: ADMIN.team_domain, aud: "ab".repeat(32), notify_to: "maintainer@example.com" };
const enabled = { REVIEW, SELF_PUBLISH_TERMS_SHA256: terms };
const same = { "Sec-Fetch-Site": "same-origin", Origin: ORIGIN };
const time = new Date("2026-12-01T03:04:05Z");
const key = await signingKey("test-key-1");
const picture = await darkPicture();
let studio: TestStudio;
let headers: Record<string, string>;
const post = (path: string, fields: Record<string, string>, auth = headers) => studio.fetch(path, {
  method: "POST", headers: { ...same, ...auth, "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString(),
});
const page = async (path: string) => (await studio.fetch(path, { headers })).text();

async function disableDesigner() {
  const reviewer = { "Cf-Access-Jwt-Assertion": await accessJwt(key, { ...maintainerClaims(time), aud: [REVIEW.aud] }) };
  return post("/admin/designers/disable", await disableFields(studio, reviewer), reviewer);
}

async function signup(threads: string, confirm = true) {
  const email = threads + "@example.com";
  await post("/signup", { email, threads }, {});
  const code = await mailedCode(studio, email);
  const login = await post("/login/code", { email, threads, code, contact_notice: "shown" }, {});
  const Cookie = login.headers.get("Set-Cookie")!.split(";")[0]!;
  if (confirm) await confirmRegistration(studio, Cookie, { "Cf-Access-Jwt-Assertion": await accessJwt(key, { ...maintainerClaims(time), aud: [REVIEW.aud] }) });
  await studio.mails();
  return { Cookie };
}

async function draft() {
  const upload = await uploadFile(studio, "/works", picture, { ...same, ...headers });
  assert.equal(upload.status, 303);
  const path = upload.headers.get("Location")!;
  assert.equal((await post(path, { name: "夜晚", ink: "light", shade: "standard", subject: "plants" })).status, 303);
  return path;
}

before(async () => {
  studio = await startStudio({ rateLimits: { RATE_STUDIO: 10000 } });
  await studio.setClock(time);
  await studio.setAccessCerts(certsOf(key));
  await studio.setSettings({ REVIEW });
  headers = await signup("alice");
});
after(() => studio?.close());

test("publication messages use the approved copy, and an incomplete check disables either flow", () => {
  const work: Work = {
    id: "a".repeat(32), name: "夜晚", state: "draft", contrasts: [], ink: "light", shade: "none", subjects: ["plants"],
    series: null, revision: 2, pictureVersion: 1, submitted: null, reason: null, reasonRules: [], listed: null,
  };
  const edition = { hash: terms, paragraphs: publicationText };
  const [, changed, incomplete] = block("studio-publish.md", "作品資料", 1);
  for (const publication of [null, edition]) {
    const body = submitPage(VARS.STUDIO, work, null, { publication, topics: originalTopics });
    assert.ok(body.includes(incomplete!) && body.includes('<button type="submit" disabled>' + (publication ? "發布" : "送審")));
  }
  const editor = workPage(VARS.STUDIO, work);
  assert.ok(editor.includes(block("studio-contrast.md", "固定帳號的對比")[9]!));
  assert.doesNotMatch(editor, /Infinity|最低對比 [^<]*通過|草稿，字和記號都清楚/);
  const details = submitPage(VARS.STUDIO, work, "changed", { publication: edition });
  assert.ok(details.includes(changed!));
  const pages = (["failed", "refused", "unavailable", "not_mailed"] as const).map(result => publicationPage(VARS.STUDIO, work, result));
  for (const line of block("studio-publish.md", "發布結果")) assert.ok(pages.some(page => page.includes(line)), line);
  for (const body of pages) assert.doesNotMatch(body, /value="(check|retry|renew)"|查詢上架結果/);
});

test("only the configured edition shows publication and its complete terms", async () => {
  const path = await draft() + "/submit";
  for (const hash of [undefined, TERMS_SHA256, "0".repeat(64)]) {
    await studio.setSettings({ REVIEW, SELF_PUBLISH_TERMS_SHA256: hash });
    const old = await page(path);
    assert.ok(old.includes(">送審</button>") && old.includes(TERMS_SHA256));
  }
  assert.equal((await post(path, { ...AGREED, terms, revision: "2", publish: "alice" })).status, 400);
  await studio.setSettings(enabled);
  const body = await page(path);
  assert.ok(body.includes('disabled data-publish-ready>發布</button>') && body.includes(terms));
  assert.ok(!body.includes("送審"));
  for (const section of ["作品資料", "權利摘要"]) {
    for (const line of block("studio-publish.md", section)) assert.ok(body.includes(line), line);
  }
  for (const p of publicationText) assert.ok(body.includes("<p>" + p + "</p>"));
  for (const box of ["rights", "agree"]) assert.ok(body.includes('name="' + box + '" value="yes" required>'));
  assert.equal((await post(path, { ...AGREED, revision: "2" })).status, 400);
  const blank = await uploadFile(studio, "/works", picture, { ...same, ...headers });
  const missing = await page(blank.headers.get("Location")! + "/submit");
  assert.ok(missing.includes(block("studio-publish.md", "作品資料", 1)[0]!));
  assert.deepEqual(await studio.askedOfBackEnd(), []);
});

const [failed, unavailable, , backToDetails, mailFailed] = block("studio-publish.md", "發布結果");
const consent = { ...AGREED, terms, revision: "2", publish: "alice" };
test("only the signed-in owner can confirm the saved work once and receive the public link", async () => {
  await studio.setSettings(enabled);
  const path = await draft();
  const send = (fields = {}, auth = headers) => post(path + "/submit", { ...consent, ...fields }, auth);
  for (const fields of [{ rights: "" }, { agree: "" }, { revision: "1" }, { publish: "bob" }, { name: "unsaved" }]) {
    assert.ok((await send(fields)).status >= 400);
  }
  assert.equal((await send({}, await signup("bob"))).status, 404);
  assert.equal((await send({}, await signup("carol", false))).headers.get("location"), "/");
  await studio.setSettings({ ...enabled, TEST_TOPICS: "empty" });
  assert.equal((await send()).status, 409);
  assert.deepEqual(await studio.askedOfBackEnd(), []);
  await studio.setSettings(enabled);
  const responses = await Promise.all([send(), send()]);
  assert.ok(responses.some(r => r.headers.get("location") === path));
  const sent = await studio.askedOfBackEnd();
  assert.equal(sent.length, 1);
  assert.deepEqual(Object.keys(sent[0]!).sort(), ["agree", "categories", "designer", "id", "ink", "name", "operation", "picture", "revision", "rights", "series", "shade", "terms", "threads"]);
  const stored = await studio.stored();
  const record = stored.publications[0]!;
  assert.equal(record.operation, sent[0]!.operation);
  assert.equal(record.terms, terms);
  assert.equal(record.confirmed, time.getTime());
  assert.equal(record.revision, 2);
  assert.equal(record.result, "listed");
  assert.ok(!stored.pictures.some(r => r.work === record.work && r.kind === "whole"));
  const mails = await studio.mails();
  assert.equal(mails.length, 1);
  const [subject, text, link] = block("studio-publish.md", "上架通知");
  assert.equal(mails[0]!.subject, subject);
  assert.ok(mails[0]!.text.includes(text!) && mails[0]!.text.includes(link!.replace("網址", "https://test.iamreal.tw/faces/d-standin0")));
  assert.ok((await page(path)).includes("/faces/d-standin0"));
});

test("a non-array contrast record cannot start a publication or lock the draft", async () => {
  const path = await draft();
  const id = path.split("/").pop()!;
  for (const contrasts of [null, {}, { length: 12 }]) {
    await studio.incompleteMeasurements(id, contrasts);
    const response = await post(path + "/submit", consent);
    assert.equal(response.status, 409);
    assert.ok((await response.text()).includes(block("studio-publish.md", "作品資料", 1)[2]!));
    const stored = await studio.stored();
    assert.equal(stored.works.find(w => w.id === id)?.state, "draft");
    assert.ok(!stored.publications.some(p => p.work === id));
    assert.deepEqual(await studio.askedOfBackEnd(), []);
  }
});

test("a lost response locks edits and retries only the original operation, after checking it", async () => {
  await studio.setSettings(enabled);
  const path = await draft();
  await studio.setBackEnd("throws");
  const send = (action: string) => post(path + "/submit", { revision: "2", action });
  assert.ok((await (await post(path + "/submit", consent)).text()).includes(failed!));
  const sent = await studio.askedOfBackEnd();
  assert.equal(sent.length, 1);
  assert.ok((await page(path)).includes(unavailable!));
  await post(path, { name: "改圖", ink: "light" });
  await post(path + "/delete", { revision: "2", confirm: "yes" });
  await post(path + "/submit", consent);
  await send("retry");
  assert.deepEqual(await studio.askedOfBackEnd(), []);
  assert.deepEqual(await studio.mails(), []);
  await studio.setBackEnd(null);
  for (const result of ["processing", "partial", "unknown", "unavailable"]) {
    await studio.setSettings({ ...enabled, TEST_STATUS: { result } });
    assert.ok((await page(path)).includes(unavailable!));
  }
  for (const result of ["reserved", "partial", "processing"]) {
    await studio.setSettings({ ...nextEdition, TEST_STATUS: { result } });
    assert.ok((await page(path)).includes(unavailable!));
  }
  await studio.setSettings({ REVIEW });
  const fallback = await page("/account/delete");
  assert.doesNotMatch(fallback, /查詢|雜湊/);
  assert.ok(fallback.includes("送出下架要求") && fallback.includes('href="/#works"'));
  assert.ok((await page(path)).includes(unavailable!));
  await send("retry");
  assert.deepEqual(await studio.askedOfBackEnd(), []);
  await studio.setSettings({ ...enabled, TEST_PUBLICATION_STATUS: { result: "reserved" } });
  assert.equal((await send("check")).headers.get("location"), path);
  assert.deepEqual(await studio.askedOfBackEnd(), []);
  for (const [field, value] of Object.entries({ picture: "other", ink: "dark", shade: "deep", operation: "other" })) {
    const response = await post(path + "/submit", { action: "retry", revision: "2", [field]: value });
    assert.equal(response.status, 400);
  }
  await post(path + "/submit", { action: "retry", revision: "1" });
  assert.deepEqual(await studio.askedOfBackEnd(), []);
  await studio.failMail(true);
  const detail = await page(path);
  assert.ok(detail.includes(mailFailed!) && detail.includes("/faces/d-standin0"));
  assert.ok(detail.includes(block("studio.md", "單件作品的上架結果")[1]!));
  await studio.setSettings(enabled);
  assert.deepEqual(await studio.askedOfBackEnd(), sent);
  await studio.failMail(false);
  await send("retry");
  assert.deepEqual(await studio.mails(), []);
  assert.ok((await page(path)).includes("/faces/d-standin0"));
});

test("a recovered receipt is saved once, independently of a subsequent removal", async () => {
  const path = await draft();
  await studio.setBackEnd("throws");
  await post(path + "/submit", consent);
  const [sent] = await studio.askedOfBackEnd();
  const at = "2026-12-01T03:04:05Z";
  const first = { at, code: "d-standin0", series: null, picture: `faces/${sent!.picture}.png` };
  const current = { state: "unlisted", at, canRestore: false, by: "maintainer", reason: "review" };
  await studio.setBackEnd(null);
  const check = () => page(path);
  for (const mismatch of [{ first: { ...first, picture: `faces/${"0".repeat(64)}.png` } }, { version: 0 }]) {
    await studio.setSettings({ ...enabled, TEST_STATUS: { result: "written", first, current, version: 2, ...mismatch } });
    assert.ok((await check()).includes(unavailable!));
    assert.deepEqual(await studio.mails(), []);
  }
  await studio.setSettings({ ...nextEdition, TEST_STATUS: { result: "written", first, current, version: 2 } });
  await Promise.all([check(), check()]);
  const mails = await studio.mails();
  assert.equal(mails.length, 1);
  const [subject, text] = block("studio-publish.md", "查回結果時已下架");
  assert.equal(mails[0]!.subject, subject);
  assert.ok(mails[0]!.text.includes(text!) && mails[0]!.text.includes("/faces/d-standin0"));
  assert.ok(!mails[0]!.text.includes("可以選用"));
  assert.deepEqual(await studio.askedOfBackEnd(), []);
  assert.ok((await page(path)).includes("下架"));
  await studio.setSettings(enabled);
});

test("an unavailable detail after a recovered receipt still reports failed mail", async () => {
  const path = await draft();
  await studio.setBackEnd("throws");
  await post(path + "/submit", consent);
  const [sent] = await studio.askedOfBackEnd();
  const at = "2026-12-01T03:04:05Z";
  const first = { at, code: "d-standin0", series: null, picture: `faces/${sent!.picture}.png` };
  await studio.setBackEnd(null);
  await studio.setSettings({ ...enabled, TEST_STATUS: { result: "unavailable" },
    TEST_PUBLICATION_STATUS: { result: "written", first, version: 1, current: { state: "listed", at, canRestore: false } } });
  await studio.failMail(true);
  try {
    const detail = await page(path);
    assert.ok(detail.includes(mailFailed!) && detail.includes(unavailable!));
    assert.doesNotMatch(detail, /<form/);
  } finally {
    await studio.failMail(false);
    await studio.setSettings(enabled);
  }
  assert.ok((await page(path)).includes("/faces/d-standin0"));
  assert.deepEqual(await studio.mails(), []);
});

test("a delayed publication success cannot announce a face that has since been removed", async () => {
  await studio.setSettings(enabled);
  const path = await draft();
  const at = "2026-12-01T03:04:05Z";
  const first = { at, code: "d-standin0", series: null, picture: `faces/${createHash("sha256").update(picture).digest("hex")}.png` };
  const current = { state: "unlisted", at, canRestore: false, by: "maintainer", reason: "review" };
  await studio.setSettings({ ...enabled, TEST_STATUS: { result: "written", first, current, version: 2 } });
  try {
    assert.equal((await post(path + "/submit", consent)).headers.get("location"), path);
    assert.ok((await studio.mails())[0]?.text.includes(block("studio-publish.md", "查回結果時已下架")[1]!));
    assert.ok(!(await page(path)).includes('id="copy-face"'));
  } finally {
    await studio.askedOfBackEnd();
    await studio.setSettings(enabled);
  }
});

test("a response contradicting a pending reservation cannot release a draft", async () => {
  const path = await draft();
  await studio.setSettings({ ...enabled, TEST_STATUS: { result: "reserved" } });
  await studio.setBackEnd({ came: "refused", why: "code_taken" });
  const response = await post(path + "/submit", consent);
  assert.ok((await response.text()).includes(failed!));
  assert.equal((await studio.askedOfBackEnd()).length, 1);
  assert.deepEqual(await studio.mails(), []);
  await studio.setSettings(enabled);
  await studio.setBackEnd(null);
});

test("a definite refusal requires a fresh confirmation with a new operation and revision", async () => {
  const path = await draft();
  await studio.setBackEnd({ came: "refused", why: "categories" });
  const refused = await post(path + "/submit", consent);
  assert.equal(refused.status, 409);
  assert.ok((await refused.text()).includes(backToDetails!));
  await studio.setBackEnd(null);
  await post(path + "/submit", consent);
  assert.equal((await studio.askedOfBackEnd()).length, 1);
  await post(path + "/submit", { ...consent, revision: "3" });
  const records = (await studio.stored()).publications.filter(p => p.work === path.split("/").pop());
  assert.deepEqual(records.map(r => r.result).sort(), ["listed", "refused"]);
  assert.notEqual(records[0]!.operation, records[1]!.operation);
  assert.equal((await studio.mails()).length, 1);
});

async function withWorkers(run: (backEnd: TestWorker) => Promise<void>) {
  const local = studio;
  const owner = headers;
  const pair = await startWithBackEnd({ publicationTerms: terms });
  try {
    studio = pair.studio;
    await studio.setClock(time);
    await studio.setAccessCerts(certsOf(key));
    await studio.setSettings(enabled);
    await studio.setBackEnd(null);
    headers = await signup("alice");
    await studio.setBackEnd("real");
    const { backEnd } = pair;
    await backEnd.faces.setCategory("plants", "植物", 1, []);
    await run(backEnd);
  } finally {
    await pair.studio.close();
    studio = local;
    headers = owner;
  }
}

test("a back-end contrast exception closes the operation and releases the draft", async () => {
  await withWorkers(async backEnd => {
    const path = await draft();
    assert.equal((await backEnd.fetch("/__test/faces/fail-measurement", { method: "PUT" })).status, 204);
    const response = await post(path + "/submit", consent);
    assert.equal(response.status, 409);
    assert.ok((await response.text()).includes(backToDetails!));
    const stored = await studio.stored();
    assert.deepEqual(stored.publications.map(p => p.result), ["refused"]);
    assert.equal(stored.works[0]?.state, "draft");
    assert.equal(stored.works[0]?.revision, 3);
    assert.equal((await post(path, { name: "修改", step: "details", ink: "light", shade: "standard", subject: "plants", revision: "3" })).status, 303);
    assert.equal((await studio.stored()).works[0]?.name, "修改");
    assert.deepEqual((await backEnd.faces.now()).faces, []);
    assert.deepEqual(await backEnd.files("faces/"), []);
    assert.deepEqual(await studio.mails(), []);
  });
});

test("copying a published work verifies the source, charges once and requires a separate grant", async () => {
  await withWorkers(async backEnd => {
    const path = await draft();
    assert.equal((await post(path + "/submit", consent)).headers.get("Location"), path);
    await studio.mails();
    const [beforeRename] = (await backEnd.faces.now()).faces;
    const renameForm = await page(path + "/rename");
    const version = /name="version" value="([0-9]+)"/.exec(renameForm)?.[1];
    assert.ok(version);
    assert.equal((await post(path + "/rename", { version, name: "星夜" })).headers.get("Location"), path + "#rename");
    const [original] = (await backEnd.faces.now()).faces;
    assert.ok(original);
    assert.deepEqual(original, { ...beforeRename, name: "星夜" });
    const holder = cardStarting(CARD_A);
    await backEnd.setVerifier("stand-in");
    await pagesWorld(backEnd, "2026-12-01", [r("2026-12-01", holder, "threads:bob")]);
    await backEnd.faces.choose(holder, original.code);
    const holderRender = async () => {
      const { page: html } = await getPage(backEnd, `/p/${CARD_A}`);
      const imagePath = new RegExp(`/p/${CARD_A}/card.png\\?v=[a-f0-9]+`).exec(html)?.[0];
      assert.ok(imagePath);
      const image = await backEnd.fetch(imagePath);
      assert.equal(image.status, 200);
      return [html.match(/<div class="proof-card.*?\n<\/div>\n<\/div>/s)?.[0], imagePath, createHash("sha256").update(new Uint8Array(await image.arrayBuffer())).digest("hex")];
    };
    const proof = await holderRender();
    assert.ok(proof[0]?.includes(original.sha256));
    const key = faceKey(original.sha256);
    const [file] = await backEnd.files(key);
    assert.ok(file);
    const copyPath = path + "/copy";
    const form = await page(path + "?state=listed");
    assert.ok(form.includes(`action="${copyPath}?state=listed"`));
    const operation = /name="operation" value="([0-9a-f-]+)"/.exec(form)?.[1];
    assert.ok(operation);
    await studio.setBackEnd(null);
    const bob = await signup("bob");
    await studio.setBackEnd("real");
    assert.equal((await post(copyPath, { operation }, bob)).status, 404);
    assert.equal((await post(copyPath, { operation, code: original.code })).status, 400);
    const allowance = () => studio.fetch("/works/upload", { headers }).then(r => r.json() as Promise<{ today: number; drafts: number }>);
    const before = await allowance();

    await backEnd.putFile(key, "wrong", FACE_CACHE, "image/png");
    const noPicture = await post(copyPath + "?state=listed", { operation });
    assert.equal(noPicture.status, 503);
    const failure = await noPicture.text();
    assert.ok(failure.includes(`#work-${path.split("/").at(-1)}`) || failure.includes(path + "?state=listed"));
    assert.ok(failure.includes(failed!));
    assert.doesNotMatch(failure, /<form|重試複製/);
    assert.ok(!failure.includes(operation));
    assert.equal((await allowance()).today, before.today);
    await backEnd.putFile(key, file.bytes, FACE_CACHE, "image/png");

    const [first, replay] = await Promise.all([post(copyPath, { operation }), post(copyPath, { operation })]);
    assert.equal(first.status, 303);
    assert.equal(replay.status, 303);
    const copied = first.headers.get("Location")!;
    assert.match(copied, /^\/works\/[0-9a-f]{32}$/);
    assert.notEqual(copied, path);
    assert.equal(replay.headers.get("Location"), copied);
    const receipt = path + "?state=listed&copy=" + operation;
    assert.equal((await studio.fetch(receipt, { headers })).headers.get("Location"), copied);
    assert.equal((await studio.fetch(receipt, { headers: bob })).status, 404);
    assert.ok((await page(path + "?copy=" + crypto.randomUUID())).includes(copyPath));
    assert.equal((await allowance()).today, before.today - 1);
    assert.deepEqual((await backEnd.faces.now()).faces, [original]);
    const details = await page(copied + "/submit");
    assert.doesNotMatch(details, /name="(?:rights|agree)"[^>]*\bchecked\b/);
    assert.equal((await post(copied, { name: "新作品", ink: "light", shade: "standard", subject: "plants" })).status, 303);
    assert.ok((await post(copied + "/submit", { ...consent, code: original.code })).status >= 400);
    assert.equal((await post(copied + "/submit", consent)).headers.get("Location"), copied);
    const faces = (await backEnd.faces.now()).faces;
    const other = faces.find(face => face.code !== original.code);
    assert.ok(other);
    assert.equal(other.sha256, original.sha256);
    assert.deepEqual(faces.find(face => face.code === original.code), original);
    assert.deepEqual((await backEnd.files(key))[0]?.bytes, file.bytes);
    const cycle = async (work: string) => {
      assert.equal((await post(work + "/takedown", { action: "confirm", version: "1" })).headers.get("Location"), work);
      assert.deepEqual((await backEnd.files(key))[0]?.bytes, file.bytes);
      const relist = work + "/relist";
      assert.equal((await post(relist, relistFields(await page(relist)))).headers.get("Location"), work);
      assert.deepEqual(await holderRender(), proof);
    };
    await cycle(copied);

    const edited = (await post(copyPath, { operation: crypto.randomUUID() })).headers.get("Location")!;
    assert.equal((await uploadFile(studio, edited + "/picture?revision=1", await lightPicture(), { ...same, ...headers })).status, 303);
    assert.equal((await post(edited, { name: "晨光", ink: "dark", shade: "none", subject: "plants" })).status, 303);
    assert.equal((await post(edited + "/submit", { ...consent, revision: "3" })).headers.get("Location"), edited);
    const modified = (await backEnd.faces.now()).faces.find(face => face.name === "晨光");
    assert.ok(modified && modified.sha256 !== original.sha256 && modified.ink === "dark" && modified.shade === "none");
    await cycle(edited);
    assert.deepEqual((await backEnd.faces.now()).faces.find(face => face.code === original.code), original);
    assert.deepEqual(await holderRender(), proof);
    assert.equal((await post(copyPath, { operation })).headers.get("Location"), copied);

    let last = "";
    for (let i = 0; i < WORKS_MOST; i++) {
      const added = await uploadFile(studio, "/works", picture, { ...same, ...headers });
      assert.equal(added.status, 303);
      last = added.headers.get("Location")!;
    }
    const capacity = await allowance();
    assert.equal(capacity.drafts, 0);
    const noDraftRoom = await post(copyPath, { operation: crypto.randomUUID() });
    assert.equal(noDraftRoom.status, 409);
    assert.ok((await noDraftRoom.text()).includes(WORK_PROBLEMS.works));
    assert.deepEqual(await allowance(), capacity);
    assert.equal((await post(last + "/delete", { confirm: "yes", revision: "1" })).status, 303);

    const { today } = await allowance();
    for (let i = 0; i < today; i++) assert.equal((await post("/works", {})).status, 400);
    const full = await post(copyPath, { operation: crypto.randomUUID() });
    assert.equal(full.status, 429);
    assert.ok((await full.text()).includes(WORK_PROBLEMS.uploads));
    assert.equal((await allowance()).today, 0);
    assert.equal((await backEnd.faces.now()).faces.length, 3);

    await studio.setSettings({ REVIEW });
    assert.ok(!(await page(path)).includes(`action="${copyPath}"`));
    assert.equal((await post(copyPath, { operation })).status, 404);
  });
});

test("the bound Workers publish the exact preview with no review, including ink after white", async () => {
  await withWorkers(async backEnd => {
    const added = await uploadFile(studio, "/works", await lightPicture(), { ...same, ...headers });
    const path = added.headers.get("location")!;
    assert.equal((await post(path, { name: "白天", ink: "light", shade: "deep", subject: "plants", series: "new", series_name: "海邊" })).status, 303);
    assert.equal((await post(path, { revision: "2", step: "canvas", appearance: "ink" })).status, 303);
    assert.equal((await backEnd.faces.now()).faces.length, 0);
    const result = await post(path + "/submit", { ...consent, revision: "3" });
    assert.equal(result.headers.get("location"), path, await result.text());
    const { faces, series } = await backEnd.faces.now();
    const face = faces[0]!;
    assert.equal(faces.length, 1);
    assert.deepEqual([face.name, face.credit, face.ink, face.shade, face.licence], ["白天", "@alice", "dark", "none", "face-terms"]);
    assert.deepEqual(series, [{ code: face.series, name: "海邊", designer: face.designer }]);
    assert.ok((await page(path)).includes("/faces/" + face.code));
    assert.equal((await studio.mails()).length, 1);
    // Lose the back end's acknowledgement after the public line was written.
    // This work has its own PNG. The public line must keep both sizes available.
    const second = await draft();
    await backEnd.faces.failWrites("unconfirmed");
    try {
      const response = await post(second + "/submit", consent);
      assert.ok((await response.text()).includes(failed!));
    } finally {
      await backEnd.faces.failWrites(false);
    }
    const pictures = await backEnd.files("faces/");
    assert.equal(pictures.filter(f => f.contentType === "image/png").length, 4);
    assert.equal((await post(second + "/submit", { action: "check", revision: "2" })).headers.get("location"), second);
    assert.deepEqual(await studio.mails(), []);
    await Promise.all([page(second), page(second)]);
    const listed = (await backEnd.faces.now()).faces;
    assert.equal(listed.length, 2);
    const recovered = listed.find(f => f.name === "夜晚")!;
    assert.ok((await page(second)).includes("/faces/" + recovered.code));
    const mails = await studio.mails();
    assert.equal(mails.length, 1);
    assert.ok(mails[0]!.text.includes("/faces/" + recovered.code));

    const card = cardStarting(CARD_A);
    await backEnd.faces.choose(card, face.code);
    // A request made before cutover is still actionable by its public code.
    await studio.setSettings({ REVIEW });
    assert.equal((await post(path + "/takedown", {})).status, 303);
    const [request] = await studio.mails();
    assert.equal(request?.to, REVIEW.notify_to);
    assert.ok(request.text.includes(face.code));
    await studio.setSettings(enabled);
    const publicFile = (await backEnd.files("faces/index.jsonl"))[0]!.bytes;
    assert.equal((await post("/account/delete", { confirm: "yes" })).status, 303);
    assert.deepEqual((await studio.stored()).publications, []);
    assert.deepEqual((await backEnd.faces.now()).faces, listed);
    assert.deepEqual((await backEnd.files("faces/index.jsonl"))[0]!.bytes, publicFile);
    assert.equal(await backEnd.faces.unlist(face.code), "done");
    await studio.setBackEnd(null);
    headers = await signup("bob");
    await studio.setBackEnd("real");
    assert.equal((await studio.fetch(path, { headers })).status, 404);
    assert.equal((await post(second + "/submit", { action: "retry", revision: "2" })).status, 404);
    await post((await draft()) + "/submit", { ...consent, publish: "bob" });
    const after = (await backEnd.faces.now()).faces;
    assert.equal(after.length, 3);
    assert.equal(new Set(after.map(f => f.code)).size, 3);
    assert.ok(after.find(f => f.code === face.code)?.unlistedAt);
    assert.ok(after.some(f => f.designer !== face.designer && f.credit === "@bob"));
    const choice = await backEnd.fetch("/__test/faces/chosen", { method: "POST", body: card });
    assert.equal(await choice.json(), face.code);
  });
});

const [open, count, , fallback, restored, licence, cache, cancel, confirm] = block("studio.md", "自行下架");
const changed = block("studio.md", "作品的錯誤訊息").at(-3);

test("only the owner can confirm the impact of the current listing, without a usage or mail prerequisite", async () => {
  await withWorkers(async backEnd => {
    const path = await draft();
    assert.equal((await post(path + "/submit", consent)).status, 303);
    await studio.mails();
    const detail = await page(path);
    for (const line of [open, count!.replace("N", "0"), fallback, restored, licence, cache, cancel, confirm]) {
      assert.ok(detail.includes(line!), line);
    }
    const request = path + "/takedown";
    const fields = { action: "confirm", version: "1" };
    assert.equal((await post(request, {})).status, 400);
    assert.equal((await post(request, { ...fields, reason: "copyright" })).status, 400);
    assert.equal((await post(request, { ...fields, version: "3" })).status, 409);
    await studio.setBackEnd(null);
    const bob = await signup("bob");
    const unconfirmed = await signup("carol", false);
    await studio.setBackEnd("real");
    assert.equal((await post(request, fields, bob)).status, 404);
    assert.equal((await post(request, fields, unconfirmed)).headers.get("location"), "/");
    await studio.setSettings({ REVIEW });
    assert.ok((await page(path)).includes(block("studio.md", "要求下架")[1]!.slice(2, -2)));
    assert.equal((await post(request, fields)).status, 400);
    await studio.setSettings(enabled);
    assert.equal((await backEnd.faces.now()).faces[0]?.unlistedAt, null);
    const done = await post(request + "?state=listed", fields);
    assert.equal(done.headers.get("location"), path + "?state=listed", await done.text());
    assert.ok((await backEnd.faces.now()).faces[0]?.unlistedAt);
    for (const url of [path, "/?state=unlisted"]) assert.ok((await page(url)).includes(block("studio.md", "單件作品的上架結果")[3]!));
    assert.equal((await post(request, fields)).status, 303);
    assert.deepEqual(await studio.mails(), []);
  });
});

test("a lost public append settles on reopening after self-publication resumes", async () => {
  await withWorkers(async backEnd => {
    const path = await draft();
    assert.equal((await post(path + "/submit", consent)).status, 303);
    const send = (action: string) => post(path + "/takedown", { action, version: "1" });
    await backEnd.faces.failWrites("unconfirmed");
    const pending = await (await send("confirm")).text();
    await backEnd.faces.failWrites(false);
    assert.ok(pending.includes(failed!));
    assert.doesNotMatch(pending, /查詢下架|重試下架/);
    const appended = (await backEnd.files("faces/index.jsonl"))[0]!.bytes;
    await studio.setSettings({ REVIEW });
    assert.doesNotMatch(await page("/account/delete"), /查詢|雜湊/);
    assert.ok((await page(path)).includes(unavailable!));
    for (const action of ["check", "retry", "confirm"]) assert.equal((await send(action)).status, 400);
    assert.equal((await backEnd.faces.now()).faces[0]!.unlistedAt, null);
    await studio.setSettings(enabled);
    assert.equal((await send("retry")).status, 400);
    assert.ok((await page(path)).includes(block("studio.md", "單件作品的上架結果")[3]!));
    assert.ok((await backEnd.faces.now()).faces[0]!.unlistedAt);
    assert.deepEqual((await backEnd.files("faces/index.jsonl"))[0]!.bytes, appended);
    assert.ok((await (await post(path + "/takedown", { action: "confirm", version: "3" })).text()).includes(changed!));
  });
});

test("the owner can resume a failed picture withdrawal without a second public line", async () => {
  await withWorkers(async backEnd => {
    const path = await draft();
    assert.equal((await post(path + "/submit", consent)).status, 303);
    const send = (action: string) => post(path + "/takedown", { action, version: "1" });
    await backEnd.faces.failWrites("delete");
    assert.ok((await (await send("confirm")).text()).includes(failed!));
    await backEnd.faces.failWrites(false);
    const before = (await backEnd.files("faces/index.jsonl"))[0]!.bytes;
    assert.ok((await backEnd.faces.now()).faces[0]!.unlistedAt);
    assert.equal((await send("check")).status, 400);
    assert.ok((await backEnd.files("faces/")).some(f => f.key.endsWith(".png")));
    assert.ok((await page(path)).includes(block("studio.md", "單件作品的上架結果")[3]!));
    assert.ok(!(await backEnd.files("faces/")).some(f => f.key.endsWith(".png")));
    assert.deepEqual((await backEnd.files("faces/index.jsonl"))[0]!.bytes, before);
  });
});

test("disabling a designer invalidates a previously opened confirmation", async () => {
  await withWorkers(async backEnd => {
    const path = await draft();
    assert.equal((await post(path + "/submit", consent)).status, 303);
    assert.ok((await page(path)).includes(confirm!));
    assert.equal((await disableDesigner()).status, 303);
    assert.equal((await post(path + "/takedown", { version: "1", action: "confirm" })).headers.get("location"), "/login");
    assert.equal((await backEnd.faces.now()).faces[0]?.unlistedAt, null);
  });
});

function relistFields(form: string) {
  const value = (name: string) => new RegExp('name="' + name + '" value="([^"]+)"').exec(form)![1]!;
  return { ...consent, revision: value("revision"), version: value("version"), restoreVersion: value("restoreVersion"), subject: "plants" };
}

test("relisting takes fresh consent for the exact removal, topics and terms and mails once", async () => {
  await withWorkers(async backEnd => {
    const path = await draft();
    assert.equal((await post(path + "/submit", consent)).status, 303);
    await studio.mails();
    const remove = (version: string) => post(path + "/takedown", { action: "confirm", version });
    const url = path + "/relist?state=unlisted";
    assert.equal((await remove("1")).status, 303);
    assert.ok((await page(path + "?state=unlisted")).includes(url));
    const form = await page(url);
    const copy = block("studio-publish.md", "重新上架");
    for (const line of copy) assert.ok(form.includes(line), line);
    const fields = relistFields(form);
    const { subject, ...unchecked } = fields;
    assert.ok(subject && (await (await post(url, unchecked)).text()).includes('role="alert">' + copy[3]));
    for (const box of ["agree", "rights"]) assert.ok(form.includes('name="' + box + '" value="yes" required>'));
    for (const paragraph of publicationText) assert.ok(form.includes("<p>" + paragraph + "</p>"));
    for (const patch of [{ rights: "" }, { agree: "" }, { version: "1" }, { revision: "2" }, { publish: "bob" },
      { terms: TERMS_SHA256 }, { subject: "" }, { subject: "official" }, { picture: "different" }] as Record<string, string>[]) {
      assert.ok((await post(url, { ...fields, ...patch })).status >= 400);
    }
    await studio.setBackEnd(null);
    const other = await signup("bob");
    const waiting = await signup("carol", false);
    await studio.setBackEnd("real");
    assert.equal((await post(url, fields, other)).status, 404);
    assert.equal((await post(url, fields, waiting)).headers.get("location"), "/");
    await studio.setSettings({ REVIEW });
    assert.ok(!(await page(path)).includes("/relist"));
    assert.ok((await post(url, fields)).status >= 400);
    await studio.setSettings(enabled);
    assert.equal((await studio.stored()).publications.length, 1);
    assert.ok((await backEnd.faces.now()).faces[0]?.unlistedAt);
    const both = await Promise.all([post(url, fields), post(url, fields)]);
    assert.ok(both.some(r => r.headers.get("location") === path + "?state=unlisted"));
    assert.equal((await backEnd.faces.now()).faces[0]?.unlistedAt, null);
    assert.equal((await studio.mails()).length, 1);
    assert.equal((await remove("3")).status, 303);
    assert.equal((await post(url, fields)).status, 409);
    assert.ok((await backEnd.faces.now()).faces[0]?.unlistedAt);
    assert.deepEqual((await studio.stored()).publications.map(p => p.result).sort(), ["listed", "relisted"]);
    assert.deepEqual(await studio.mails(), []);
  });
});

const updated = [...publicationText, "新版條款。"];
const nextEdition = { REVIEW, publicationText: updated, SELF_PUBLISH_TERMS_SHA256: createHash("sha256").update(updated.join("")).digest("hex") };

test("an unwritten relisting cannot reuse consent when only the studio has updated terms", async () => {
  await withWorkers(async backEnd => {
    const path = await draft();
    assert.equal((await post(path + "/submit", consent)).status, 303);
    // Keep the shared picture public so the failed PUT is the listing itself.
    assert.equal((await post((await draft()) + "/submit", consent)).status, 303);
    await studio.mails();
    assert.equal((await post(path + "/takedown", { action: "confirm", version: "1" })).status, 303);
    const url = path + "/relist";
    const fields = relistFields(await page(url));
    await backEnd.faces.failWrites("before");
    try {
      assert.ok((await (await post(url, fields)).text()).includes(failed!));
    } finally {
      await backEnd.faces.failWrites(false);
    }
    await studio.setSettings(nextEdition);
    assert.equal((await post(url, { action: "retry", revision: fields.revision })).headers.get("location"), path);
    assert.ok((await page(path)).includes(block("studio.md", "單件作品的上架結果")[3]!));
    assert.ok((await (await post(url, fields)).text()).includes(changed!));
    assert.equal((await backEnd.faces.now()).faces.filter(f => f.unlistedAt).length, 1);
    assert.deepEqual((await studio.stored()).publications.map(p => p.result).sort(), ["listed", "listed", "refused"]);
    assert.deepEqual(await studio.mails(), []);
    const form = await page(url);
    assert.ok(form.includes(nextEdition.SELF_PUBLISH_TERMS_SHA256));
    assert.ok(!form.includes(" checked required"));
  });
});

test("a credit changed only at the back end invalidates the form and hides the old signature", async () => {
  await withWorkers(async backEnd => {
    const path = await draft();
    assert.equal((await post(path + "/submit", consent)).status, 303);
    assert.equal((await post(path + "/takedown", { action: "confirm", version: "1" })).status, 303);
    const url = path + "/relist";
    const fields = relistFields(await page(url));
    const { designer } = (await backEnd.faces.now()).faces[0]!;
    await backEnd.setVerifier("stand-in");
    await backEnd.setClock(START);
    await mustSubmit(backEnd, await sub(backEnd, newCard(), await publishG3(backEnd), "threads:bob"), "threads first");
    const changed = await backEnd.fetch("/__test/faces/change-designer-threads", { method: "POST", body: JSON.stringify([designer, "bob"]) });
    assert.equal(await changed.json(), "saved");
    assert.equal((await post(url, fields)).status, 409);
    assert.ok(!(await page(path)).includes(url));
    assert.equal((await studio.stored()).publications.length, 1);
    assert.ok((await backEnd.faces.now()).faces[0]!.unlistedAt);
  });
});

test("relisting recovers the original grant after a lost append without another line or mail", async () => {
  await withWorkers(async backEnd => {
    const path = await draft();
    assert.equal((await post(path + "/submit", consent)).status, 303);
    await studio.mails();
    assert.equal((await post(path + "/takedown", { action: "confirm", version: "1" })).status, 303);
    const url = path + "/relist";
    const fields = relistFields(await page(url));
    const { revision } = fields;
    await backEnd.faces.failWrites("unconfirmed");
    try {
      assert.ok((await (await post(url, fields)).text()).includes(failed!));
    } finally {
      await backEnd.faces.failWrites(false);
    }
    await studio.setSettings(nextEdition);
    const before = (await backEnd.files("faces/index.jsonl"))[0]!.bytes;
    assert.equal((await post(url, { action: "check", revision })).headers.get("location"), path);
    assert.ok((await backEnd.faces.now()).faces[0]!.unlistedAt);
    assert.deepEqual(await studio.mails(), []);
    await Promise.all([page(path), page(path)]);
    assert.equal((await backEnd.faces.now()).faces[0]!.unlistedAt, null);
    assert.deepEqual((await backEnd.files("faces/index.jsonl"))[0]!.bytes, before);
    assert.equal((await studio.mails()).length, 1);
    const stored = await studio.stored();
    const grant = stored.publications.find(p => p.result === "relisted")!;
    assert.equal(grant.confirmed, time.getTime());
    assert.equal(grant.terms, terms);
    assert.equal(grant.revision, Number(revision));
    assert.equal(stored.publications.length, 2);
  });
});

test("an unwritten publication needs fresh consent after the studio changes terms, even with the old back end", async () => {
  await withWorkers(async backEnd => {
    const path = await draft();
    const url = path + "/submit";
    await studio.setBackEnd("throws");
    await post(url, consent);
    const original = (await studio.stored()).publications;
    await studio.setBackEnd("real");
    await studio.setSettings(nextEdition);
    for (const action of ["check", "retry"]) {
      const result = await post(url, { action, revision: "2" });
      assert.equal(result.headers.get("location"), path);
      assert.deepEqual((await studio.stored()).publications, original);
    }
    assert.ok((await page(path)).includes("work-editor"));
    const form = await page(url);
    assert.ok(form.includes(nextEdition.SELF_PUBLISH_TERMS_SHA256));
    for (const box of ["rights", "agree"]) assert.ok(form.includes('name="' + box + '" value="yes" required>'));
    assert.equal((await studio.stored()).publications[0]?.result, "refused");
    await post(url, consent);
    await post(url, { ...consent, revision: "3", terms: nextEdition.SELF_PUBLISH_TERMS_SHA256, agree: "" });
    assert.equal((await studio.stored()).publications.length, 1);
    assert.deepEqual((await backEnd.faces.now()).faces, []);
    assert.deepEqual(await backEnd.files("faces/"), []);
    assert.deepEqual(await studio.mails(), []);
  });
});

for (const removal of ["delete", "disable"]) {
  test(`${removal} during publication removes the grant before a late success can notify or restore the work`, async () => {
    await withWorkers(async () => {
      const path = await draft();
      await studio.setBackEnd("waits");
      const response = post(path + "/submit", consent);
      try {
        const deadline = Date.now() + 10_000;
        while (!(await studio.askedOfBackEnd()).length) {
          assert.ok(Date.now() < deadline, "publication reached the back end");
          await new Promise(resolve => setTimeout(resolve, 10));
        }
        assert.equal((await studio.stored()).publications[0]?.result, "pending");
        const result = removal === "delete" ? await post("/account/delete", { confirm: "yes" })
          : await disableDesigner();
        assert.equal(result.status, 303);
      } finally {
        const hash = createHash("sha256").update(picture).digest("hex");
        await studio.setBackEnd({ release: { came: "listed", code: "d-standin0", series: null, picture: `faces/${hash}.png`, at: "2026-12-01T03:04:05Z" } });
        await response;
      }
      const stored = await studio.stored();
      for (const table of ["accounts", "sessions", "codes", "email_changes", "threads_confirmations", "unresolved_threads",
        "works", "pictures", "publications", "series", "draft_uploads"] as const) {
        assert.deepEqual(stored[table], [], table);
      }
      const hash = createHash("sha256").update("studio-disabled\nalice@example.com").digest("hex");
      assert.deepEqual(stored.disabled, [{ hash, at: time.getTime() }]);
      assert.equal((await post(path + "/submit", { action: "retry", revision: "2" })).headers.get("location"), "/login");
      assert.deepEqual(await studio.mails(), []);
    });
  });
}

test("a removal between a relisting and its reply changes the notification", async () => {
  await studio.setSettings(enabled);
  await studio.setBackEnd(null);
  const path = await draft();
  assert.equal((await post(path + "/submit", consent)).status, 303);
  await studio.mails();
  assert.equal((await post(path + "/takedown", { action: "confirm", version: "1" })).status, 303);
  const url = path + "/relist";
  const fields = relistFields(await page(url));
  await studio.setSettings({ ...enabled, TEST_REMOVED_AFTER_RELIST: true });
  assert.equal((await post(url, fields)).status, 303);
  const mails = await studio.mails();
  assert.equal(mails.length, 1);
  assert.ok(mails[0]!.text.includes(block("studio-publish.md", "查回結果時已下架")[1]!));
});

test("rename pairs the current public name with its version even when the private read came first", async () => {
  await studio.setSettings(enabled);
  await studio.setBackEnd(null);
  const path = await draft();
  assert.equal((await post(path + "/submit", consent)).status, 303);
  const at = time.toISOString().replace(".000Z", "Z");
  const first = { at, code: "d-standin0", series: null, picture: `faces/${createHash("sha256").update(picture).digest("hex")}.png` };
  const current = { state: "listed", at, canRestore: false };
  // A second tab sees no write before the first tab's rename reaches the back end.
  await studio.setSettings({ ...enabled, TEST_RENAME_LOST: true });
  assert.ok((await (await post(path + "/rename", { name: "夏夜", version: "1" })).text()).includes(failed!));
  assert.ok((await page(path)).includes("<h1>夜晚</h1>"));
  const topics = { version: "a".repeat(64), choices: originalTopics, selected: ["plants"] };
  await studio.setSettings({ ...enabled, TEST_STATUS: { result: "written", first, current, version: 1, topics, rename: { version: 2, name: "夏夜" } } });
  try {
    assert.ok((await page(path)).includes("<h1>夏夜</h1>"));
    assert.ok((await page("/")).includes("夏夜"));
    assert.ok((await page(path + "/topics")).includes("<h2>夏夜</h2>"));
    const form = await page(path + "/rename");
    assert.ok(form.includes('name="version" value="2"') && form.includes('name="name" value="夏夜"'));
  } finally {
    await studio.setSettings(enabled);
  }
});

test("a pending unlisting stays reachable while a rename is unresolved", async () => {
  await withWorkers(async backEnd => {
    const path = await draft();
    await post(path + "/submit", consent);
    await backEnd.faces.failWrites("before");
    try {
      await post(path + "/rename", { version: "1", name: "夏夜" });
      await post(path + "/takedown", { version: "1", action: "confirm" });
    } finally {
      await backEnd.faces.failWrites(false);
    }
    assert.equal((await post(path + "/takedown", { version: "1", action: "retry" })).status, 400);
    const settled = await page(path);
    assert.ok(settled.includes(block("studio.md", "單件作品的上架結果")[3]!));
    assert.doesNotMatch(settled, /查詢|重試|name="operation"/);
    assert.ok(!(await page(path)).includes(path + "/rename"));
  });
});

test("rename is owner-only, requires the current listed version and preserves the private detail after a lost reply", async () => {
  await withWorkers(async backEnd => {
    const path = await draft();
    const url = path + "/rename?state=listed";
    assert.equal((await post(path + "/submit", consent)).status, 303);
    await studio.mails();
    assert.ok((await page(path + "?state=listed")).includes(url));
    const form = await page(url);
    const [title, warning, label, hint, save, refused] = block("studio-publish.md", "修改作品名稱");
    for (const line of [title, warning, label, hint, save]) assert.ok(form.includes(line!), line);
    const edit = { version: "1", name: "夏夜" };
    await studio.setBackEnd(null);
    const other = await signup("bob");
    const waiting = await signup("carol", false);
    await studio.setBackEnd("real");
    assert.equal((await post(url, edit, other)).status, 404);
    assert.equal((await post(url, edit, waiting)).headers.get("location"), "/");
    await studio.setSettings({ REVIEW });
    assert.ok(!(await page(path)).includes("/rename"));
    assert.equal((await post(url, edit)).status, 404);
    await studio.setSettings(enabled);
    for (const name of ["", " 前", "後 ", "甲\n乙", "🌙".repeat(41)]) {
      const res = await post(url, { ...edit, name });
      assert.equal(res.status, 400);
      assert.ok((await res.text()).includes(hint!));
    }
    assert.equal((await post(url, { ...edit, shade: "deep" })).status, 400);
    const stale = await post(url, { ...edit, version: "2" });
    assert.equal(stale.status, 409);
    assert.ok((await stale.text()).includes(refused!));
    await backEnd.faces.failWrites("unconfirmed");
    try {
      assert.ok((await (await post(url, edit)).text()).includes(failed!));
    } finally {
      await backEnd.faces.failWrites(false);
    }
    const before = (await backEnd.files("faces/index.jsonl"))[0]!.bytes;
    assert.equal((await backEnd.faces.now()).faces[0]!.name, "夜晚");
    const reopened = await page(path);
    assert.match(reopened, /<h1>夏夜<\/h1>/);
    const copyForm = /<form id="copy-work"[^>]*>[^]*?<\/form>/.exec(reopened)?.[0];
    assert.ok(copyForm?.includes('name="operation"'));
    assert.doesNotMatch(reopened.replace(copyForm!, ""), /查詢改名結果|重試這次改名|name="operation"/);
    assert.deepEqual((await backEnd.files("faces/index.jsonl"))[0]!.bytes, before);
    assert.equal((await backEnd.faces.now()).faces[0]!.name, edit.name);
    assert.ok((await page(path)).includes("<h1>夏夜</h1>"));
    assert.ok((await page("/")).includes(edit.name));
    assert.equal((await post(url, { ...edit, name: "春" })).status, 409);
    assert.equal((await post(url, { version: "2", name: "🌙".repeat(40) })).status, 303);
    assert.equal((await post(path + "/takedown", { version: "1", action: "confirm" })).status, 303);
    assert.ok(!(await page(path)).includes("/rename"));
    assert.equal((await post(url, { ...edit, version: "4" })).status, 409);
    assert.deepEqual(await studio.mails(), []);
  });
});

const topicVersion = (body: string) => /name="version" value="([a-f0-9]{64})"/.exec(body)![1]!;
type CategoryDraft = { code: string; name: string; description: string; topic: boolean; faces: string[] };

test("listed topics follow the admin catalogue and change only the owner's open memberships", async () => {
  await withWorkers(async backEnd => {
    const path = await draft();
    const url = path + "/topics?state=listed";
    assert.equal((await post(path + "/submit", consent)).status, 303);
    await studio.mails();
    const original = (await backEnd.faces.now()).faces[0]!;
    const { code } = original;
    const card = cardStarting(CARD_A);
    await backEnd.faces.choose(card, code);
    const history = (await backEnd.files("faces/index.jsonl"))[0]!.bytes;
    const origin = "https://" + ADMIN.host;
    const settings = origin + "/admin/face-settings";
    await backEnd.setClock(START);
    await backEnd.setAccessCerts(certsOf(key));
    const admin = { Origin: origin, "Cf-Access-Jwt-Assertion": await accessJwt(key, maintainerClaims(START)), "Content-Type": "application/x-www-form-urlencoded" };
    const arrange = async (action: string, body: string) => {
      const response = await backEnd.fetch(settings + "/" + action, { headers: admin, method: "POST", redirect: "manual", body });
      assert.equal(response.status, 303, (await response.text()).slice(0, 120));
    };
    const save = async (edit: (draft: CategoryDraft[]) => void) => {
      const data = await backEnd.fetch(settings + "/data", { headers: admin });
      assert.equal(data.status, 200);
      const { lists: base } = await data.json() as { lists: CategoryDraft[] };
      const draft = structuredClone(base);
      edit(draft);
      const response = await backEnd.fetch(settings + "/data", {
        headers: { ...admin, "Content-Type": "application/json" }, method: "POST", body: JSON.stringify({ base, draft }),
      });
      assert.equal(response.status, 200, await response.text());
    };
    const send = (revision: string, subjects: string[]) => {
      const fields = new URLSearchParams({ version: revision });
      for (const s of subjects) fields.append("subject", s);
      return studio.fetch(url, { method: "POST", headers: { ...headers, ...same, "Content-Type": "application/x-www-form-urlencoded" }, body: fields.toString() });
    };
    assert.ok((await page(path + "?state=listed")).includes(url));
    const first = topicVersion(await page(url));
    await save(draft => draft.push({ code: "birds", name: "Birds", description: "", topic: false, faces: [] }));
    await arrange("category/submissions", "code=birds&open=yes");
    assert.equal((await send(first, ["plants"])).status, 409);
    const beforeRename = topicVersion(await page(url));
    await save(draft => {
      draft.find(c => c.code === "birds")!.name = "鳥類";
      draft.push({ code: "politics", name: "Politics", description: "", topic: false, faces: [code] });
      draft.find(c => !c.code)!.faces.push(code);
    });
    assert.equal((await send(beforeRename, ["birds"])).status, 409);
    const form = await page(url);
    assert.ok(form.includes('value="birds"> 鳥類') && form.includes('value="plants" checked'));
    assert.ok(!form.includes("politics") && !form.includes("Politics"));
    const current = topicVersion(form);
    const before = await backEnd.faces.now();
    await studio.setBackEnd(null);
    const other = await signup("bob");
    await studio.setBackEnd("real");
    assert.equal((await post(url, { version: current, subject: "birds" }, other)).status, 404);
    await studio.setSettings({ REVIEW });
    assert.ok(!(await page(path)).includes("/topics"));
    assert.equal((await post(url, { version: current, subject: "birds" })).status, 404);
    await studio.setSettings(enabled);
    for (const field of ["picture", "ink", "shade", "default", "category", "code", "designer", "series"]) {
      assert.equal((await post(url, { version: current, subject: "birds", [field]: "other" })).status, 400);
    }
    assert.equal((await send(current, [])).status, 400);
    for (const values of [["plants", "plants"], ["birds", "politics"], ["unknown"]]) {
      assert.equal((await send(current, values)).status, 409);
    }
    assert.deepEqual(await backEnd.faces.now(), before);
    const saved = await send(current, ["plants", "birds"]);
    assert.equal(saved.headers.get("location"), path + "?state=listed#topics", await saved.text());
    assert.equal((await send(current, ["plants"])).status, 409);
    assert.ok((await page(path)).includes("植物、鳥類"));
    const latest = topicVersion(await page(url));
    await arrange("category/submissions", "code=plants&open=no");
    assert.equal((await send(latest, ["birds"])).status, 409);
    assert.equal((await send(topicVersion(await page(url)), ["birds"])).status, 303);
    const now = await backEnd.faces.now();
    assert.deepEqual(now, { ...before, categories: before.categories.map(c => c.code === "birds" ? { ...c, faces: [code] } : c) });
    const settingsData = await backEnd.fetch(settings + "/data", { headers: admin });
    assert.equal(settingsData.status, 200);
    const { lists } = await settingsData.json() as { lists: { code: string; topic: boolean; faces: string[] }[] };
    const memberships = lists.filter(list => list.code && list.faces.includes(code));
    assert.deepEqual(memberships.map(list => list.code), ["plants", "birds", "politics"]);
    assert.deepEqual(memberships.filter(list => list.topic).map(list => list.code), ["birds"]);
    const catalogue = await (await backEnd.fetch("/api/v1/faces")).json() as { categories: { code: string; faces: string[] }[] };
    assert.deepEqual(catalogue.categories.filter(c => c.faces.includes(code)).map(c => c.code), memberships.map(list => list.code));
    assert.equal(await (await backEnd.fetch("/__test/faces/chosen", { method: "POST", body: card })).json(), code);
    const last = topicVersion(await page(url));
    await arrange("category/submissions", "code=birds&open=no");
    assert.equal((await send(last, ["birds"])).status, 409);
    assert.ok((await page(url)).includes(block("studio-topics.md", "分類提示")[1]!));
    await arrange("category/submissions", "code=birds&open=yes");
    assert.equal((await send(last, ["birds"])).status, 409);
    assert.deepEqual((await backEnd.files("faces/index.jsonl"))[0]!.bytes, history);
    assert.deepEqual((await backEnd.faces.now()).faces, [original]);
    assert.equal((await post(path + "/takedown", { version: "1", action: "confirm" })).status, 303);
    assert.ok(!(await page(path)).includes("/topics"));
    assert.equal((await send(last, ["birds"])).status, 409);
  });
});

test("a topic edit never runs while the status is unreadable and an unwritten change is not replayed", async () => {
  await studio.setSettings(enabled);
  await studio.setBackEnd(null);
  const path = await draft();
  assert.equal((await post(path + "/submit", consent)).status, 303);
  const url = path + "/topics?state=listed";
  const version = topicVersion(await page(url));
  const fields = { version, subject: "animals" };
  await studio.askedOfBackEnd();
  try {
    await studio.setSettings({ ...enabled, TEST_TOPICS_LOST: true });
    const failure = await (await post(url, fields)).text();
    assert.ok(failure.includes(failed!) && failure.includes(path + "?state=listed"));
    assert.doesNotMatch(failure, /<form|查詢|重試/);
    await studio.setSettings({ ...enabled, TEST_STATUS: { result: "unavailable" } });
    const blocked = await page(path);
    assert.ok(blocked.includes(unavailable!));
    assert.doesNotMatch(blocked, /<form|id="topics"/);
    assert.equal((await post(url, fields)).status, 503);
    assert.equal((await studio.fetch(url, { headers })).headers.get("location"), path + "?state=listed");
    await studio.setSettings(enabled);
    assert.ok((await page(path)).includes("<dd>植物</dd>"));
    assert.deepEqual((await studio.askedOfBackEnd()).map(c => c.method), ["changeTopics"]);
    assert.equal((await post(url, fields)).headers.get("location"), path + "?state=listed#topics");
    assert.ok((await page(path)).includes("<dd>動物</dd>"));
  } finally {
    await studio.setSettings(enabled);
  }
});

test("listed topics show the committed selection on reload when the reply was lost", async () => {
  await studio.setSettings(enabled);
  await studio.setBackEnd(null);
  const path = await draft();
  assert.equal((await post(path + "/submit", consent)).status, 303);
  const url = path + "/topics";
  const version = topicVersion(await page(url));
  await studio.askedOfBackEnd();
  await studio.setSettings({ ...enabled, TEST_TOPICS_AFTER_WRITE: true });
  try {
    const fields = { version, subject: "animals" };
    const lost = await post(url, fields);
    assert.equal(lost.status, 503);
    const failure = await lost.text();
    assert.ok(failure.includes(failed!) && failure.includes('data-reload-work'));
    assert.doesNotMatch(failure, /<form|查詢|重試/);
    assert.ok((await page(path)).includes("<dd>動物</dd>"));
    assert.ok((await page(url)).includes('value="animals" checked'));
    assert.equal((await post(url, fields)).status, 409);
    assert.deepEqual((await studio.askedOfBackEnd()).map(c => c.method), ["changeTopics"]);
  } finally {
    await studio.setSettings(enabled);
  }
});

test("reload closes an unwritten first operation before releasing the draft, even on the same terms", async () => {
  await withWorkers(async backEnd => {
    const path = await draft();
    await studio.setBackEnd("throws");
    const failure = await (await post(path + "/submit", consent)).text();
    assert.ok(failure.includes(failed!));
    assert.doesNotMatch(failure, /查詢上架結果|重試這次發布/);
    const blocked = await page(path);
    assert.ok(blocked.includes(unavailable!));
    assert.doesNotMatch(blocked, /<form/);
    const [old] = (await studio.stored()).publications;
    await studio.setBackEnd("real");
    const restored = await page(path);
    assert.match(restored, /id="work-editor"/);
    assert.equal((await studio.stored()).publications[0]?.result, "refused");
    assert.deepEqual((await backEnd.faces.now()).faces, []);
    await post(path + "/submit", consent);
    assert.deepEqual((await backEnd.faces.now()).faces, []);
    assert.equal((await post(path + "/submit", { ...consent, revision: "3" })).status, 303);
    assert.equal((await backEnd.faces.now()).faces.length, 1);
    const rows = (await studio.stored()).publications;
    assert.equal(rows.length, 2);
    assert.ok(rows.some(row => row.operation !== old!.operation && row.result === "listed"));
  });
});

test("organize shows a delayed move after an earlier read found no write", async () => {
  await withWorkers(async backEnd => {
    const path = await draft();
    await post(path + "/submit", consent);
    const { designer, code } = (await backEnd.faces.now()).faces[0]!;
    assert.ok(designer);
    const url = path + "/series";
    const version = async () => Number(/name="version" value="(\d+)"/.exec(await page(url))![1]);
    const delayed = async (change: { kind: "create"; name: string } | { kind: "move"; series: null }) => {
      const edit = { designer, code, version: await version(), change };
      const operation = await seriesOperation(path.split("/").at(-1)!, edit);
      const res = await backEnd.fetch("/__test/faces/organize", { method: "POST", body: JSON.stringify({ ...edit, operation }) });
      assert.equal((await res.json() as { result: string }).result, "written");
    };
    assert.ok(!(await page(path)).includes("遠山"));
    await delayed({ kind: "create", name: "遠山" });
    assert.ok((await page(path)).includes("遠山"));
    assert.ok((await page(url)).includes("遠山"));
    assert.ok((await page("/")).includes("遠山"));
    await delayed({ kind: "move", series: null });
    await page("/");
    assert.equal((await studio.stored()).works.find(w => path.endsWith(String(w.id)))!.series, null);
    assert.ok(!(await page(path)).includes("遠山"));
  });
});

test("organize links a draft group only on use, renames every menu and resumes a lost reply", async () => {
  await withWorkers(async backEnd => {
    const path = await draft();
    const url = path + "/series?state=listed";
    assert.equal((await post(path + "/submit", consent)).status, 303);
    const other = await draft();
    const save = (name: string) => post(other, { name: "海", ink: "light", shade: "none", subject: "plants", series: "new", series_name: name });
    const copy = block("studio-publish.md", "整理系列");
    assert.equal((await save(" 山林")).status, 400);
    assert.equal((await save("山林")).status, 303);
    assert.equal((await backEnd.faces.now()).series.length, 0);
    assert.ok((await page(path + "?state=listed")).includes(url));
    const form = await page(url);
    const version = /name="version" value="(\d+)"/.exec(form)![1]!;
    const id = (await studio.stored()).series.find(s => s.name === "山林")!.id;
    assert.ok(typeof id === "string" && form.includes(id));
    const join = { version, action: "move", series: id, name: "" };
    await studio.mails();
    await studio.setBackEnd(null);
    const bob = await signup("bob");
    await studio.setBackEnd("real");
    assert.equal((await post(url, join, bob)).status, 404);
    await studio.setSettings({ REVIEW });
    assert.ok(!(await page(path)).includes("/series"));
    assert.equal((await post(url, join)).status, 404);
    await studio.setSettings(enabled);
    assert.equal((await post(url, { ...join, shade: "deep" })).status, 400);
    assert.equal((await post(url, { ...join, series: "new", name: " 山" })).status, 400);
    await backEnd.faces.failWrites("unconfirmed");
    try {
      const failure = await post(url, join);
      assert.equal(failure.status, 503);
      assert.ok((await failure.text()).includes(failed!));
    } finally {
      await backEnd.faces.failWrites(false);
    }
    const file = (await backEnd.files("faces/index.jsonl"))[0]!.bytes;
    await studio.setBackEnd("throws");
    const blocked = await page(path);
    assert.ok(blocked.includes(unavailable!));
    assert.doesNotMatch(blocked, /<form|查詢變更結果|重試這次變更/);
    assert.equal((await post(url, join)).headers.get("location"), path + "?state=listed");
    assert.equal((await post(path + "/copy", { operation: crypto.randomUUID() })).headers.get("location"), path);
    assert.equal((await studio.fetch(path + "/topics", { headers })).headers.get("location"), path);
    assert.equal((await post(path + "/topics", { version: "1", subject: "plants" })).headers.get("location"), path);
    assert.equal((await post(path + "/takedown", { version: "1", action: "confirm" })).headers.get("location"), path);
    await studio.setBackEnd("real");
    await studio.setSettings({ REVIEW });
    assert.ok((await page(path)).includes(unavailable!));
    await studio.setSettings(enabled);
    const done = await page(path + "?state=listed");
    assert.ok(done.includes(`/?state=listed#work-${path.split("/").at(-1)}`));
    assert.ok(done.includes("山林"));
    assert.doesNotMatch(done, /查詢變更結果|重試這次變更/);
    assert.deepEqual((await backEnd.files("faces/index.jsonl"))[0]!.bytes, file);
    assert.equal((await post(url, join)).status, 409);
    const code = (await backEnd.faces.now()).series[0]!.code;
    const linked = await page(url);
    for (const index of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 13, 14]) assert.ok(linked.includes(copy[index]!), copy[index]);
    const detail = await page(path);
    assert.ok(detail.includes(block("studio-topics.md", "在架作品的題材")[3]!));
    assert.ok(!detail.includes(copy[12]!));
    const rename = { action: "rename", version: /name="version" value="(\d+)"/.exec(linked)![1]!, series: code, name: "山景" };
    assert.equal((await post(url, rename)).status, 303);
    for (const location of ["/", path, other + "/submit"]) {
      const updated = await page(location);
      assert.ok(updated.includes("山景") && !updated.includes("山林"), location);
    }
    const empty = { ...join, series: "none", version: /name="version" value="(\d+)"/.exec(await page(url))![1]! };
    assert.equal((await post(url, empty)).status, 303);
    assert.equal((await backEnd.faces.now()).faces[0]!.series, null);
    assert.ok((await page(other + "/submit")).includes("山景"));
    assert.equal((await post(other, { name: "海", ink: "light", shade: "none", subject: "plants", series: "none" })).status, 303);
    assert.ok((await page("/")).includes(`<option value="${id}">山景</option>`), "an empty public group remains selectable for uploads");
  });
});

test("organize cannot rename under a pending first publication or let a draft claim the pending name", async () => {
  await withWorkers(async backEnd => {
    const listed = await draft();
    await post(listed + "/submit", consent);
    const next = await draft();
    const into = (path: string, name: string) => post(path, { name: "晨光", ink: "light", shade: "none", subject: "plants", series: "new", series_name: name });
    assert.equal((await into(next, "春")).status, 303);
    await studio.setBackEnd("throws");
    await post(next + "/submit", { ...consent, revision: "3" });
    await studio.setBackEnd("real");
    const url = listed + "/series";
    const version = async () => /name="version" value="(\d+)"/.exec(await page(url))![1]!;
    assert.equal((await post(url, { version: await version(), action: "move", series: "new", name: "春" })).status, 303);
    const series = (await backEnd.faces.now()).series[0]!.code;
    const rename = async () => post(url, { version: await version(), action: "rename", name: "夏", series });
    assert.equal((await rename()).status, 409);
    assert.match(await page(next), /id="work-editor"/);
    assert.equal((await post(next + "/submit", { ...consent, revision: "4" })).status, 303);
    const third = await draft();
    await backEnd.faces.failWrites("unconfirmed");
    try {
      assert.equal((await rename()).status, 503);
    } finally {
      await backEnd.faces.failWrites(false);
    }
    assert.equal((await into(third, "夏")).status, 400);
    assert.ok((await page(listed)).includes("夏"));
    assert.equal((await into(third, "夏")).status, 303);
    const stored = await studio.stored();
    assert.equal(stored.series.length, 1);
    assert.ok(stored.works.every(w => w.series === stored.series[0]!.id));
    assert.deepEqual((await backEnd.faces.now()).faces.map(f => f.series), [series, series]);
  });
});

test("organize distinguishes legacy names by public code across both workers and keeps empty groups selectable", async () => {
  await withWorkers(async backEnd => {
    const publishInto = async (name: string) => {
      const path = await draft();
      assert.equal((await post(path, { name: "晨光", ink: "light", shade: "none", subject: "plants", series: "new", series_name: name })).status, 303);
      assert.equal((await post(path + "/submit", { ...consent, revision: "3" })).status, 303);
      return path;
    };
    const first = await publishInto("春");
    const second = await publishInto("夏");
    const before = await page(first + "/series");
    const groups = (await backEnd.faces.now()).series;
    const summer = groups.find(g => g.name === "夏")!;
    assert.ok((await backEnd.faces.nameSeries(summer.code, "春")).made);
    const move = async (path: string, form: string, series: string) =>
      post(path + "/series", { version: /name="version" value="(\d+)"/.exec(form)![1]!, action: "move", series, name: "" });
    assert.equal((await move(first, before, summer.code)).status, 409);
    const another = await draft();
    for (const path of [first + "/series", "/", another + "/submit"]) {
      const updated = await page(path);
      for (const { code } of groups) assert.ok(updated.includes(`春（${code}）`), path);
    }
    for (const path of [first, second]) assert.equal((await move(path, await page(path + "/series"), "none")).status, 303);
    const wall = await page("/");
    for (const { code } of groups) assert.ok(wall.includes(`春（${code}）</option>`));
    assert.equal((await post(another, { name: "海", ink: "light", shade: "none", subject: "plants", series: "new", series_name: "春" })).status, 400);
    assert.equal((await move(first, await page(first + "/series"), summer.code)).status, 303);
    const after = await backEnd.faces.now();
    assert.equal(after.series.length, 2);
    assert.deepEqual(after.faces.flatMap(face => face.series ?? []), [summer.code]);
  });
});

test("organize requires fresh consent and explicit selection when a maintainer renames a series over a draft name", async () => {
  await withWorkers(async backEnd => {
    const into = (path: string, series: string, series_name = "") =>
      post(path, { name: "晨光", ink: "light", shade: "none", subject: "plants", series, series_name });
    const listed = await draft();
    await into(listed, "new", "春");
    assert.equal((await post(listed + "/submit", { ...consent, revision: "3" })).status, 303);
    const group = (await studio.stored()).series[0]!;
    const linked = await draft();
    await into(linked, String(group.id));
    const separate = await draft();
    await into(separate, "new", "夏");
    const form = { ...consent, revision: "3" };
    assert.ok((await page(linked + "/submit")).includes("春"));
    assert.ok((await backEnd.faces.nameSeries(String(group.code), "夏")).made);
    assert.equal((await post(linked + "/submit", form)).status, 409);
    const options = await page(listed + "/series");
    assert.ok(options.includes(`<option value="${group.code}" selected>夏（${group.code}）</option>`));
    assert.ok(options.includes(">夏</option>"));
    assert.equal((await post(separate + "/submit", form)).status, 409);
    assert.equal((await backEnd.faces.now()).faces.length, 1);
    assert.equal((await into(separate, String(group.id))).status, 303);
    assert.equal((await post(separate + "/submit", { ...consent, revision: "4" })).status, 303);
    assert.equal((await studio.stored()).series.length, 1);
    assert.deepEqual((await backEnd.faces.now()).faces.map(f => f.series), [group.code, group.code]);
  });
});

test("organize never joins a newly conflicting public series on reload after an unwritten first publication", async () => {
  await withWorkers(async backEnd => {
    const into = (path: string, name: string) =>
      post(path, { name: "晨光", ink: "light", shade: "none", subject: "plants", series: "new", series_name: name });
    const listed = await draft();
    await into(listed, "春");
    await post(listed + "/submit", { ...consent, revision: "3" });
    const other = await draft();
    await into(other, "夏");
    await studio.setBackEnd("throws");
    assert.equal((await post(other + "/submit", { ...consent, revision: "3" })).status, 503);
    await studio.setBackEnd("real");
    const group = (await backEnd.faces.now()).series[0]!;
    assert.ok((await backEnd.faces.nameSeries(group.code, "夏")).made);
    assert.match(await page(other), /id="work-editor"/);
    assert.equal((await post(other + "/submit", { ...consent, revision: "4" })).status, 409);
    assert.equal((await backEnd.faces.now()).faces.length, 1);
    assert.equal((await studio.stored()).works.find(w => other.endsWith(String(w.id)))!.state, "draft");
  });
});
