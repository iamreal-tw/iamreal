// The feedback page (/feedback; design/copy/feedback.md, ADR-0041), through
// the Worker's HTTP (test/harness.ts): its words against feedback.md, the
// sentences its script shows (on the form, as data-*) against the tables of
// feedback.md, the script it loads and nothing of another site, and its
// headers. What the script does in a browser is web/test/worker-card-proof.ts's
// to check; that site/feedback.js is the file its sources make is
// test/feedback-script.test.ts's.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { block, copySection, copyLines, unescapeHtml, wantLines } from "./copy.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { checkNavAndFoot, checkVisitorHeaders, getPage, pagesWorld } from "./pages.ts";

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
  const form = /<form id="feedback"[^>]*>/.exec(page)?.[0] ?? "";
  const value = new RegExp(` data-${name}="([^"]*)"`).exec(form)?.[1];
  return value === undefined ? undefined : unescapeHtml(value);
}

describe("the feedback page", () => {
  test("is there: every line of feedback.md's page, in order; the tab's title; no link preview; the navigation bar and the foot", async () => {
    const { status, page, res } = await getPage(worker, "/feedback");
    assert.equal(status, 200);
    checkVisitorHeaders("/feedback", res, { cache: "public, max-age=60", script: true });
    // The screenshots chosen, each with its 移除, are listed by the script; the page has an empty list.
    wantLines(page, copyLines(block("feedback.md", "頁面"), "{device}", "", "{file}", "", "移除", ""));
    assert.ok(page.includes("<title>意見回饋｜島民證明</title>"));
    assert.ok(!page.includes('property="og:title"'), "no link preview");
    checkNavAndFoot("/feedback", page);
    // The line of the device is written by the script; the page has its start, and an empty place for the rest.
    assert.ok(page.includes('<p class="device" data-device hidden>送出時會一起帶上：<span data-device-list></span></p>'));
    assert.ok(page.includes("<noscript><p class=\"error\">" + block("feedback.md", "沒有 JavaScript 時")[0] + "</p></noscript>"));
    assert.ok(page.includes(`<p class="done" data-done role="status" hidden>${block("feedback.md", "送出之後", 1)[0]}</p>`), "收到了 is on the page, hidden until the script shows it");
    assert.match(copySection("feedback.md", "頁面"), /「隱私權說明」是連結，連到 `\/privacy#feedback`/);
    assert.ok(page.includes('<a href="/privacy#feedback">隱私權說明</a>'));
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
    assert.ok(page.includes('<form id="feedback" method="post" action="/feedback" novalidate'));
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
    assert.match(block("feedback.md", "頁面").join("\n"), /\{file\}　\[ 移除 \]/);
  });

  test("its screenshots: PNG and JPEG are what can be chosen, several at a time; the button to choose them and their list, hidden until the script shows them", async () => {
    const { page } = await getPage(worker, "/feedback");
    assert.ok(page.includes('<input type="file" id="feedback-screenshots" accept="image/png,image/jpeg" multiple hidden>'), "the box the button opens");
    assert.match(page, /<label for="feedback-pick">截圖（選填）<\/label>\n<button type="button" id="feedback-pick" class="pick" aria-describedby="feedback-screenshots-note feedback-screenshots-made" hidden>選擇截圖<\/button>/);
    assert.ok(page.includes('<ul class="screenshots" data-screenshots></ul>'));
  });

  test("the names it writes for the browser and the operating system are feedback.md's table, every code of spec/counts.md's", async () => {
    const { page } = await getPage(worker, "/feedback");
    const names = JSON.parse(data(page, "names")!) as Record<string, string>;
    assert.deepEqual(names, Object.fromEntries(rows("頁面").map(([code, name]) => [code, name])));
    const { BROWSERS, OSES } = await import("iamreal-protocol/counts.ts");
    assert.deepEqual(Object.keys(names).sort(), [...new Set<string>([...BROWSERS, ...OSES])].sort());
    // `{device}` as feedback.md's example writes it: 網頁版、瀏覽器 Chrome 131、作業系統 Windows 10.0.
    const example = /`(網頁版、[^`]*)`/.exec(copySection("feedback.md", "頁面"))?.[1];
    assert.equal(example, `${data(page, "client")}${data(page, "joiner")}${data(page, "browser-word")} ${names.chrome} 131${data(page, "joiner")}${data(page, "os-word")} ${names.windows} 10.0`);
  });

  test("from a card proof that stopped (從過卡出錯的畫面打開時): the line of the request ID and the sentence under the box are feedback.md's, on the page for the script to show; the ID itself is not, as it is in the address's # only", async () => {
    const { page } = await getPage(worker, "/feedback");
    const [line] = block("feedback.md", "從過卡出錯的畫面打開時", 0);
    assert.equal(line, "請求編號：3f9c2a7e5b1d4c80", "feedback.md's example ID is card-proof.md's");
    assert.equal(data(page, "request-line"), line!.replace("3f9c2a7e5b1d4c80", "{request_id}"));
    const [note] = block("feedback.md", "從過卡出錯的畫面打開時", 1);
    assert.ok(page.includes(`<p class="small" id="feedback-request-note" data-request-note hidden>${note}</p>`), "the sentence, hidden until the script fills the box");
    assert.ok(!page.includes("3f9c2a7e5b1d4c80"));
    assert.match(copySection("feedback.md", "從過卡出錯的畫面打開時"), /1 到 64 個 0–9、a–f 的字元/);
  });

  test("the box's limit is 4,000 characters, as the back end's; the counter's place and the button, hidden until the script shows them", async () => {
    const { page } = await getPage(worker, "/feedback");
    assert.ok(page.includes('<p class="small count" hidden><span data-count>0</span> / 4,000</p>'));
    assert.match(copySection("feedback.md", "頁面"), /`\{count\} \/ 4,000`/);
    assert.ok(page.includes('<button type="submit" class="button" disabled hidden>送出</button>'), "hidden and disabled: Enter in a box sends nothing without the script");
  });
});
