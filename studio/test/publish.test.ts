import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "../../worker/test/access.ts";
import { block } from "../../worker/test/copy.ts";
import { darkPicture, lightPicture } from "../../worker/test/face-pictures.ts";
import { CARD_A, cardStarting } from "../../worker/test/pages.ts";
import { START, mustSubmit, newCard, publishG3, sub } from "../../worker/test/records.ts";
import type { TestWorker } from "../../worker/test/harness.ts";
import { publicationPage, submitPage, workPage } from "../src/work-pages.ts";
import type { Work } from "../src/work.ts";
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

async function draft(bytes = picture) {
  const upload = await uploadFile(studio, "/works", bytes, { ...same, ...headers });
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

test("publication messages use the approved copy, and an incomplete check disables either flow", async () => {
  const work: Work = {
    id: "a".repeat(32), name: "夜晚", state: "draft", contrasts: [], ink: "light", shade: "none", subjects: ["plants"],
    revision: 2, pictureVersion: 1, submitted: null, reason: null, reasonRules: [], listed: null,
  };
  const edition = { hash: terms, paragraphs: publicationText };
  const [, changed, incomplete] = block("studio-publish.md", "作品資料", 1);
  for (const publication of [null, edition]) {
    const body = submitPage(VARS.STUDIO, work, null, { publication, topics: originalTopics });
    assert.ok(body.includes(incomplete!) && body.includes('<button type="submit" disabled>' + (publication ? "發布" : "送審")));
  }
  const editor = await workPage(VARS.STUDIO, work);
  assert.ok(editor.includes(block("studio-contrast.md", "固定帳號的對比")[9]!));
  assert.doesNotMatch(editor, /Infinity|最低對比 [^<]*通過|草稿，字和記號都清楚/);
  const details = submitPage(VARS.STUDIO, work, "changed", { publication: edition });
  assert.ok(details.includes(changed!));
  const pages = (["failed", "refused", "unavailable", "not_mailed", "refused_picture"] as const).map(result => publicationPage(VARS.STUDIO, work, result));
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

const [failed, unavailable, , backToDetails, mailFailed, , , pictureTaken] = block("studio-publish.md", "發布結果");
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
  assert.deepEqual(Object.keys(sent[0]!).sort(), ["agree", "categories", "designer", "id", "ink", "name", "operation", "picture", "revision", "rights", "shade", "terms", "threads"]);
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
  assert.ok(fallback.includes(block("studio.md", "帳號設定", 3)[2]!), "deleting the account stops its faces, with no step of the designer's before (#1691)");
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
  const first = { at, code: "d-standin0", picture: `faces/${sent!.picture}.png` };
  const current = { state: "unlisted", at, by: "maintainer", reason: "review" };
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
  const first = { at, code: "d-standin0", picture: `faces/${sent!.picture}.png` };
  await studio.setBackEnd(null);
  await studio.setSettings({ ...enabled, TEST_STATUS: { result: "unavailable" },
    TEST_PUBLICATION_STATUS: { result: "written", first, version: 1, current: { state: "listed", at } } });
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
  const first = { at, code: "d-standin0", picture: `faces/${createHash("sha256").update(picture).digest("hex")}.png` };
  const current = { state: "unlisted", at, by: "maintainer", reason: "review" };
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

test("the same picture again is a draft, but not a second face; the detail page offers no copy (#1688)", async () => {
  await withWorkers(async backEnd => {
    const path = await draft();
    assert.equal((await post(path + "/submit", consent)).headers.get("Location"), path);
    await studio.mails();
    const [original] = (await backEnd.faces.now()).faces;
    assert.ok(original);
    const detail = await page(path + "?state=listed");
    assert.doesNotMatch(detail, /id="copy-work"|\/copy"/);

    const again = await draft();
    assert.notEqual(again, path);
    const refused = await post(again + "/submit", consent);
    assert.equal(refused.status, 409);
    const body = await refused.text();
    assert.ok(body.includes(pictureTaken!), "says why, not which face");
    assert.ok(!body.includes(original.code) && !body.includes(original.sha256));
    assert.ok(body.includes('href="/#work-' + again.split("/").at(-1) + '"'), "back to the works");
    assert.deepEqual((await backEnd.faces.now()).faces, [original]);
    assert.equal((await studio.stored()).works.find(w => "/works/" + w.id === again)?.state, "draft", "the draft stays");
    const other = await draft(await darkPicture());
    assert.equal((await post(other + "/submit", consent)).headers.get("Location"), other);
    assert.equal((await backEnd.faces.now()).faces.length, 2);
  });
});

test("the bound Workers publish the exact preview with no review, including ink after white", async () => {
  await withWorkers(async backEnd => {
    const added = await uploadFile(studio, "/works", await lightPicture(), { ...same, ...headers });
    const path = added.headers.get("location")!;
    assert.equal((await post(path, { name: "白天", ink: "light", shade: "deep", subject: "plants" })).status, 303);
    assert.equal((await post(path, { revision: "2", step: "canvas", appearance: "ink" })).status, 303);
    assert.equal((await backEnd.faces.now()).faces.length, 0);
    const result = await post(path + "/submit", { ...consent, revision: "3" });
    assert.equal(result.headers.get("location"), path, await result.text());
    const { faces, series } = await backEnd.faces.now();
    const face = faces[0]!;
    assert.equal(faces.length, 1);
    assert.deepEqual([face.name, face.credit, face.ink, face.shade, face.licence], ["白天", "@alice", "dark", "none", "face-terms"]);
    assert.deepEqual([face.series, series], [null, []], "a published work is in no series");
    assert.ok((await page(path)).includes("/faces/" + face.code));
    assert.equal((await studio.mails()).length, 1);
    // Lose the back end's acknowledgement after the public line was written.
    // This work has its own PNG. The public line must keep both sizes available.
    const second = await draft(await darkPicture());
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
    const publicFile = (await backEnd.files("faces/index.jsonl"))[0]!.bytes;
    const warning = await page("/account/delete");
    assert.ok(warning.includes("<li>白天</li>") && warning.includes("<li>夜晚</li>"), "the page names the works that stop being offered (#1691)");
    const offered = async () => ((await (await backEnd.fetch("/api/v1/faces")).json()) as { faces: { code: string }[] }).faces.map(f => f.code);
    assert.deepEqual((await offered()).filter(code => listed.some(f => f.code === code)).sort(), listed.map(f => f.code).sort());
    assert.equal((await post("/account/delete", { confirm: "yes" })).status, 303);
    assert.deepEqual((await offered()).filter(code => listed.some(f => f.code === code)), [], "no other card can choose them now");
    assert.deepEqual((await studio.stored()).publications, []);
    assert.deepEqual((await backEnd.faces.now()).faces, listed);
    assert.deepEqual((await backEnd.files("faces/index.jsonl"))[0]!.bytes, publicFile);
    assert.equal(await backEnd.faces.unlist(face.code), "done");
    await studio.setBackEnd(null);
    headers = await signup("bob");
    await studio.setBackEnd("real");
    assert.equal((await studio.fetch(path, { headers })).status, 404);
    assert.equal((await post(second + "/submit", { action: "retry", revision: "2" })).status, 404);
    await post((await draft(await darkPicture())) + "/submit", { ...consent, publish: "bob" });
    const after = (await backEnd.faces.now()).faces;
    assert.equal(after.length, 3);
    assert.equal(new Set(after.map(f => f.code)).size, 3);
    assert.ok(after.find(f => f.code === face.code)?.unlistedAt);
    assert.ok(after.some(f => f.designer !== face.designer && f.credit === "@bob"));
    assert.ok((await offered()).includes(after.find(f => f.credit === "@bob")!.code), "the next account's face is offered");
    const choice = await backEnd.fetch("/__test/faces/chosen", { method: "POST", body: card });
    assert.equal(await choice.json(), face.code);
  });
});

const updated = [...publicationText, "新版條款。"];
const nextEdition = { REVIEW, publicationText: updated, SELF_PUBLISH_TERMS_SHA256: createHash("sha256").update(updated.join("")).digest("hex") };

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
        await studio.setBackEnd({ release: { came: "listed", code: "d-standin0", picture: `faces/${hash}.png`, at: "2026-12-01T03:04:05Z" } });
        await response;
      }
      const stored = await studio.stored();
      for (const table of ["accounts", "sessions", "codes", "email_changes", "threads_confirmations", "unresolved_threads",
        "works", "pictures", "publications", "draft_uploads"] as const) {
        assert.deepEqual(stored[table], [], table);
      }
      const hash = createHash("sha256").update("studio-disabled\nalice@example.com").digest("hex");
      assert.deepEqual(stored.disabled, [{ hash, at: time.getTime() }]);
      assert.equal((await post(path + "/submit", { action: "retry", revision: "2" })).headers.get("location"), "/login");
      assert.deepEqual(await studio.mails(), []);
    });
  });
}

test("rename pairs the current public name with its version even when the private read came first", async () => {
  await studio.setSettings(enabled);
  await studio.setBackEnd(null);
  const path = await draft();
  assert.equal((await post(path + "/submit", consent)).status, 303);
  const at = time.toISOString().replace(".000Z", "Z");
  const first = { at, code: "d-standin0", picture: `faces/${createHash("sha256").update(picture).digest("hex")}.png` };
  const current = { state: "listed", at };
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
    assert.doesNotMatch(reopened, /查詢改名結果|重試這次改名|name="operation"/);
    assert.deepEqual((await backEnd.files("faces/index.jsonl"))[0]!.bytes, before);
    assert.equal((await backEnd.faces.now()).faces[0]!.name, edit.name);
    assert.ok((await page(path)).includes("<h1>夏夜</h1>"));
    assert.ok((await page("/")).includes(edit.name));
    assert.equal((await post(url, { ...edit, name: "春" })).status, 409);
    assert.equal((await post(url, { version: "2", name: "🌙".repeat(40) })).status, 303);
    assert.equal(await backEnd.faces.unlist((await backEnd.faces.now()).faces[0]!.code), "done");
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
    assert.equal(await backEnd.faces.unlist(code), "done");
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

