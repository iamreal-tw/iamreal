// Each rehearsal gets a fresh local workerd and the two stand-ins. Never
// reset a running studio or ask a connected service to list anything.
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "../../worker/test/access.ts";
import { block } from "../../worker/test/copy.ts";
import { darkPicture } from "../../worker/test/face-pictures.ts";
import { CURATION_DIRECTION } from "../src/work.ts";
import { mailedCode, ORIGIN, startStudio, type TestStudio } from "./harness.ts";
import { confirmRegistration } from "./registration.ts";
import { AGREED, uploadFile, workInReview } from "./work-forms.ts";

const REVIEW = { team_domain: ADMIN.team_domain, aud: "ab".repeat(32), notify_to: "maintainer@example.com" };
const SAME = { "Sec-Fetch-Site": "same-origin", Origin: ORIGIN };
const time = new Date("2026-12-05T00:00:00Z");
const dark = await darkPicture();

async function rehearse(studio: TestStudio, evidence: object = {}) {
  const response = await studio.fetch("/__test/legacy", { method: "POST", body: JSON.stringify(evidence) });
  assert.equal(response.status, 200);
  const report = await response.json() as {
    counts: { check: number; resolved: number; unfinished: number };
    works: { id: string; next: string }[];
    notices: { code: string; next: string; due: string | null }[];
  };
  console.log(JSON.stringify(report));
  return report;
}

async function fresh(t: TestContext) {
  const studio = await startStudio({ rateLimits: { RATE_STUDIO: 10000 } });
  t.after(() => studio.close());
  return studio;
}

test("a new studio has no legacy work or notices, twice", async (t) => {
  const studio = await fresh(t);
  for (let i = 0; i < 2; i++) {
    assert.deepEqual((await rehearse(studio)).counts, { check: 0, resolved: 0, unfinished: 0 });
  }
  assert.deepEqual(await studio.mails(), []);
  assert.deepEqual(await studio.askedOfBackEnd(), []);
});

async function retained(t: TestContext) {
  const studio = await fresh(t);
  const key = await signingKey("test-key-1");
  await studio.setClock(time);
  await studio.setSettings({ REVIEW });
  await studio.setAccessCerts(certsOf(key));
  const reviewer = { "Cf-Access-Jwt-Assertion": await accessJwt(key, { ...maintainerClaims(time), aud: [REVIEW.aud] }) };
  const post = (path: string, fields: Record<string, string>, headers: Record<string, string> = {}) =>
    studio.fetch(path, { method: "POST", headers: { ...SAME, ...headers, "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });
  const who = { email: "alice@example.com", threads: "alice" };
  assert.equal((await post("/signup", who)).status, 200);
  const login = await post("/login/code", { contact_notice: "shown", ...who, code: await mailedCode(studio, who.email) });
  const alice = { Cookie: login.headers.get("Set-Cookie")!.split(";")[0]! };
  await confirmRegistration(studio, alice.Cookie, reviewer);
  await studio.mails();
  const submit = () => workInReview(studio, dark, { ...SAME, ...alice });
  const page = async (id: string) => (await studio.fetch(`/works/${id}`, { headers: alice })).text();
  const approve = (id: string, code = "") => post(`/admin/works/${id}/approve`, { revision: "3", subject: "plants", code }, reviewer);
  return { studio, alice, reviewer, post, submit, page, approve };
}

test("only previously submitted works return to editable drafts, with their picture and return reasons", async (t) => {
  const { studio, alice, reviewer, post, submit, page } = await retained(t);
  const draft = (await uploadFile(studio, "/works", dark, { ...SAME, ...alice })).headers.get("Location")!.split("/").pop();
  const waiting = await submit();
  const withdrawn = await submit();
  const returned = await submit();
  assert.equal((await post(`/works/${withdrawn}/withdraw`, { revision: "3" }, alice)).status, 303);
  const reason = "請調整文字對比。";
  assert.equal((await post(`/admin/works/${returned}/return`, { revision: "3", reason, rule: CURATION_DIRECTION }, reviewer)).status, 303);
  assert.equal((await studio.mails()).length, 1);
  const before = await studio.stored();
  const result = await rehearse(studio);
  assert.deepEqual(result.counts, { check: 0, resolved: 4, unfinished: 0 });
  const after = await studio.stored();
  for (const row of before.works) {
    const saved = after.works.find(w => w.id === row.id);
    assert.deepEqual(saved, row.id === draft ? row : { ...row, state: "draft", revision: Number(row.revision) + 1, terms: null, submitted: null });
  }
  assert.deepEqual(after.pictures, before.pictures);
  const detail = await page(returned);
  assert.ok(detail.includes(block("studio.md", "設計師的作品")[16]!));
  assert.ok(detail.includes(reason) && detail.includes(block("studio.md", "退回時引用的規範")[1]!));
  assert.equal((await post(`/admin/works/${waiting}/approve`, { revision: "3", subject: "plants" }, reviewer)).status, 409);
  assert.equal((await post(`/works/${withdrawn}/submit`, { ...AGREED, revision: "4" }, alice)).status, 409);
  assert.equal((await post(`/works/${returned}`, { name: "海棠花", ink: "light", shade: "standard", subject: "plants" }, alice)).status, 303);
  const edited = await studio.stored();
  assert.deepEqual(await rehearse(studio), result);
  assert.deepEqual((await studio.stored()).works, edited.works);
  assert.ok((await page(returned)).includes("海棠花"));
  await studio.scheduled();
  assert.deepEqual(await studio.mails(), []);
  assert.deepEqual(await studio.askedOfBackEnd(), []);
});

test("only a drained, confirmed absence releases this approval, never a partial write or a stale page", async (t) => {
  const { studio, alice, reviewer, post, submit, approve } = await retained(t);
  const id = await submit();
  await studio.setBackEnd("throws");
  assert.equal((await approve(id, "first")).status, 502);
  await studio.askedOfBackEnd();
  const evidence = { drained: [{ id, revision: 4 }] };
  await studio.setBackEnd(null);
  for (const result of ["partial", "processing", "unknown", "unavailable"]) {
    await studio.setSettings({ REVIEW, TEST_STATUS: { result } });
    const report = await rehearse(studio, evidence);
    assert.deepEqual(report.counts, { check: 1, resolved: 0, unfinished: 0 });
    assert.equal(report.works[0]?.next, result);
    assert.equal((await post(`/works/${id}/delete`, { confirm: "yes" }, alice)).status, 409);
    assert.equal((await post(`/works/${id}`, { name: "海棠花" }, alice)).status, 409);
  }
  await studio.setSettings({ REVIEW, TEST_STATUS: { result: "not_written" } });
  assert.equal((await rehearse(studio)).works[0]?.next, "verify_drain");
  assert.equal((await rehearse(studio, { drained: [{ id, revision: 3 }] })).works[0]?.next, "verify_drain");
  assert.equal((await post(`/admin/works/${id}/list`, {}, reviewer)).status, 409);
  const report = await rehearse(studio, evidence);
  assert.equal(report.works[0]?.next, "draft");
  assert.deepEqual(await rehearse(studio, evidence), report);
  const work = (await studio.stored()).works[0]!;
  assert.deepEqual([work.state, work.code, work.terms, work.revision], ["draft", null, null, 5]);
  assert.deepEqual(await studio.askedOfBackEnd(), []);
  assert.deepEqual(await studio.mails(), []);
});

test("a late reply keeps the approval locked until drained, then recover the receipt without republishing or mailing", async (t) => {
  const { studio, submit, approve, page } = await retained(t);
  const id = await submit();
  await studio.setBackEnd("waits");
  const pending = approve(id);
  let request;
  try {
    for (let i = 0; i < 500 && !request; i++) {
      [request] = await studio.askedOfBackEnd();
      if (!request) await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.ok(request);
    await studio.setSettings({ REVIEW, TEST_STATUS: { result: "not_written" } });
    assert.equal((await rehearse(studio, { drained: [{ id, revision: 4 }] })).works[0]?.next, "processing");
  } finally {
    await studio.setBackEnd({ release: { came: "not_written" } });
    assert.equal((await pending).status, 502);
  }
  const first = receipt(request);
  const current = { state: "unlisted", at: "2026-12-05T01:00:00Z", by: "maintainer", reason: "review", canRestore: false };
  await studio.setSettings({ REVIEW, TEST_STATUS: { result: "written", first, current, version: 2 } });
  const report = await rehearse(studio);
  assert.equal(report.works[0]?.next, "unlisted");
  assert.deepEqual(await rehearse(studio), report);
  assert.ok((await page(id)).includes(block("studio.md", "單件作品的上架結果")[7]!));
  const saved = await studio.stored();
  assert.deepEqual([saved.works[0]?.state, saved.works[0]?.code], ["listed", first.code]);
  assert.ok(!saved.pictures.some(p => p.kind === "whole"));
  assert.deepEqual(await studio.mails(), []);
  assert.deepEqual(await studio.askedOfBackEnd(), []);
});

const code = "d-standin0";
const listedAt = "2026-12-05T00:00:00Z";
const receivedAt = "2026-12-08T10:30:00Z";
const due = "2026-12-22T10:30:00.000Z";
const original = { code, listedAt, version: 1, receivedAt };

function receipt(request: Record<string, unknown>) {
  return { code, series: null, at: listedAt, picture: `faces/${request.picture}.png` };
}

async function listed(t: TestContext) {
  const fixture = await retained(t);
  const id = await fixture.submit();
  assert.equal((await fixture.approve(id)).status, 303);
  const [work] = await fixture.studio.askedOfBackEnd();
  await fixture.studio.mails();
  return { ...fixture, id, first: receipt(work!) };
}

test("two owner tabs and the cutover leave one request, due from receipt, never from listing or retry", async (t) => {
  const { studio, alice, post, id } = await listed(t);
  const request = () => post(`/works/${id}/takedown`, {}, alice);
  await studio.failMail(true);
  assert.equal((await request()).status, 503);
  await studio.failMail(false);
  assert.deepEqual((await Promise.all([request(), request()])).map(r => r.status), [303, 303]);
  const mails = await studio.mails();
  assert.equal(mails.length, 1);
  assert.ok(mails[0]!.text.includes(code));
  await studio.setClock(new Date("2026-12-20T10:30:00Z"));
  const missing = await rehearse(studio);
  assert.deepEqual(missing.counts, { check: 1, resolved: 1, unfinished: 0 });
  assert.equal(missing.notices[0]?.due, null);
  assert.equal(missing.notices[0]?.next, "find_receipt");
  const report = await rehearse(studio, { notices: [original, original] });
  assert.deepEqual(report.counts, { check: 0, resolved: 1, unfinished: 1 });
  assert.equal(report.notices[0]?.due, due);
  assert.equal(report.notices[0]?.next, "handle");
  assert.equal((await studio.stored()).works[0]?.takedown_for, listedAt);
  assert.equal((await request()).status, 409);
  assert.deepEqual(await rehearse(studio, { notices: [{ ...original, receivedAt: "2026-12-09T12:00:00Z" }] }), report);
  await studio.setClock(new Date(due));
  assert.equal((await rehearse(studio)).notices[0]?.next, "overdue");
  assert.deepEqual(await studio.mails(), []);
  assert.deepEqual(await studio.askedOfBackEnd(), []);
});

test("same-second relisting cannot inherit the old request, even after account deletion", async (t) => {
  const { studio, alice, post, id, first } = await listed(t);
  assert.equal((await post(`/works/${id}/takedown`, {}, alice)).status, 303);
  await studio.mails();
  const current = { state: "listed", at: listedAt, canRestore: false };
  await studio.setSettings({ REVIEW, TEST_STATUS: { result: "written", first, current, version: 3 } });
  const evidence = { notices: [{ ...original, receivedAt: listedAt }] };
  const report = await rehearse(studio, evidence);
  assert.equal(report.notices[0]?.next, "check_version");
  assert.equal((await studio.stored()).works[0]?.takedown_for, listedAt);
  assert.deepEqual(report.counts, { check: 1, resolved: 1, unfinished: 0 });
  assert.equal((await post("/account/delete", { confirm: "yes" }, alice)).status, 303);
  const deleted = await rehearse(studio);
  assert.deepEqual(deleted.counts, { check: 1, resolved: 0, unfinished: 0 });
  assert.equal(deleted.notices[0]?.next, "check_public_history");
  assert.deepEqual(await rehearse(studio, evidence), deleted);
  assert.deepEqual(await studio.mails(), []);
  assert.deepEqual(await studio.askedOfBackEnd(), []);
});

test("a failed notice remains for manual investigation after deletion and never starts a clock", async (t) => {
  const { studio, alice, post, id } = await listed(t);
  await studio.failMail(true);
  assert.equal((await post(`/works/${id}/takedown`, {}, alice)).status, 503);
  assert.equal((await post("/account/delete", { confirm: "yes" }, alice)).status, 303);
  const report = await rehearse(studio);
  assert.deepEqual(report.counts, { check: 1, resolved: 0, unfinished: 0 });
  assert.equal(report.notices[0]?.next, "check_delivery");
  assert.equal(report.notices[0]?.due, null);
  assert.deepEqual(await rehearse(studio), report);
  assert.deepEqual(await studio.mails(), []);
});

test("a completed removal is counted once and concurrent cutover cannot replay the old form", async (t) => {
  const { studio, alice, post, id, first } = await listed(t);
  const request = () => post(`/works/${id}/takedown`, {}, alice);
  const [response, firstPass] = await Promise.all([request(), rehearse(studio)]);
  assert.ok([303, 409].includes(response.status));
  const sent = response.status === 303;
  assert.equal((await studio.mails()).length, sent ? 1 : 0);
  assert.equal(firstPass.works.length, 1);
  const settled = await rehearse(studio);
  assert.equal(settled.notices.length, sent ? 1 : 0);
  const current = { state: "unlisted", at: "2026-12-10T00:00:00Z", by: "maintainer", reason: "requested", canRestore: false };
  await studio.setClock(new Date("2026-12-12T00:00:00Z"));
  await studio.setSettings({ REVIEW, TEST_STATUS: { result: "written", first, current, version: 2 } });
  const report = await rehearse(studio, { notices: [original] });
  assert.equal(report.notices[0]?.next, "resolved");
  assert.deepEqual(report.counts, { check: 0, resolved: 2, unfinished: 0 });
  assert.deepEqual(await rehearse(studio), report);
  assert.equal((await request()).status, 409);
  assert.deepEqual(await studio.mails(), []);
  assert.deepEqual(await studio.askedOfBackEnd(), []);
});

test("the earliest valid receipt survives version matching in either order and corrections", async (t) => {
  const { studio, first } = await listed(t);
  await studio.setClock(new Date("2026-12-15T00:00:00Z"));
  const unknown = { ...original, version: null };
  const later = { ...original, receivedAt: "2026-12-09T10:30:00Z" };
  const invalid = { ...original, receivedAt: "2026-12-04T10:30:00Z" };
  const notice = async (item: object) => (await rehearse(studio, { notices: [item] })).notices[0]!;
  assert.equal((await notice(invalid)).due, null);
  assert.equal((await notice(unknown)).due, due);
  assert.equal((await notice(later)).due, due);
  assert.equal((await notice(invalid)).due, due);
  const earlier = { ...unknown, receivedAt: "2026-12-07T10:30:00Z" };
  const earliest = "2026-12-21T10:30:00.000Z";
  assert.equal((await notice(earlier)).due, earliest);
  const current = { state: "unlisted", at: "2026-12-10T00:00:00Z", by: "maintainer", reason: "requested", canRestore: false };
  await studio.setSettings({ REVIEW, TEST_STATUS: { result: "written", first, current, version: 2 } });
  const removed = await rehearse(studio);
  assert.equal(removed.notices.length, 1);
  assert.equal(removed.notices[0]?.due, earliest);
  assert.equal(removed.notices[0]?.next, "resolved");
  assert.deepEqual(await rehearse(studio, { notices: [unknown, later, earlier] }), removed);
});

test("retire only a fulfilled request after relisting, including verified same-second changes", async (t) => {
  const { studio, alice, id, first, page, post } = await listed(t);
  assert.equal((await post(`/works/${id}/takedown`, {}, alice)).status, 303);
  await studio.mails();
  const current = { state: "listed", at: listedAt, canRestore: false };
  await studio.setSettings({ REVIEW, TEST_STATUS: { result: "written", first, current, version: 3 } });
  const sent = block("studio.md", "要求下架")[2]!;
  assert.ok((await page(id)).includes(sent));
  const verified = { ...original, receivedAt: listedAt, removedAfterReceipt: { version: 2, at: listedAt } };
  const report = await rehearse(studio, { notices: [verified] });
  assert.equal(report.notices[0]?.next, "resolved");
  assert.equal((await studio.stored()).works[0]?.takedown_for, null);
  assert.ok(!(await page(id)).includes(sent));
  assert.deepEqual(await rehearse(studio), report);
  assert.deepEqual(await studio.mails(), []);
  assert.deepEqual(await studio.askedOfBackEnd(), []);
});

test("a later relisting needs proof of removal after receipt before retiring the old marker", async (t) => {
  const { studio, alice, id, first, post } = await listed(t);
  assert.equal((await post(`/works/${id}/takedown`, {}, alice)).status, 303);
  await studio.mails();
  await studio.setClock(new Date("2026-12-08T12:00:00Z"));
  const current = { state: "listed", at: "2026-12-11T00:00:00Z", canRestore: false };
  await studio.setSettings({ REVIEW, TEST_STATUS: { result: "written", first, current, version: 3 } });
  const check = (at: string) => rehearse(studio, { notices: [{ ...original, removedAfterReceipt: { version: 2, at } }] });
  assert.equal((await check("2026-12-09T00:00:00Z")).notices[0]?.next, "check_version");
  assert.equal((await studio.stored()).works[0]?.takedown_for, listedAt);
  await studio.setClock(new Date("2026-12-15T00:00:00Z"));
  for (const invalid of ["2026-12-06T00:00:00Z", "2026-12-12T00:00:00Z"]) {
    assert.equal((await check(invalid)).notices[0]?.next, "check_version");
    assert.equal((await studio.stored()).works[0]?.takedown_for, listedAt);
  }
  const resolved = await check("2026-12-09T00:00:00Z");
  assert.equal(resolved.notices[0]?.next, "resolved");
  assert.equal((await studio.stored()).works[0]?.takedown_for, null);
  assert.deepEqual(await rehearse(studio), resolved);
  assert.deepEqual(await studio.mails(), []);
});

test("replaying a batch of receipts after removal preserves every match and a single deadline", async (t) => {
  const { studio, first } = await listed(t);
  await studio.setClock(new Date("2026-12-15T00:00:00Z"));
  const notices = [
    { ...original, version: null, receivedAt: "2026-12-07T10:30:00Z" },
    { ...original, version: null },
    { ...original, receivedAt: "2026-12-09T10:30:00Z" },
  ];
  const before = await rehearse(studio, { notices });
  assert.equal(before.notices.length, 1);
  assert.equal(before.notices[0]?.due, "2026-12-21T10:30:00.000Z");
  const current = { state: "unlisted", at: "2026-12-10T00:00:00Z", by: "maintainer", reason: "requested", canRestore: false };
  await studio.setSettings({ REVIEW, TEST_STATUS: { result: "written", first, current, version: 2 } });
  const after = await rehearse(studio, { notices });
  assert.deepEqual(after.counts, { check: 0, resolved: 2, unfinished: 0 });
  assert.equal(after.notices[0]?.due, before.notices[0]?.due);
  assert.deepEqual(await rehearse(studio, { notices: notices.toReversed() }), after);
});
