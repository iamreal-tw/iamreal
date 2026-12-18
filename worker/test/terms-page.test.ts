import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { block, codeBlocks, copyLines, copySection, readCopy, squash, visibleText } from "./copy.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { getPage, pagesWorld } from "./pages.ts";

let worker: TestWorker;
before(async () => {
  worker = await startWorker();
  await pagesWorld(worker, "2026-12-06", []);
});
after(async () => {
  await worker.close();
});

/** The three folded parts of the terms (terms.md): each its summary in the page's block, its id, and its words in the section of its name. */
const FOLDS = [
  { summary: "條款何時更新、哪一版適用", id: "changes" },
  { summary: "帳號顯示設定", id: "display" },
  { summary: "卡面使用", id: "faces" },
] as const;

test("the terms page shows the complete terms and effective date from the copy: the main text, each folded part's words after its summary", async () => {
  const { status, page } = await getPage(worker, "/terms");
  assert.equal(status, 200);
  assert.ok(page.includes('<script src="/count.js" defer data-page="terms"></script>'));
  const copy = readCopy("terms.md");
  const lines = copyLines(codeBlocks(copySection("terms.md", "頁面"))[0]!);
  assert.match(lines[1]!, /^生效日期：\d{4}-\d{2}-\d{2}$/);
  const want = lines.flatMap((line) => {
    const fold = FOLDS.find((f) => f.summary === line);
    return fold === undefined ? [line] : [line, ...copyLines(block("terms.md", fold.summary))];
  });
  const main = page.slice(page.indexOf("<main>"), page.indexOf("</main>"));
  assert.equal(squash(visibleText(main)), squash(want.join("")));
  for (const { summary, id } of FOLDS) {
    assert.ok(main.includes(`<details class="detail" id="${id}"><summary>${summary}</summary>`), `${summary}: folded, with its id`);
    assert.ok(copy.includes(`「${summary}」`) && copy.includes(`\`${id}\``), `terms.md names ${summary}'s id`);
  }
  assert.ok(!main.includes("<details open"), "every part folded");
  // The main text: five sections, each a heading and its paragraph.
  assert.equal(main.match(/<h2>/g)?.length, 5);
  for (const [words, href] of [["如何檢查島民證明", "/check"], ["修改紀錄", "https://github.com/iamreal-tw/iamreal/commits/main/design/copy/terms.md"], ["隱私權說明", "/privacy"], ["卡面投稿及授權條款", "https://github.com/iamreal-tw/iamreal/blob/main/design/face-terms.md#外部服務"]] as const) {
    assert.ok(copy.includes(`「${words}」連到`) && copy.includes(href), `terms.md says ${words} goes to ${href}`);
    assert.ok(main.includes(`<a href="${href}">${words}</a>`), `${words} links to ${href}`);
  }
  assert.equal(main.match(/<a\b/g)?.length, 4, "no other link");
  assert.ok(page.includes('<script src="/copy.js" defer></script>'), "the copy buttons' script opens the part the address names");
  assert.match(page, /<title>使用條款｜島民證明<\/title>/);
});

test("the shared footer links to terms just before privacy", async () => {
  for (const path of ["/", "/privacy", "/terms"]) {
    const { page } = await getPage(worker, path);
    assert.match(page.slice(page.indexOf("<footer")), /<a href="\/terms">使用條款<\/a>\s*<a href="\/privacy">隱私權說明<\/a>/, path);
  }
});
