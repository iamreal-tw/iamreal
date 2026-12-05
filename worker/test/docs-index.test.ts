// A README.md's index and the files of its docs/ (#1072, #1076): every
// section after the ones the README keeps is one heading, one line and one
// link to a file of docs/; every file of docs/ is linked from exactly one of
// them, and starts with the heading it is listed under.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const REPO = join(import.meta.dirname, "..", "..");

/** The directories whose README.md is an index of its docs/, each with the last `## ` section the README keeps whole; without one, every `## ` section is an entry of the index. */
const DIRECTORIES: readonly { dir: string; lastKept?: string }[] = [{ dir: "worker", lastKept: "單獨執行" }, { dir: "ios" }, { dir: "web" }, { dir: ".github" }, { dir: "android" }];

/** The index: each `## ` section of the directory's README.md after the ones it keeps, as its heading and the file of docs/ its one line links to. */
function index({ dir, lastKept }: { dir: string; lastKept?: string }): { heading: string; file: string }[] {
  const sections = readFileSync(join(REPO, dir, "README.md"), "utf8").split(/^(?=## )/m);
  const last = lastKept === undefined ? 0 : sections.findIndex((s) => s.startsWith(`## ${lastKept}\n`));
  assert.notEqual(last, -1, `${dir}/README.md has the section ${lastKept}`);
  for (const s of sections.slice(0, last + 1)) assert.ok(!/\]\(docs\/[^)#]+\)/.test(s), `${dir}/README.md: nothing before the index is an entry of it`);
  assert.ok(sections.length > last + 1, `${dir}/README.md has an index`);
  return sections.slice(last + 1).map((s) => {
    const [heading, ...rest] = s.split("\n");
    const lines = rest.filter((l) => l !== "");
    assert.equal(lines.length, 1, `${dir}/README.md, ${heading}: one line under the heading`);
    const links = [...lines[0]!.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]!);
    assert.equal(links.length, 1, `${dir}/README.md, ${heading}: one link`);
    const file = /^docs\/([a-z0-9-]+\.md)$/.exec(links[0]!)?.[1];
    assert.ok(file, `${dir}/README.md, ${heading}: the link is a file of docs/, named in lower case with hyphens: ${links[0]}`);
    return { heading: heading!, file };
  });
}

for (const directory of DIRECTORIES) {
  const { dir } = directory;

  test(`${dir}/: each file of docs/ is in README.md's index exactly once, and each file the index links to is there`, () => {
    assert.deepEqual(index(directory).map((x) => x.file).sort(), readdirSync(join(REPO, dir, "docs")).sort());
  });

  test(`${dir}/: each file of docs/ starts with the heading the index lists it under`, () => {
    for (const { heading, file } of index(directory)) assert.equal(readFileSync(join(REPO, dir, "docs", file), "utf8").split("\n")[0], heading, file);
  });
}
