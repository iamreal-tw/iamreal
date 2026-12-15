// The privacy statement (/privacy, #97), through the Worker's HTTP
// (test/harness.ts), against the words of design/copy/privacy/, one file for
// each section in the order of its README.md, read the way
// test/site-pages.test.ts reads the other pages': every line of the sixteen
// sections in order, then the foot; each section's heading and the ids of the
// two the feedback page and the designers' studio link to; the bold and the
// links the files ask for under their blocks; and the foot's link to it, on
// this page and on the others.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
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

/** The lines of section `n`'s code block; 〈最後修改〉 is the line the index holds. */
const lines = (n: number): string[] => codeBlocks(section(n))[0]!.flatMap((l) => (l === "〈最後修改〉" ? block(INDEX, "最後修改") : [l]));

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

/** A section's paragraphs that are points (· ), each without its · . */
const points = (n: number): string[] => lines(n).filter((l) => l.startsWith("· ")).map((l) => l.slice(2));

/** The first sentence of a point, which the copy asks for in bold. */
const firstSentence = (point: string): string => point.slice(0, point.indexOf("。") + 1);

describe("the privacy statement", () => {
  test("one file for each section, all of them in the index, each with its number in its name and its heading", () => {
    const s = sections();
    assert.deepEqual(s.map((x) => x.n), Array.from({ length: 16 }, (_, i) => i + 1), "the index lists sections 1 to 16");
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

  test("every line of the copy's sixteen sections, in order, then the foot; nothing between", async () => {
    await pagesWorld(worker, "2026-11-18", []);
    const { status, page } = await getPage(worker, "/privacy");
    assert.equal(status, 200);
    const s = sections();
    // Section 1's block begins with the title; each other section's heading comes before its block.
    const want = s.flatMap((x) => [...(x.n === 1 ? [] : [x.heading]), ...copyLines(testSiteLines(x.n))]);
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
    const want = (linesOf: (n: number) => string[]): string =>
      squash(sections().flatMap((x) => [...(x.n === 1 ? [] : [x.heading]), ...copyLines(linesOf(x.n))]).join(""));
    await pagesWorld(worker, "2026-11-18", []);
    assert.equal(await statement(), want(testSiteLines));
    await pagesWorld(worker, "2026-11-18", [], { kind: "production" });
    try {
      const production = await statement();
      assert.equal(production, want(lines));
      assert.doesNotMatch(production, /test[.-]|測試/, "the production site's statement names no test site");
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

  test("each section's paragraphs and points as the copy writes them: a paragraph of · lines is points of a list, any other a paragraph", async () => {
    const { page } = await getPage(worker, "/privacy");
    const main = page.slice(page.indexOf("<main>"), page.indexOf("</main>"));
    const parts = main.split('<section class="part">');
    assert.equal(parts.length, 16, "the opening, then fifteen sections");
    for (const [i, part] of parts.entries()) {
      const n = i + 1;
      const paragraphs = testSiteLines(n).join("\n").split("\n\n").map((p) => p.split("\n"));
      const points = paragraphs.filter((p) => p.every((l) => l.startsWith("· "))).flat().length;
      // Section 1's first paragraph is the title, an <h1>.
      const others = paragraphs.filter((p) => !p.every((l) => l.startsWith("· "))).length - (n === 1 ? 1 : 0);
      assert.equal(part.match(/<li>/g)?.length ?? 0, points, `section ${n}: a point for each · line`);
      assert.equal(part.match(/<p\b/g)?.length ?? 0, others, `section ${n}: a paragraph for each other paragraph`);
    }
  });

  test("the title, and each section's heading as a heading of the page; the tab's title", async () => {
    const { page } = await getPage(worker, "/privacy");
    const title = lines(1)[0]!;
    assert.ok(page.includes(`<h1 class="title">${title}</h1>`), "section 1's first line is the title");
    assert.deepEqual(
      [...page.matchAll(/<h2(?: id="[a-z-]+")?>([^<]*)<\/h2>/g)].map((m) => m[1]),
      sections().slice(1).map((x) => x.heading),
      "sections 2 to 16's headings, in order",
    );
    assert.ok(page.includes(`<title>${title}｜島民證明</title>`));
  });

  test("in bold: the first sentence of each point of section 2, and section 4's 要知道的事 and the first sentence of each point after it", async () => {
    const { page } = await getPage(worker, "/privacy");
    assert.match(section(2), /每一條的開頭一句是粗體/);
    assert.match(section(4), /「要知道的事：」是粗體，每一條的開頭一句也是/);
    const four = lines(4);
    const after = four.slice(four.indexOf("要知道的事：")).filter((l) => l.startsWith("· ")).map((l) => l.slice(2));
    assert.equal(after.length, 5, "section 4 has five points after 要知道的事");
    const bold = [...points(2).map(firstSentence), "要知道的事：", ...after.map(firstSentence)];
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
    assert.equal(main.match(/<a\b/g)?.length, 10, "no other link in the statement");
  });

  test("section 12, 回饋, has the id feedback.md links to, section 16, 設計師的帳號, the one studio.md links to, and no other heading has one", async () => {
    const { page } = await getPage(worker, "/privacy");
    assert.equal(sections()[11]!.heading, "回饋");
    assert.match(section(12), /這一段的頁面上有 `id`：`feedback`/);
    assert.match(copySection("feedback.md", "頁面"), /「隱私權說明」是連結，連到 `\/privacy#feedback`/);
    assert.deepEqual([...page.matchAll(/<h2 id="([^"]*)">([^<]*)<\/h2>/g)].map((m) => [m[1], m[2]]), [
      ["feedback", "回饋"],
      ["designers", "設計師的帳號"],
    ]);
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
