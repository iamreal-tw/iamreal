import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { codeBlocks, copyLines, readCopy, squash, visibleText } from "./copy.ts";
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

test("the terms page shows the complete terms and effective date from the copy", async () => {
  const { status, page } = await getPage(worker, "/terms");
  assert.equal(status, 200);
  assert.ok(page.includes('<script src="/count.js" defer data-page="terms"></script>'));
  const lines = copyLines(codeBlocks(readCopy("terms.md"))[0]!);
  assert.match(lines[1]!, /^生效日期：\d{4}-\d{2}-\d{2}$/);
  const main = page.slice(page.indexOf("<main>"), page.indexOf("</main>"));
  assert.equal(squash(visibleText(main)), squash(lines.join("")));
  const displayHeading = lines.find((line) => line.startsWith("四、"));
  assert.ok(displayHeading);
  assert.ok(main.includes(`<h2 id="display">${displayHeading}</h2>`));
  assert.match(main, /<a href="\/privacy">隱私權說明<\/a>/);
  assert.match(page, /<title>使用條款｜島民證明<\/title>/);
});

test("the shared footer links to terms just before privacy", async () => {
  for (const path of ["/", "/privacy", "/terms"]) {
    const { page } = await getPage(worker, path);
    assert.match(page.slice(page.indexOf("<footer")), /<a href="\/terms">使用條款<\/a>\s*<a href="\/privacy">隱私權說明<\/a>/, path);
  }
});
