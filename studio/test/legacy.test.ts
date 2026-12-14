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
    counts: { check: number; resolved: number };
    works: { id: string; next: string }[];
  };
  console.log(JSON.stringify(report));
  return report;
}

async function fresh(t: TestContext) {
  const studio = await startStudio({ rateLimits: { RATE_STUDIO: 10000 } });
  t.after(() => studio.close());
  return studio;
}

test("a new studio has no legacy work, twice", async (t) => {
  const studio = await fresh(t);
  for (let i = 0; i < 2; i++) {
    assert.deepEqual((await rehearse(studio)).counts, { check: 0, resolved: 0 });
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
  assert.deepEqual(result.counts, { check: 0, resolved: 4 });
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
    assert.deepEqual(report.counts, { check: 1, resolved: 0 });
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
  const current = { state: "unlisted", at: "2026-12-05T01:00:00Z", by: "maintainer", reason: "review" };
  await studio.setSettings({ REVIEW, TEST_STATUS: { result: "written", first, current, version: 2 } });
  const report = await rehearse(studio);
  assert.equal(report.works[0]?.next, "unlisted");
  assert.deepEqual(await rehearse(studio), report);
  assert.ok((await page(id)).includes(block("studio.md", "單件作品的上架結果")[6]!));
  const saved = await studio.stored();
  assert.deepEqual([saved.works[0]?.state, saved.works[0]?.code], ["listed", first.code]);
  assert.ok(!saved.pictures.some(p => p.kind === "whole"));
  assert.deepEqual(await studio.mails(), []);
  assert.deepEqual(await studio.askedOfBackEnd(), []);
});

const code = "d-standin0";
const listedAt = "2026-12-05T00:00:00Z";

function receipt(request: Record<string, unknown>) {
  return { code, series: null, at: listedAt, picture: `faces/${request.picture}.png` };
}
