// A README.md's index and the files of its docs/ (#1072, #1076): every
// section after the ones the README keeps is one heading, one line and one
// link to a file of docs/; every file of docs/ is linked from exactly one of
// them, and starts with the heading it is listed under.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const REPO = join(import.meta.dirname, "..", "..");

/**
 * The directories whose README.md is an index of its docs/, each with the
 * last `## ` section the README keeps whole; without one, every `## ` section
 * is an entry of the index. `inDocs`: the README is docs/README.md, not the
 * directory's own: GitHub shows a README.md of .github/ as the repository's
 * front page, ahead of the one in the root (#1091), so that index is in docs/
 * with the files it lists and links to them by name alone.
 */
const DIRECTORIES: readonly Directory[] = [{ dir: "worker", lastKept: "單獨執行" }, { dir: "ios" }, { dir: "web" }, { dir: ".github", inDocs: true }, { dir: "android" }];
type Directory = { dir: string; lastKept?: string; inDocs?: true };

/** The README that holds the directory's index, from the root of the repository. */
const readmePath = ({ dir, inDocs }: Directory): string => (inDocs ? `${dir}/docs/README.md` : `${dir}/README.md`);

/** The index: each `## ` section of the README after the ones it keeps, as its heading and the file of docs/ its one line links to. */
function index(directory: Directory): { heading: string; file: string }[] {
  const { lastKept, inDocs } = directory;
  const name = readmePath(directory);
  const entryLink = inDocs ? /^([a-z0-9-]+\.md)$/ : /^docs\/([a-z0-9-]+\.md)$/;
  const sections = readFileSync(join(REPO, name), "utf8").split(/^(?=## )/m);
  const last = lastKept === undefined ? 0 : sections.findIndex((s) => s.startsWith(`## ${lastKept}\n`));
  assert.notEqual(last, -1, `${name} has the section ${lastKept}`);
  for (const s of sections.slice(0, last + 1)) for (const m of s.matchAll(/\]\(([^)#]+)\)/g)) assert.ok(!entryLink.test(m[1]!), `${name}: nothing before the index is an entry of it: ${m[1]}`);
  assert.ok(sections.length > last + 1, `${name} has an index`);
  return sections.slice(last + 1).map((s) => {
    const [heading, ...rest] = s.split("\n");
    const lines = rest.filter((l) => l !== "");
    assert.equal(lines.length, 1, `${name}, ${heading}: one line under the heading`);
    const links = [...lines[0]!.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]!);
    assert.equal(links.length, 1, `${name}, ${heading}: one link`);
    const file = entryLink.exec(links[0]!)?.[1];
    assert.ok(file, `${name}, ${heading}: the link is a file of docs/, named in lower case with hyphens: ${links[0]}`);
    return { heading: heading!, file };
  });
}

for (const directory of DIRECTORIES) {
  const { dir, inDocs } = directory;

  test(`${dir}/: each file of docs/ is in the index of ${readmePath(directory)} exactly once, and each file the index links to is there`, () => {
    const files = readdirSync(join(REPO, dir, "docs")).filter((f) => !(inDocs && f === "README.md"));
    assert.deepEqual(index(directory).map((x) => x.file).sort(), files.sort());
  });

  if (inDocs) {
    test(`${dir}/: no README.md of its own, which GitHub would show as the repository's front page`, () => {
      assert.ok(!readdirSync(join(REPO, dir)).some((f) => /^readme(\.|$)/i.test(f)));
    });
  }

  test(`${dir}/: each file of docs/ starts with the heading the index lists it under`, () => {
    for (const { heading, file } of index(directory)) assert.equal(readFileSync(join(REPO, dir, "docs", file), "utf8").split("\n")[0], heading, file);
  });
}
