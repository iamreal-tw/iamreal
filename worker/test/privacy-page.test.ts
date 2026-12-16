// The privacy statement (/privacy, #97, #1797), through the Worker's HTTP
// (test/harness.ts), against the words of design/copy/privacy/, one file for
// each section in the order of its README.md, read the way
// test/site-pages.test.ts reads the other pages': every line of the sixteen
// sections in order, then the foot; the main text's six questions as the
// page's headings, then 詳細說明 and sections 3 to 16 each a <details> with
// its heading the <summary>, and the ids of the two the feedback page and the
// designers' studio link to; the mailbox, a setting; the bold and the links
// the files ask for under their blocks; and the foot's link to it, on this
// page and on the others.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { CONTACT } from "../src/pages/privacy/contact.ts";
import { WORKER_DIR } from "./build.ts";
import { block, codeBlocks, copyLines, copySection, readCopy, squash, visibleText, wantLines } from "./copy.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { getPage, pagesWorld } from "./pages.ts";

let worker: TestWorker;
before(async () => {
  worker = await startWorker();
  await worker.setVerifier("stand-in");
});
after(async () => {
  await worker.close();
});

const INDEX = "privacy/README.md";

/** The sections the index lists, in its order: each one's number, heading and file. */
function sections(): { n: number; heading: string; file: string }[] {
  return [...copySection(INDEX, "順序").matchAll(/^(\d+)\. \[(.+)\]\((.+)\)$/gm)].map((m) => ({ n: Number(m[1]), heading: m[2]!, file: m[3]! }));
}

/** The whole file of section `n`: its heading, its code block and what is said under it. */
function section(n: number): string {
  const s = sections().find((x) => x.n === n);
  assert.ok(s !== undefined, `the index lists section ${n}`);
  return readCopy(`privacy/${s.file}`);
}

/** The mark the copy writes where the page gives the mailbox, a setting (README.md, 聯絡信箱). */
const MAILBOX = "〈聯絡信箱〉";

/** The lines of section `n`'s code block; 〈最後修改〉 is the line the index holds, and 〈聯絡信箱〉 the mailbox. */
const lines = (n: number): string[] =>
  codeBlocks(section(n))[0]!.flatMap((l) => (l === "〈最後修改〉" ? block(INDEX, "最後修改") : [l.replaceAll(MAILBOX, CONTACT)]));

/** The heading over sections 3 to 16 (README.md, 兩層). */
const details = (): string => {
  const b = block(INDEX, "兩層");
  assert.equal(b.length, 1);
  return b[0]!;
};

/** The main text's paragraphs (section 2): each its question, a heading of the page, and its answer. */
function questions(): { question: string; answer: string }[] {
  const paragraphs = lines(2).join("\n").split("\n\n");
  assert.deepEqual(paragraphs.at(-1), readFirst(), "the main text ends with its line to sections 16 and 12");
  return paragraphs.slice(0, -1).map((p) => {
    const [question, ...answer] = p.split("\n");
    assert.equal(answer.length, 1, `${question}: one line of answer`);
    return { question: question!, answer: answer[0]! };
  });
}

/** The main text's last line, without a heading: the line to sections 16 and 12. */
const readFirst = (): string => lines(2).at(-1)!;

/** The page's text of the statement, from the title to the end, as the copy writes it: sections 1 and 2, then 詳細說明 and each of sections 3 to 16 under its heading. */
const statementLines = (linesOf: (n: number) => string[]): string[] =>
  sections().flatMap((x) => [...(x.n === 3 ? [details()] : []), ...(x.n <= 2 ? [] : [x.heading]), ...copyLines(linesOf(x.n))]);

/** The last sentence of section 1's first paragraph, as 01-opening.md writes it for the production site. */
const ALSO_APPLIES_SENTENCE = /本說明也適用於[^。]*。/;

/**
 * The lines of section `n` on a test log's site (design/copy/test-site.md, 隱私權說明): section 1's last sentence
 * of its first paragraph is test-site.md's first block, and section 14 ends with its second block, one more point;
 * everything else as the copy writes it.
 */
function testSiteLines(n: number): string[] {
  if (n === 1) {
    const test = block("test-site.md", "隱私權說明", 0);
    assert.equal(test.length, 1);
    assert.match(test[0]!, ALSO_APPLIES_SENTENCE);
    assert.equal(lines(1).filter((l) => ALSO_APPLIES_SENTENCE.test(l)).length, 1, "01-opening.md has the sentence once");
    return lines(1).map((l) => l.replace(ALSO_APPLIES_SENTENCE, test[0]!));
  }
  if (n === 14) {
    const more = block("test-site.md", "隱私權說明", 1);
    assert.ok(more.length > 0 && more.every((l) => l.startsWith("· ")), "test-site.md's second block is points");
    return [...lines(14), "", ...more];
  }
  return lines(n);
}

/** The first sentence of a point, which the copy asks for in bold. */
const firstSentence = (point: string): string => point.slice(0, point.indexOf("。") + 1);

describe("the privacy statement", () => {
  test("one file for each section, all of them in the index, each with its number in its name and its heading", () => {
    const s = sections();
    assert.deepEqual(s.map((x) => x.n), Array.from({ length: 16 }, (_, i) => i + 1), "the index lists sections 1 to 16");
    assert.ok(!readdirSync(join(WORKER_DIR, "..", "design", "copy", "privacy")).includes("contact.md"));
    assert.deepEqual(readdirSync(join(WORKER_DIR, "..", "design", "copy", "privacy")).sort(), ["README.md", ...s.map((x) => x.file)].sort(), "the index lists every file, and only files there are");
    for (const { n, heading, file } of s) {
      assert.match(file, new RegExp(`^${String(n).padStart(2, "0")}-[a-z-]+\\.md$`));
      assert.deepEqual(section(n).match(/^#+ .+$/gm), [`# ${n}. ${heading}`], `${file} has its section's heading, and no other`);
      assert.equal(codeBlocks(section(n)).length, 1, `${file} has one code block`);
    }
  });

  test("the day of the last change is written once, in the index", () => {
    const updated = block(INDEX, "最後修改");
    assert.equal(updated.length, 1);
    assert.match(updated[0]!, /^最後修改：\d{4}-\d{2}-\d{2}$/);
    for (const { n, file } of sections()) {
      const marks = codeBlocks(section(n))[0]!.filter((l) => l.includes("最後修改"));
      assert.deepEqual(marks, n === 1 ? ["〈最後修改〉"] : [], `${file}: the day is the index's`);
    }
  });

  test("the mailbox is a setting: the copy marks it in sections 1, 2 and 15 and writes no address, the page gives the setting's", async () => {
    const marked = sections().filter((x) => codeBlocks(section(x.n))[0]!.some((l) => l.includes(MAILBOX))).map((x) => x.n);
    assert.deepEqual(marked, [1, 2, 15]);
    for (const { n } of sections()) assert.doesNotMatch(codeBlocks(section(n))[0]!.join("\n"), /@[a-z0-9-]+\.[a-z]/i, `section ${n} writes no mailbox`);
    await pagesWorld(worker, "2026-11-18", []);
    assert.match(copySection(INDEX, "聯絡信箱"), new RegExp(`現在是 \`${CONTACT.replace(/\./g, "\\.")}\``), "the index says which mailbox the page gives now");
    const { page } = await getPage(worker, "/privacy");
    const main = page.slice(page.indexOf("<main>"), page.indexOf("</main>"));
    assert.equal(main.split(CONTACT).length - 1, 3, "the mailbox in sections 1, 2 and 15");
  });

  test("every line of the copy's sixteen sections, in order, then the foot; nothing between", async () => {
    await pagesWorld(worker, "2026-11-18", []);
    const { status, page } = await getPage(worker, "/privacy");
    assert.equal(status, 200);
    // Section 1's block begins with the title, section 2 has its questions in its block; then 詳細說明, and each other section's heading before its block.
    const want = statementLines(testSiteLines);
    const foot = copyLines(block("home.md", "頁尾"));
    wantLines(page, [...want, ...foot]);
    assert.ok(squash(visibleText(page)).endsWith(squash(want[want.length - 1]!) + foot.map(squash).join("")), "nothing between the last line and the foot");
    // The statement is a commitment: its text is the copy's and nothing else, not only in order.
    const main = page.slice(page.indexOf("<main>"), page.indexOf("</main>"));
    assert.equal(squash(visibleText(main)), squash(want.join("")), "the statement's text is exactly the copy's");
  });

  test("test-site.md's two differences on a test log's site; the copy's sixteen sections as they are on the production site, which names no test site", async () => {
    const statement = async (): Promise<string> => {
      // Not getPage: its headers are a test log's site's.
      const res = await worker.fetch("/privacy");
      assert.equal(res.status, 200);
      const page = await res.text();
      return squash(visibleText(page.slice(page.indexOf("<main>"), page.indexOf("</main>"))));
    };
    const want = (linesOf: (n: number) => string[]): string => squash(statementLines(linesOf).join(""));
    await pagesWorld(worker, "2026-11-18", []);
    assert.equal(await statement(), want(testSiteLines));
    await pagesWorld(worker, "2026-11-18", [], { kind: "production" });
    try {
      const production = await statement();
      assert.equal(production, want(lines));
      assert.doesNotMatch(production, /test[.-]|測試/, "the production site's statement names no test site");
      assert.doesNotMatch(production, /studio\.iamreal\.tw/, "nor the designers' studio's address, which is not open with the production site");
    } finally {
      // The other tests' world: a test log's site (getPage).
      await pagesWorld(worker, "2026-11-18", []);
    }
  });

  test("section 7 prints the verifier usage notice verbatim as its own paragraph", async () => {
    const notices = lines(7).filter((line) => line.includes("評估驗證服務的用量"));
    assert.equal(notices.length, 1, "the copy has one verifier usage notice");
    const { page } = await getPage(worker, "/privacy");
    assert.ok(page.includes(`<p>${notices[0]!}</p>`), "the notice matches the copy character for character");
  });

  test("the main text's six questions, each a heading and its paragraph; then 詳細說明 and each of sections 3 to 16 a <details>, its heading the <summary>, its paragraphs and points as the copy writes them", async () => {
    const { page } = await getPage(worker, "/privacy");
    const main = page.slice(page.indexOf("<main>"), page.indexOf("</main>"));
    const q = questions();
    assert.equal(q.length, 6, "six questions");
    for (const { question, answer } of q) {
      assert.match(question, /？$/, "each a question");
      assert.ok(main.includes(`<section class="part"><h2>${question}</h2><p>${answer}</p></section>`), `${question}, its heading and its paragraph`);
    }
    assert.ok(main.includes(`<section class="part folds"><h2>${details()}</h2><details`), "詳細說明 over the folded sections");
    assert.match(section(2), /「設計師的帳號」連到 `#designers`（第 16 段），「送回饋時，誰會看到我提供的資料？」連到 `#feedback`（第 12 段）/);
    const linkedLine = readFirst()
      .replace("「設計師的帳號」", '「<a href="#designers">設計師的帳號</a>」')
      .replace("「送回饋時，誰會看到我提供的資料？」", '「<a href="#feedback">送回饋時，誰會看到我提供的資料？</a>」');
    assert.ok(main.includes(`<section class="part read-first"><p>${linkedLine}</p></section>`), "the main text's last line, its two names links");
    const folds = main.split(/<details class="detail"(?: id="[a-z-]+")?>/).slice(1);
    assert.equal(folds.length, 14, "sections 3 to 16, each a <details>");
    assert.ok(!main.includes("<details open"), "every one folded");
    for (const [i, fold] of folds.entries()) {
      const n = i + 3;
      assert.ok(fold.startsWith(`<summary>${sections()[n - 1]!.heading}</summary>`), `section ${n}: its heading the summary`);
      const body = fold.slice(0, fold.indexOf("</details>"));
      const paragraphs = testSiteLines(n).join("\n").split("\n\n").map((p) => p.split("\n"));
      const points = paragraphs.filter((p) => p.every((l) => l.startsWith("· "))).flat().length;
      const others = paragraphs.filter((p) => !p.every((l) => l.startsWith("· "))).length;
      assert.equal(body.match(/<li>/g)?.length ?? 0, points, `section ${n}: a point for each · line`);
      assert.equal(body.match(/<p\b/g)?.length ?? 0, others, `section ${n}: a paragraph for each other paragraph`);
    }
  });

  test("loads the copy buttons' script, which opens the <details> the address names", async () => {
    const { page } = await getPage(worker, "/privacy");
    assert.ok(page.includes('<script src="/copy.js" defer></script>'));
  });

  test("the title, the main text's questions and 詳細說明 as the page's headings; the tab's title", async () => {
    const { page } = await getPage(worker, "/privacy");
    const title = lines(1)[0]!;
    assert.ok(page.includes(`<h1 class="title">${title}</h1>`), "section 1's first line is the title");
    assert.deepEqual(
      [...page.matchAll(/<h2(?: id="[a-z-]+")?>([^<]*)<\/h2>/g)].map((m) => m[1]),
      [...questions().map((x) => x.question), details()],
      "the six questions, then 詳細說明",
    );
    const main = page.slice(page.indexOf("<main>"), page.indexOf("</main>"));
    assert.deepEqual([...main.matchAll(/<summary>([^<]*)<\/summary>/g)].map((m) => m[1]), sections().slice(2).map((x) => x.heading), "sections 3 to 16's headings, in order");
    assert.ok(page.includes(`<title>${title}｜島民證明</title>`));
  });

  test("in bold: section 4's 要知道的事 and the first sentence of each point after it", async () => {
    const { page } = await getPage(worker, "/privacy");
    assert.match(section(4), /「要知道的事：」是粗體，每一條的開頭一句也是/);
    const four = lines(4);
    const after = four.slice(four.indexOf("要知道的事：")).filter((l) => l.startsWith("· ")).map((l) => l.slice(2));
    assert.equal(after.length, 5, "section 4 has five points after 要知道的事");
    const bold = ["要知道的事：", ...after.map(firstSentence)];
    assert.deepEqual([...page.matchAll(/<strong>([^<]*)<\/strong>/g)].map((m) => m[1]), bold, "these, and nothing else, in bold");
  });

  test("the links the copy asks for under its sections", async () => {
    const { page } = await getPage(worker, "/privacy");
    for (const [n, words, href] of [
      [3, "簽署的 API 文件（英文）", "https://github.com/iamreal-tw/iamreal/blob/main/docs/api/card-proof.md"],
      [5, "連線紀錄的設計文件（ADR-0022）", "https://github.com/iamreal-tw/iamreal/blob/main/docs/adr/0022-connection-log-keeps-ip-for-31-days.md"],
      [6, "它的隱私權政策", "https://www.cloudflare.com/privacypolicy/"],
      [7, "使用統計的規格（英文）", "https://github.com/iamreal-tw/iamreal/blob/main/spec/counts.md"],
      [8, "了解更多", "/faq#threads-knows"],
      [9, "意見回饋表單", "/feedback"],
      [12, "回饋的 API 文件（英文）", "https://github.com/iamreal-tw/iamreal/blob/main/docs/api/feedback.md"],
      [13, "Apple 的隱私權政策", "https://www.apple.com/legal/privacy/"],
      [13, "Google 的隱私權政策", "https://policies.google.com/privacy"],
      [15, "修改紀錄", "https://github.com/iamreal-tw/iamreal/commits/main/design/copy/privacy"],
    ] as const) {
      assert.ok(section(n).includes(`「${words}」連到`) && section(n).includes(href), `section ${n} says ${words} goes to ${href}`);
      assert.ok(page.includes(`<a href="${href}">${words}</a>`), `the page links ${words} to ${href}`);
    }
    const main = page.slice(page.indexOf("<main>"), page.indexOf("</main>"));
    assert.equal(main.match(/<a\b/g)?.length, 12, "no other link in the statement but the main text's two");
  });

  test("section 12, about feedback, has the id feedback.md links to, section 16, 設計師的帳號, the one studio.md links to, and no other has one", async () => {
    const { page } = await getPage(worker, "/privacy");
    assert.equal(sections()[11]!.heading, "送回饋時，誰會看到我提供的資料？");
    assert.match(section(12), /這一段的頁面上有 `id`：`feedback`/);
    assert.match(copySection("feedback.md", "頁面"), /「隱私權說明」是連結，連到 `\/privacy#feedback`/);
    assert.deepEqual([...page.matchAll(/ id="([^"]*)"><summary>([^<]*)<\/summary>/g)].map((m) => [m[1], m[2]]), [
      ["feedback", "送回饋時，誰會看到我提供的資料？"],
      ["designers", "設計師的帳號"],
    ]);
    const main = page.slice(page.indexOf("<main>"), page.indexOf("</main>"));
    assert.deepEqual([...main.matchAll(/ id="([^"]*)"/g)].map((m) => m[1]), ["feedback", "designers"], "no other id in the statement");
    assert.equal(sections()[15]!.heading, "設計師的帳號");
    assert.match(section(16), /這一段的頁面上有 `id`：`designers`/);
    assert.match(copySection("studio.md", "註冊"), /「隱私權說明」連到網站的 `\/privacy#designers`/);
  });

  test("the foot links to it, on every page: home.md says where", async () => {
    assert.ok(block("home.md", "頁尾")[0]!.includes("隱私權說明"), "home.md's foot has 隱私權說明");
    assert.match(copySection("home.md", "頁尾"), /「隱私權說明」連到「隱私權說明」那一頁（`\/privacy`/);
    for (const path of ["/", "/faq", "/prepare", "/privacy"]) {
      const { page } = await getPage(worker, path);
      const foot = page.slice(page.indexOf('<footer class="foot">'));
      assert.ok(foot.includes('<a href="/privacy">隱私權說明</a>'), `the foot of ${path} links to /privacy`);
    }
  });
});
