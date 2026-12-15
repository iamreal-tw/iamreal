import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { ADMIN, type SigningKey, accessJwt, certsOf, maintainerClaims, serviceTokenClaims, signingKey } from "./access.ts";
import { block, unescapeHtml } from "./copy.ts";
import { darkPicture } from "./face-pictures.ts";
import { drawn } from "./feedback-workspace.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { element } from "./pages.ts";
import { START } from "./records.ts";

const SITE = "https://test.iamreal.tw";
const ADMIN_ORIGIN = `https://${ADMIN.host}`;
const FACE = "/faces/black-bear";
const [panel, listed, unlisted, missing, unavailable, related, received, sameMessage, noMatch, unreadableRelated, lookBack, details, patrolCase, unreadablePatrol] = block("admin.md", "回饋提到的卡面");
let worker: TestWorker;
let key: SigningKey;
let maintainer: string;
let serviceToken: string;
let sendCount = 0;

before(async () => {
  key = await signingKey("report-test-key");
  maintainer = await accessJwt(key, maintainerClaims(START));
  serviceToken = await accessJwt(key, serviceTokenClaims(START));
  worker = await startWorker();
  await prepare(worker, "台灣黑熊");
});
after(() => worker?.close());

async function prepare(instance: TestWorker, name: string) {
  await instance.setAccessCerts(certsOf(key));
  await instance.setClock(START);
  assert.equal(await instance.faces.setCategory("animals", "動物", 1, []), "done");
  const listing = await instance.faces.list({
    code: "black-bear", name, credit: "@alice", creditUrl: "",
    designer: "official", series: null, ink: "light", shade: "standard", licence: "repository",
  }, ["animals"], await darkPicture());
  assert.ok(listing.listed, JSON.stringify(listing));
}

function admin(path: string, jwt: string, body?: string, instance = worker): Promise<Response> {
  return instance.fetch(`${ADMIN_ORIGIN}${path}`, {
    redirect: "manual",
    headers: { "Cf-Access-Jwt-Assertion": jwt, ...(body !== undefined && {
      "Content-Type": "application/x-www-form-urlencoded", "Sec-Fetch-Site": "same-origin", Origin: ADMIN_ORIGIN,
    }) },
    ...(body !== undefined && { method: "POST", body }),
  });
}

async function report(message: string): Promise<string> {
  const before = new Set((await worker.connectionLog()).map(({ key }) => key));
  const res = await worker.fetch("/api/v1/feedback", {
    method: "POST",
    headers: { "CF-Connecting-IP": `203.0.113.${++sendCount}`, "Content-Type": "application/json" },
    body: JSON.stringify({ message, client: "web" }),
  });
  assert.equal(res.status, 204, await res.text());
  const added = (await worker.connectionLog()).filter(({ key }) => !before.has(key));
  assert.equal(added.length, 1);
  const [stored] = added;
  assert.equal(stored!.entry.message, message);
  assert.deepEqual(Object.keys(stored!.entry).sort(), ["device", "email", "message", "received"]);
  assert.equal(stored!.entry.email, null);
  return `/admin/feedback/${stored!.key.split("/").at(-1)!.replace(/\.json$/, "")}`;
}

test("a public face links to feedback with only the face path in the fragment", async () => {
  const [label] = block("face-page.md", "回報問題");
  const page = await (await worker.fetch(FACE)).text();
  assert.ok(page.includes(`href="/feedback#${FACE}">${label}</a>`));
  const [back] = block("feedback.md", "從卡面頁打開時");
  const feedback = await (await worker.fetch("/feedback")).text();
  // The way back to the face, hidden until the script fills its link from the fragment.
  const way = element(feedback, "p", "data-face-back");
  assert.deepEqual([way.attributes.has("hidden"), way.inner], [true, `<a>${back}</a>`]);
});

test("a maintainer can recognize a resend and mark it after checking the current face", async () => {
  const message = `${SITE}${FACE}\n\n假檢舉：舊名稱「黑熊」。`;
  const first = await report(message);
  const again = await report(message);
  assert.notEqual(again, first);
  const detail = await drawn(await (await admin(again, maintainer)).text());
  assert.ok(detail.includes(`<h2>${panel}</h2>`));
  assert.match(detail, /href="https:\/\/test\.iamreal\.tw\/faces\/black-bear"[^>]*>台灣黑熊<\/a>/);
  assert.ok(detail.includes(listed!));
  assert.ok(detail.includes(`href="${first}?show=all"`));
  assert.ok(detail.includes(received!.split("{time} ")[1]!));
  assert.ok(detail.includes(sameMessage!));
  // The face's details in the admin; no patrol case, and none said to be unknown.
  assert.ok(detail.includes(`href="/admin/faces#face-black-bear">${details}</a>`));
  assert.ok(!detail.includes(patrolCase!) && !detail.includes(unreadablePatrol!));

  const marked = await admin(`${again}/state`, maintainer, "show=all&state=wontfix");
  assert.equal(marked.status, 303);
  assert.match(await drawn(await (await admin(again, maintainer)).text()), /role="radio" aria-checked="true"[^>]* value="wontfix"/);
  assert.doesNotMatch(await (await worker.fetch(FACE)).text(), /假檢舉/);
  assert.equal((await worker.fetch(again)).status, 404);
  assert.equal((await admin("/admin/faces/black-bear/ban", serviceToken, "action=ban&version=1.0&reason=request")).status, 403);
  const ai = await (await admin(again, serviceToken)).json() as Record<string, unknown>;
  assert.equal(ai.message, message);
  assert.equal(ai.state, "wontfix");
  assert.equal(ai.screenshots, 0);
  assert.ok(!Object.hasOwn(ai, "report"));

  assert.equal(await worker.faces.ban("black-bear"), "done");
  assert.ok((await drawn(await (await admin(again, maintainer)).text())).includes(unlisted!));
  const face = await (await worker.fetch(FACE)).text();
  const [publicUnlisted] = block("face-page.md", "已下架");
  assert.ok(face.includes(publicUnlisted!));
  assert.doesNotMatch(face, /假檢舉/);
});

test("an unknown face has a status and a foreign link remains plain feedback text", async () => {
  const absent = await report(`${SITE}/faces/missing\n\n假檢舉`);
  assert.ok((await drawn(await (await admin(absent, maintainer)).text())).includes(missing!));
  for (const url of [`${SITE}.example.com${FACE}`, `${SITE}${FACE}?private=alice`, `https://test.iamreal.tw@other.example${FACE}`, `${SITE}/faces/island`, `${SITE}/faces/toolong-code`]) {
    const foreign = await report(`${url}\n\n假檢舉`);
    const detail = await drawn(await (await admin(foreign, maintainer)).text());
    assert.ok(detail.includes(url));
    assert.ok(!detail.includes(`href="${url}"`));
    assert.ok(!detail.includes(panel!));
  }
});

test("a report still resolves by code after the work is renamed", async () => {
  const prior = await startWorker();
  try {
    await prepare(prior, "黑熊");
    const path = await report(`${SITE}${FACE}#report-problem\n\n假檢舉`);
    const receipt = (await worker.connectionLog()).find(({ key }) => key.endsWith(`${path.split("/").at(-1)}.json`));
    assert.ok(receipt);
    // This base has no rename action. Keep the same receipt across the two versions of the face.
    await prior.putInConnectionLogBucket(receipt.key, receipt.text);
    const before = await drawn(await (await admin(path, maintainer, undefined, prior)).text());
    assert.ok(before.includes(`href="${SITE}${FACE}" rel="noreferrer">黑熊</a>`));
    const after = await drawn(await (await admin(path, maintainer)).text());
    assert.ok(after.includes(`href="${SITE}${FACE}" rel="noreferrer">台灣黑熊</a>`));
  } finally {
    await prior.close();
  }
});

test("a problem with card proof settings does not block existing feedback", async () => {
  const path = await report("一般回饋");
  await worker.setSettings({ CARD_PROOFS_PAUSED: "yes" });
  try {
    const response = await admin(path, maintainer);
    assert.equal(response.status, 200);
    assert.match(await drawn(await response.text()), /一般回饋/);
  } finally {
    await worker.setSettings({});
  }
});

test("maintainers can review older matches beyond the newest batch", async () => {
  const link = `${SITE}${FACE}`;
  const older = await report(`${link}\n\n較早收到的假檢舉`);
  await worker.setClock(new Date(START.getTime() + 1000));
  for (let i = 0; i < 20; i++) await report(`其他回饋 ${i + 1}`);
  const current = await report(`${link}\n\n另一則假檢舉`);
  const firstPage = await drawn(await (await admin(current, maintainer)).text());
  assert.ok(firstPage.includes(noMatch!));
  assert.ok(!firstPage.includes(`href="${older}?show=all"`));
  const olderPage = /href="([^"]+#face-report)">([^<]+)<\/a>/.exec(firstPage);
  assert.equal(olderPage?.[2], lookBack);
  const next = await drawn(await (await admin(unescapeHtml(olderPage![1]!), maintainer)).text());
  assert.ok(next.includes(related!));
  assert.ok(next.includes(`href="${older}?show=all"`));
  assert.doesNotMatch(next.slice(next.indexOf('id="face-report"')), /其他回饋 1/);

  await worker.faces.overload(true);
  try {
    const detail = await drawn(await (await admin(current, maintainer)).text());
    assert.ok(detail.includes(unavailable!));
    assert.ok(!detail.includes(unlisted!));
  } finally {
    await worker.faces.overload(false);
  }

  await worker.failConnectionLog("feedback-list");
  try {
    const response = await admin(current, maintainer);
    const detail = await drawn(await response.text());
    assert.equal(response.status, 200, detail);
    assert.ok(detail.includes(unreadableRelated!));
    assert.ok(detail.includes(`href="${current}#face-report">${block("admin.md", "回饋清單與逐筆處理")[6]}</a>`));
  } finally {
    await worker.failConnectionLog(false);
  }
  assert.ok((await drawn(await (await admin(current, maintainer)).text())).includes(noMatch!));
});

test("patrol cases that cannot be read are said to be unknown, not absent", async () => {
  const path = await report(`${SITE}${FACE}\n\n假檢舉`);
  await worker.putInConnectionLogBucket("admin/face-patrol.json", "broken");
  try {
    const detail = await drawn(await (await admin(path, maintainer)).text());
    assert.ok(detail.includes(unreadablePatrol!));
    assert.ok(detail.includes(`>${details}</a>`));
  } finally {
    await worker.putInConnectionLogBucket("admin/face-patrol.json", JSON.stringify({ day: "", checked: {} }));
  }
});
