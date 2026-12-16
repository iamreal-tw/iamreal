import assert from "node:assert/strict";
import { test } from "node:test";
import { FACES_KEY } from "../src/face-list.ts";
import { patrolPage, staleCasePage } from "../src/admin/patrol-page.ts";
import { taiwanTimeWithZone } from "../src/admin/time.ts";
import { ADMIN, accessJwt, certsOf, maintainerClaims, serviceTokenClaims, signingKey } from "./access.ts";
import { block } from "./copy.ts";
import { darkPicture } from "./face-pictures.ts";
import { drawn } from "./feedback-workspace.ts";
import { startWorker } from "./harness.ts";
import { patrol } from "./patrol-cases.ts";
import { START } from "./records.ts";
import { assertSameBytes } from "./same-bytes.ts";

const origin = `https://${ADMIN.host}`;
const path = "/admin/patrol";
const [
  title, pendingHeading, noPending, results, intro, imagePart, namePart, seriesPart, termsPart, viewPicture, details, createdLabel, retentionLabel, dismissed, handled, closed, back,
  changedNotice, expired, disabled, unreadable, retry, noResults, choose, missingCase, partsLabel, versionLabel, toUnlist, reportsHeading, unreadableReports, noReports, older, reportLabel, caseLabel,
] = block("admin.md", "作品巡查");
const reportCopy = block("admin.md", "回饋提到的卡面");

test("a failed check cannot stop publication; a maintainer can inspect and resolve the current public version only", async t => {
  const worker = await startWorker();
  t.after(() => worker.close());
  const key = await signingKey("patrol-test-key");
  await worker.setAccessCerts(certsOf(key));
  await worker.setClock(START);
  const jwt = await accessJwt(key, maintainerClaims(START));
  const ai = await accessJwt(key, serviceTokenClaims(START));
  const admin = (url: string, body?: string, token = jwt) => worker.fetch(origin + url, {
    redirect: "manual",
    headers: { "Cf-Access-Jwt-Assertion": token, Origin: origin, "Content-Type": "application/x-www-form-urlencoded" },
    ...(body !== undefined && { method: "POST", body }),
  });
  assert.equal((await admin(path, undefined, ai)).status, 403);
  assert.equal((await worker.fetch(path)).status, 404);
  const empty = await (await admin(path)).text();
  // Disabled, and no case: two lines, neither standing for the other.
  for (const line of [noPending, disabled, noResults, choose]) assert.ok(empty.includes(line!), line);
  const picture = await darkPicture();
  await worker.faces.setCategory("animals", "動物", 1, []);
  const list = (code: string, bytes = picture) => worker.faces.list({
    code, name: "黑熊 <山林>", credit: "@alice", creditUrl: "", ink: "light", shade: "standard",
    licence: "repository", designer: "official", series: null,
  }, ["animals"], bytes);
  assert.ok((await list("bear")).listed);

  // The real published files go to the job with a fake service, and the
  // local Worker's admin reads the private file written by that job.
  let files = await worker.files();
  await patrol(worker, START, () => "offline");
  assert.ok((await list("deer", await darkPicture())).listed);
  files = await worker.files();
  const next = new Date(START.getTime() + 86_400_000);
  await worker.setClock(next);
  await patrol(worker, next, () => ["image", "name"]);
  const checkPending = async (n: number, token = jwt) => {
    const response = await admin("/admin/", undefined, token);
    assert.equal(response.status, 200);
    const overview = await response.text();
    const tasks = block("admin.md", "總覽與待辦數");
    assert.ok(overview.includes(`${tasks[5]}</span> <strong>${tasks[11]!.replace("{N}", String(n))}</strong>`));
    const sidebar = overview.split("</nav>")[0]!;
    const link = /<a\b[^>]* href="\/admin\/patrol"[^>]*>(.*?)<\/a>/.exec(sidebar);
    assert.equal(link?.[1]?.replace(/<[^>]+>/g, ""), `${title} ${tasks[6]} ${n}`);
  };
  await checkPending(2);
  // A report of the face, and one of another: only the first is related.
  let sent = 0;
  const report = async (message: string) => {
    const before = new Set((await worker.connectionLog()).map(f => f.key));
    const res = await worker.fetch("/api/v1/feedback", {
      method: "POST", body: JSON.stringify({ message, client: "web" }),
      headers: { "CF-Connecting-IP": `203.0.113.${++sent}`, "Content-Type": "application/json" },
    });
    assert.equal(res.status, 204);
    const added = (await worker.connectionLog()).find(f => !before.has(f.key))!;
    return added.key.split("/").at(-1)!.replace(/\.json$/, "");
  };
  const reported = await report("https://test.iamreal.tw/faces/bear\n\n假檢舉");
  await report("https://test.iamreal.tw/faces/deer\n\n另一則假檢舉");
  const queue = await (await admin(path)).text();
  assert.ok(queue.includes(choose!));
  assert.doesNotMatch(queue, /name="version"/);
  const caseLink = "/admin/patrol?case=bear#patrol-case";
  assert.ok(queue.includes(`href="${caseLink}"`));
  const page = await (await admin(caseLink)).text();
  assert.match(page, /<div id="patrol" class="reading">/);
  assert.match(page, /href="\/admin\/patrol\?case=bear#patrol-case" aria-current="page"/);
  assert.ok(page.includes(`href="/admin/faces#face-bear">${details!}</a>`));
  assert.ok(page.includes(`href="/admin/patrol#case-bear">${back!}</a>`));
  assert.match(page, /黑熊 &lt;山林&gt;/);
  for (const line of [title, pendingHeading, intro, imagePart, namePart, viewPicture, createdLabel, dismissed, handled, disabled, noResults, partsLabel, versionLabel, toUnlist, reportsHeading]) assert.ok(page.includes(line!), line);
  assert.ok(page.includes(`${versionLabel!}　${taiwanTimeWithZone(START.toISOString())}`));
  const deadline = new Date(next.getTime() + 90 * 86_400_000);
  const retention = `${retentionLabel!}　${taiwanTimeWithZone(deadline.toISOString())}`;
  assert.ok(page.includes(retention), retention);
  assert.doesNotMatch(page, /@alice/);
  // The related feedback are links to the feedback, none of their words.
  const reports = page.slice(page.indexOf('id="patrol-reports"'));
  assert.ok(reports.includes(`href="/admin/feedback/${reported}?show=all"`));
  assert.equal(reports.match(/href="\/admin\/feedback\//g)?.length, 1);
  assert.doesNotMatch(page, /假檢舉/);
  const feedback = await drawn(await (await admin(`/admin/feedback/${reported}`)).text());
  assert.ok(feedback.includes(`href="/admin/faces#face-bear">${reportCopy[11]}</a>`));
  assert.ok(feedback.includes(`href="${caseLink}">${reportCopy[12]}</a>`));
  assert.equal((await admin("/admin/patrol?case=nobody")).status, 404);
  assert.ok((await (await admin("/admin/patrol?case=nobody")).text()).includes(missingCase!));
  assert.equal((await admin("/admin/patrol?case=%3Cb%3E")).status, 404);
  const version = /name="version" value="([^"]+)"/.exec(page)![1]!;
  const body = `code=bear&version=${version}&result=dismissed`;
  const url = `${path}/image?code=bear&version=${version}`;
  assertSameBytes(await (await admin(url)).arrayBuffer(), picture);
  assert.equal((await admin(path, body, ai)).status, 403);
  await worker.setClock(new Date(next.getTime() + 86_400_000));
  const saved = await admin(path, body);
  assert.equal(saved.status, 303, await saved.text());
  assert.equal(saved.headers.get("location"), caseLink);
  const stale = await admin(path, body);
  assert.equal(stale.status, 409);
  const notice = await stale.text();
  assert.ok(notice.includes(closed!) && notice.includes(`href="${caseLink}">${back!}`));
  await checkPending(1);
  const resolved = await (await admin(caseLink)).text();
  assert.ok(resolved.includes(`${results!}　<strong>${dismissed!}</strong>`));
  assert.ok(resolved.slice(resolved.indexOf('id="case-bear"')).includes(retention), retention);
  assert.doesNotMatch(resolved.slice(resolved.indexOf('id="patrol-case"')), /name="version"/);
  assert.deepEqual((await worker.files()).find(f => f.key === FACES_KEY), files.find(f => f.key === FACES_KEY));
  // The other case: its listing changes before the decision is sent.
  const deer = await (await admin("/admin/patrol?case=deer")).text();
  const deerVersion = /name="version" value="([^"]+)"/.exec(deer)![1]!;
  assert.equal(await worker.faces.ban("deer"), "done");
  const changed = await admin(path, `code=deer&version=${deerVersion}&result=handled`);
  assert.equal(changed.status, 409);
  const told = await changed.text();
  assert.ok(told.includes(changedNotice!) && told.includes(`href="/admin/patrol">${back!}`));
  assert.equal(await worker.faces.ban("bear"), "done");
  assert.equal((await admin(url)).status, 404);
  assert.doesNotMatch(await (await admin(path)).text(), /id="bear"/);

  // Even with the provider turned off, the deployed hourly entry must clean
  // both pending and resolved cases without a visit to the admin.
  await worker.setClock(deadline);
  await checkPending(0, await accessJwt(key, maintainerClaims(deadline)));
  await worker.runSchedule();
  const progress = (await worker.connectionLog()).find(f => f.key === "admin/face-patrol.json");
  assert.ok(progress);
  assert.doesNotMatch(progress.text, /dismissed|image|created/);
});

test("the page says whether the patrol runs, apart from what it found; a decision too late says it expired", async () => {
    const frame = (enabled: boolean) => ({ host: ADMIN.host, section: null, newFeedback: null, pendingFeedback: null, readAt: START.toISOString(), stylesheet: "/admin/admin.css?v=00000000000000", patrol: { enabled, pending: 0 }, cardProofs: "taken" } as const);
  const work = { code: "bear", version: "3-0-0", line: 3, sha256: "0".repeat(64), name: "黑熊", series: null, since: START.toISOString(), parts: ["image"] as const, created: START.getTime(), result: null, expires: START.getTime() + 90 * 86_400_000 };
  for (const enabled of [true, false]) {
    for (const cases of [[], [work]]) {
      const page = await patrolPage(frame(enabled), { cases, selected: null, reports: null, reportBefore: null });
      assert.equal(page.includes(disabled!), !enabled);
      assert.equal(page.includes(noPending!), cases.length === 0);
      assert.ok(!page.includes(unreadable!));
    }
  }
  const failed = await patrolPage(frame(true), { cases: null, selected: null, reports: null, reportBefore: null });
  assert.ok(failed.includes(unreadable!) && failed.includes(retry!));
  assert.ok(!failed.includes(noPending!) && !failed.includes(noResults!));
  assert.ok((await staleCasePage(frame(true), "expired", "bear")).includes(expired!));
});
