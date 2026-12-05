// README.md's index and the files of docs/ (#1072): every section after
// 單獨執行 is one heading, one line and one link to a file of docs/; every
// file of docs/ is linked from exactly one of them, and starts with the
// heading it is listed under.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const WORKER_DIR = join(import.meta.dirname, "..");

/** The index: each `## ` section of README.md after 單獨執行, as its heading and the file of docs/ its one line links to. */
function index(): { heading: string; file: string }[] {
  const sections = readFileSync(join(WORKER_DIR, "README.md"), "utf8").split(/^(?=## )/m);
  const last = sections.findIndex((s) => s.startsWith("## 單獨執行\n"));
  assert.notEqual(last, -1, "README.md has the section 單獨執行");
  for (const s of sections.slice(0, last + 1)) assert.ok(!/\]\(docs\/[^)#]+\)/.test(s), "nothing before the index is an entry of it");
  return sections.slice(last + 1).map((s) => {
    const [heading, ...rest] = s.split("\n");
    const lines = rest.filter((l) => l !== "");
    assert.equal(lines.length, 1, `${heading}: one line under the heading`);
    const links = [...lines[0]!.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]!);
    assert.equal(links.length, 1, `${heading}: one link`);
    const file = /^docs\/([a-z0-9-]+\.md)$/.exec(links[0]!)?.[1];
    assert.ok(file, `${heading}: the link is a file of docs/, named in lower case with hyphens: ${links[0]}`);
    return { heading: heading!, file };
  });
}

test("each file of docs/ is in README.md's index exactly once, and each file the index links to is there", () => {
  assert.deepEqual(index().map((x) => x.file).sort(), readdirSync(join(WORKER_DIR, "docs")).sort());
});

test("each file of docs/ starts with the heading the index lists it under", () => {
  for (const { heading, file } of index()) assert.equal(readFileSync(join(WORKER_DIR, "docs", file), "utf8").split("\n")[0], heading, file);
});
