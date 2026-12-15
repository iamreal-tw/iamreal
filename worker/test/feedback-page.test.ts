// The feedback page (/feedback; design/copy/feedback.md, ADR-0041), through
// the Worker's HTTP (test/harness.ts): its words against feedback.md, the
// sentences its script shows (on the form, as data-*) against the tables of
// feedback.md, the script it loads and nothing of another site, and its
// headers. What the script does in a browser is web/test/worker-card-proof.ts's
// to check; that site/feedback.js is the file its sources make is
// test/feedback-script.test.ts's.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { block, copySection, copyLines, notOnPage, unescapeHtml, wantLines } from "./copy.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { attributesOf, checkNavAndFoot, checkVisitorHeaders, element, getPage, pagesWorld } from "./pages.ts";

let worker: TestWorker;
before(async () => {
  worker = await startWorker();
  await worker.setVerifier("stand-in");
  await pagesWorld(worker, "2026-11-18", []);
});
after(() => worker.close());

/** The rows of a table of feedback.md's section: the cells of each, without the backquotes. */
function rows(heading: string): string[][] {
  return copySection("feedback.md", heading)
    .split("\n")
    .filter((l) => l.startsWith("| ") && !l.startsWith("|---"))
    .slice(1)
    .map((l) => l.slice(2, -2).split(" | ").map((c) => c.replace(/^`(.*)`$/, "$1")));
}

/** A data-* attribute of the form, read. */
function data(page: string, name: string): string | undefined {
  const value = element(page, "form", 'id="feedback"').attributes.get(`data-${name}`);
  return value === undefined ? undefined : unescapeHtml(value);
}

describe("the feedback page", () => {
  test("is there: every line of feedback.md's page, in order; the tab's title; no link preview; the navigation bar and the foot", async () => {
    const { status, page, res } = await getPage(worker, "/feedback");
    assert.equal(status, 200);
    checkVisitorHeaders("/feedback", res, { cache: "public, max-age=60", script: true });
    // The screenshots chosen, each with its 移除, are shown by the script (選好的截圖); the page has an empty list.
    wantLines(page, copyLines(block("feedback.md", "頁面")));
    assert.ok(page.includes("<title>意見回饋｜島民證明</title>"));
    assert.ok(!page.includes('property="og:title"'), "no link preview");
    checkNavAndFoot("/feedback", page);
    // What is sent of the device is not listed: the privacy page says it (#634). How long feedback is kept is (#1797).
    notOnPage(page, "送出時會一起帶上", "拍攝地點");
    assert.ok(page.includes("<noscript><p class=\"error\">" + block("feedback.md", "沒有 JavaScript 時")[0] + "</p></noscript>"));
    const done = element(page, "p", "data-done");
    // 收到了 is on the page, hidden until the script shows it.
    assert.equal(done.inner, block("feedback.md", "送出之後", 1)[0]);
    assert.deepEqual(attributesOf(done, "class", "role", "hidden"), { class: "done", role: "status", hidden: "" });
    assert.match(copySection("feedback.md", "頁面"), /「隱私權說明」是連結，連到 `\/privacy#feedback`/);
    // Above 送出: how long, on its own line; under it, folded, who else may keep it, the last sentence's 隱私權說明 a link (#1797).
    const form = block("feedback.md", "頁面");
    const kept = form.indexOf("回饋和截圖會在本站後台保存 90 天。");
    assert.ok(kept > 0);
    const [summary, ...more] = form.slice(kept + 1, form.indexOf("[ 送出 ]") - 1);
    assert.equal(more.length, 2);
    assert.ok(page.includes(`<p class="small privacy">${form[kept]}</p><details class="small kept"><summary>${summary}</summary><p>${more[0]}</p><p>${more[1]!.replace("隱私權說明", '<a href="/privacy#feedback">隱私權說明</a>')}</p></details>`), "the line, then the folded part");
  });

  test("loads its form's script and no other: not the counts' (it is not counted), not the copy buttons'", async () => {
    const { page } = await getPage(worker, "/feedback");
    assert.deepEqual([...page.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]), ['<script src="/feedback.js" defer>']);
  });

  test("nothing of another site: every address the page loads, links to or sends to is this site's own, but the repository the navigation bar and the foot link to", async () => {
    const { page } = await getPage(worker, "/feedback");
    const addresses = [...page.matchAll(/\b(?:src|href|action)="([^"]*)"/g)].map((m) => m[1]!);
    assert.ok(addresses.length > 0);
    for (const a of addresses) assert.ok(/^\/(?!\/)/.test(a) || a === "https://github.com/iamreal-tw/iamreal", `${a} is of this site`);
    const form = element(page, "form", 'id="feedback"').attributes;
    assert.ok(form.get("method") === "post" && form.get("action") === "/feedback" && form.has("novalidate"), "posted to this site, and the script checks the boxes");
  });

  test("the sentences its script shows are feedback.md's, on the form: 送出中, and one for each reason it is not sent", async () => {
    const { page } = await getPage(worker, "/feedback");
    assert.equal(data(page, "sending"), block("feedback.md", "送出之後", 0)[0]);
    // 截圖太大 before 超過: the reason of a screenshot too large says the text is not over 4,000.
    const want: Readonly<Record<string, string>> = { 截圖太大: "screenshot-too-large", 超過: "too-long", email: "email", 連不上: "network", rate_limited: "rate-limited", full_today: "full-today", malformed: "malformed", 其他: "other" };
    const table = rows("送出之後");
    assert.equal(table.length, Object.keys(want).length, "a sentence for each reason");
    for (const [reason, sentence] of table) {
      const name = Object.entries(want).find(([key]) => reason!.includes(key))?.[1];
      assert.ok(name !== undefined, `feedback.md's reason ${reason} is one the page has`);
      assert.equal(data(page, `message-${name}`), sentence, `${reason}: data-message-${name}`);
    }
    assert.equal(data(page, "message-rate-limited"), block("too-many-requests.md", "頁面")[2], "the same sentence as the page of too many requests");
  });

  test("the sentences its script shows when a screenshot is not taken are feedback.md's, on the form, and so is 移除", async () => {
    const { page } = await getPage(worker, "/feedback");
    const want: Readonly<Record<string, string>> = { 三張: "screenshots-most", PNG: "screenshot-type", "1 MiB": "screenshot-too-large" };
    const table = rows("附上截圖時");
    assert.equal(table.length, Object.keys(want).length, "a sentence for each reason");
    for (const [reason, sentence] of table) {
      const name = Object.entries(want).find(([key]) => reason!.includes(key))?.[1];
      assert.ok(name !== undefined, `feedback.md's reason ${reason} is one the page has`);
      assert.equal(data(page, `message-${name}`), sentence, `${reason}: data-message-${name}`);
    }
    assert.equal(data(page, "remove"), "移除");
    assert.match(copySection("feedback.md", "選好的截圖"), /下面是「移除」/);
  });

  test("the words of the screenshots chosen (選好的截圖) are feedback.md's, on the form: 處理中 in a cell being made, and the names a screen reader reads of a thumbnail and of its 移除", async () => {
    const { page } = await getPage(worker, "/feedback");
    assert.deepEqual(block("feedback.md", "選好的截圖", 0), ["處理中"]);
    assert.equal(data(page, "making"), "處理中");
    const [thumbnail, remove] = block("feedback.md", "選好的截圖", 1);
    assert.equal(data(page, "screenshot"), thumbnail);
    assert.equal(data(page, "remove-screenshot"), remove);
    assert.deepEqual([thumbnail, remove], ["截圖 {number}", "移除截圖 {number}"], "the names #643 gives them");
  });

  test("its screenshots: PNG and JPEG are what can be chosen, several at a time; the button to choose them and their list, hidden until the script shows them", async () => {
    const { page } = await getPage(worker, "/feedback");
    const box = element(page, "input", 'id="feedback-screenshots"');
    assert.deepEqual(attributesOf(box, "type", "accept", "multiple", "hidden"), { type: "file", accept: "image/png,image/jpeg", multiple: "", hidden: "" }, "the box the button opens");
    // 選擇截圖 is the shared second button (design/ui), right after its label.
    assert.match(page, /<label for="feedback-pick">截圖（選填）<\/label>\s*<button [^>]*id="feedback-pick"/);
    const pick = element(page, "button", 'id="feedback-pick"');
    assert.equal(pick.inner, "選擇截圖");
    assert.deepEqual(attributesOf(pick, "type", "aria-describedby", "hidden", "data-slot"), { type: "button", "aria-describedby": "feedback-screenshots-note", hidden: "", "data-slot": "button" });
    const list = element(page, "ul", "data-screenshots");
    assert.deepEqual([list.attributes.get("class"), list.inner], ["screenshots", ""]);
  });

  test("from a card proof that stopped (從過卡出錯的畫面打開時): the line of the request ID and the sentence under the box are feedback.md's, on the page for the script to show; the ID itself is not, as it is in the address's # only", async () => {
    const { page } = await getPage(worker, "/feedback");
    const [line] = block("feedback.md", "從過卡出錯的畫面打開時", 0);
    assert.equal(line, "請求編號：3f9c2a7e5b1d4c80", "feedback.md's example ID is card-proof.md's");
    assert.equal(data(page, "request-line"), line!.replace("3f9c2a7e5b1d4c80", "{request_id}"));
    const [note] = block("feedback.md", "從過卡出錯的畫面打開時", 1);
    const sentence = element(page, "p", 'id="feedback-request-note"');
    assert.equal(sentence.inner, note);
    assert.deepEqual(attributesOf(sentence, "class", "data-request-note", "hidden"), { class: "small", "data-request-note": "", hidden: "" }, "the sentence, hidden until the script fills the box");
    assert.ok(!page.includes("3f9c2a7e5b1d4c80"));
    assert.match(copySection("feedback.md", "從過卡出錯的畫面打開時"), /1 到 64 個 0–9、a–f 的字元/);
  });

  test("the box's limit is 4,000 characters, as the back end's; the counter's place and the button, hidden until the script shows them", async () => {
    const { page } = await getPage(worker, "/feedback");
    const counter = element(page, "p", 'class="small count"');
    // The counter's place, hidden; data-count with no value, which no count reads as an action.
    assert.deepEqual([counter.attributes.has("hidden"), counter.inner], [true, "<span data-count>0</span> / 4,000"]);
    assert.match(copySection("feedback.md", "頁面"), /`\{count\} \/ 4,000`/);
    const send = element(page, "button", 'type="submit"');
    assert.equal(send.inner, "送出");
    // Hidden and disabled: Enter in a box sends nothing without the script. The shared main button.
    assert.deepEqual(attributesOf(send, "disabled", "hidden", "data-slot"), { disabled: "", hidden: "", "data-slot": "button" });
    // The boxes are the shared ones (design/ui): their focus is the text fields' (design/DESIGN.md, 無障礙).
    assert.equal(element(page, "textarea", 'id="feedback-message"').attributes.get("data-slot"), "textarea");
    assert.equal(element(page, "input", 'id="feedback-email"').attributes.get("data-slot"), "input-group-control");
  });
});
