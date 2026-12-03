// The words of the studio's pages and mails are design/copy/studio.md's:
// every page, rendered and read as text, is its code block of the copy
// file, line for line and nothing more; every mail is its two blocks. The
// sentences are read from the copy file, never written again here.
import assert from "node:assert/strict";
import { test } from "node:test";
import { block, codeBlocks, copySection } from "../../worker/test/copy.ts";
import { mailOf } from "../src/mails.ts";
import { PROBLEMS, accountPage, codePage, loginPage, signupPage, tooManyRequestsPage } from "../src/pages.ts";
import { REVIEW_PROBLEMS, designersPage, reviewProblemPage, signupsPage } from "../src/review/pages.ts";

const COPY = "studio.md";
/** The production studio, as the copy file's examples write it. */
const SETTING = { host: "studio.iamreal.tw", site: "iamreal.tw", mail_from: "no-reply@studio.iamreal.tw" };

/** A page as its reader sees it: the text between the tags of <body>, its lines joined. */
function textOf(page: string): string {
  const body = page.slice(page.indexOf("<body>"));
  const unescaped = body.replace(/<[^>]*>/g, "\n").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#34;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  return unescaped.split("\n").map((l) => l.trim()).filter((l) => l !== "").join("");
}

/** The lines of a code block as a page shows them: a button's [ ] and a link's [ ](網址) taken off, the lines joined. */
const shown = (lines: readonly string[]): string =>
  lines
    .map((l) => l.trim().replace(/\[ ([^\]]*) \]/g, "$1").replace(/\[([^\]]*)\]\(網址\)/g, "$1"))
    .filter((l) => l !== "")
    .join("");

/** What every page starts with: the bar's line of the copy file, then the studio's domain. */
const bar = (): string => shown(block(COPY, "每一頁")) + SETTING.host;

test("the sign-up page is the copy file's", () => {
  assert.equal(textOf(signupPage(SETTING)), bar() + shown(block(COPY, "註冊")));
});

test("the login page is the copy file's", () => {
  assert.equal(textOf(loginPage(SETTING)), bar() + shown(block(COPY, "登入")));
});

test("the page that takes a code is the copy file's", () => {
  assert.equal(textOf(codePage(SETTING, "alice@example.com")), bar() + shown(block(COPY, "輸入驗證碼")));
});

test("the page of an account that waits is the copy file's", () => {
  assert.equal(textOf(accountPage(SETTING, { email: "alice@example.com", name: "Alice", link: "@alice", state: "pending", author: "a-7k2q9fm4" })), bar() + shown(block(COPY, "等待核准")));
});

test("the page of an account that is approved is the copy file's", () => {
  assert.equal(textOf(accountPage(SETTING, { email: "alice@example.com", name: "Alice", link: "@alice", state: "approved", author: "a-7k2q9fm4" })), bar() + shown(block(COPY, "核准之後")));
});

test("the page that takes a code after the sign-up form says the same, and carries the form for its button", () => {
  const page = codePage(SETTING, "alice@example.com", { name: "Alice", link: "@alice" });
  assert.equal(textOf(page), bar() + shown(block(COPY, "輸入驗證碼")));
  assert.ok(page.includes('<form method="post" action="/signup" class="again">'));
  assert.ok(codePage(SETTING, "alice@example.com").includes('<form method="post" action="/login" class="again">'));
});

test("no page has a script, an inline style or a handler, and each loads the studio's own style sheet and nothing else", () => {
  const account = { email: "alice@example.com", name: "Alice", link: "@alice", state: "pending", author: "a-7k2q9fm4" } as const;
  for (const page of [signupPage(SETTING), loginPage(SETTING), codePage(SETTING, "alice@example.com", { name: "Alice", link: "@alice" }, "code"), accountPage(SETTING, account), tooManyRequestsPage(SETTING)]) {
    assert.ok(!/<script|<style|\sstyle=|\son[a-z]+=|<img|<iframe|<object|<embed/i.test(page));
    assert.deepEqual([...page.matchAll(/<link[^>]*>/g)].map((m) => m[0]), ['<link rel="stylesheet" href="/studio.css">']);
    assert.deepEqual([...page.matchAll(/(?:src|href|action)="([^"]*)"/g)].map((m) => m[1]).filter((u) => !u!.startsWith("/")), page.includes("/privacy#designers") ? ["https://iamreal.tw/privacy#designers"] : []);
  }
});

test("the page of too many requests is the copy file's, which is the site's", () => {
  assert.equal(textOf(tooManyRequestsPage(SETTING)), bar() + shown(block(COPY, "請求太多")));
  assert.deepEqual(block(COPY, "請求太多"), block("too-many-requests.md", "頁面"));
});

test("each page's title is its heading and the studio's name", () => {
  assert.match(signupPage(SETTING), /<title>註冊設計師帳號｜島民證明設計師後台<\/title>/);
  assert.match(loginPage(SETTING), /<title>登入設計師後台｜島民證明設計師後台<\/title>/);
});

test("what a form says is wrong is the copy file's list, each line once", () => {
  assert.deepEqual(Object.values(PROBLEMS), block(COPY, "錯誤訊息"));
  assert.ok(textOf(loginPage(SETTING, "", "not_sent")).includes(PROBLEMS.not_sent));
  assert.ok(textOf(codePage(SETTING, "alice@example.com", null, "code")).includes(PROBLEMS.code));
});

test("the mails are the copy file's, subject and text", () => {
  const blocks = codeBlocks(copySection(COPY, "信"));
  assert.equal(blocks.length, 10);
  const mails = [mailOf(SETTING, { kind: "code", code: "123456" }), mailOf(SETTING, { kind: "not_registered" }), mailOf(SETTING, { kind: "disabled" }), mailOf(SETTING, { kind: "approved" }), mailOf(SETTING, { kind: "new_signups", count: 3 })];
  for (const [i, mail] of mails.entries()) {
    assert.deepEqual([mail.subject], blocks[2 * i]);
    assert.equal(mail.text, `${blocks[2 * i + 1]!.join("\n")}\n`);
  }
});

test("the privacy statement the sign-up page links to is the site's of this studio", () => {
  assert.ok(signupPage(SETTING).includes('<a href="https://iamreal.tw/privacy#designers">'));
  assert.ok(signupPage({ ...SETTING, site: "test.iamreal.tw" }).includes('<a href="https://test.iamreal.tw/privacy#designers">'));
});

/** The review pages' section of the copy file: block 0 is their bar, then each page's. */
const REVIEW = "審核頁";
/** What every review page starts with: the first line of the bar, the studio's domain, then the bar's two links. */
const reviewBar = (): string => {
  const [first, ...links] = block(COPY, REVIEW, 0);
  return first! + SETTING.host + links.join("");
};
/** 2026-12-01 03:04 UTC, which is 11:04 in Taiwan: when the copy file's example signed up. */
const SIGNED_UP = Date.UTC(2026, 11, 1, 3, 4);
const LISTED = { email: "alice@example.com", name: "Alice", link: "@alice", created: SIGNED_UP, author: "a-7k2q9fm4" };

test("the review page of the sign-ups that wait is the copy file's, with one and with none", () => {
  assert.equal(textOf(signupsPage(SETTING.host, { pending: [LISTED], approved: [], disabled: 0 }, SIGNED_UP)), reviewBar() + shown(block(COPY, REVIEW, 1)));
  const none = block(COPY, REVIEW, 1).filter((l) => !/alice|Alice|天後刪除$|^\[ /.test(l)).map((l) => (l === "1 筆註冊等待核准。" ? block(COPY, REVIEW, 2)[0]! : l));
  assert.equal(textOf(signupsPage(SETTING.host, { pending: [], approved: [], disabled: 0 }, SIGNED_UP)), reviewBar() + shown(none));
});

test("the review page of the designers is the copy file's, with one and with none", () => {
  assert.equal(textOf(designersPage(SETTING.host, { pending: [], approved: [LISTED], disabled: 0 })), reviewBar() + shown(block(COPY, REVIEW, 3)));
  const none = block(COPY, REVIEW, 3).filter((l) => !/alice|Alice|^作者編號|^確定停用這個帳號$|^\[ /.test(l)).map((l) => l.replace("已核准的設計師：1 位。", block(COPY, REVIEW, 4)[0]!));
  assert.equal(textOf(designersPage(SETTING.host, { pending: [], approved: [], disabled: 0 })), reviewBar() + shown(none));
});

test("what the review pages say was not changed is the copy file's list, each line once, on the page of its title", () => {
  assert.deepEqual(Object.values(REVIEW_PROBLEMS), block(COPY, REVIEW, 7));
  for (const problem of Object.keys(REVIEW_PROBLEMS) as (keyof typeof REVIEW_PROBLEMS)[]) {
    const [title, back] = block(COPY, REVIEW, problem === "not_mailed" ? 6 : 5).filter((l) => l !== "");
    assert.equal(textOf(reviewProblemPage(SETTING.host, problem, "/admin/")), reviewBar() + title + REVIEW_PROBLEMS[problem] + back);
  }
});

test("no review page has a script, an inline style or a handler, and each loads the studio's own style sheet and nothing of another site", () => {
  const accounts = { pending: [LISTED], approved: [LISTED], disabled: 2 };
  for (const page of [signupsPage(SETTING.host, accounts, SIGNED_UP), designersPage(SETTING.host, accounts), reviewProblemPage(SETTING.host, "not_pending", "/admin/")]) {
    assert.ok(!/<script|<style|\sstyle=|\son[a-z]+=|<img|<iframe|<object|<embed/i.test(page));
    assert.deepEqual([...page.matchAll(/<link[^>]*>/g)].map((m) => m[0]), ['<link rel="stylesheet" href="/studio.css">']);
    assert.deepEqual([...page.matchAll(/(?:src|href|action)="([^"]*)"/g)].map((m) => m[1]).filter((u) => !u!.startsWith("/")), []);
  }
});
