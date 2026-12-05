// An index and the files it lists: a directory's README.md and its docs/
// (#1072, #1076), and design/copy/card-proof.md and docs/api/card-proof.md,
// each with the directory card-proof/ beside it (#1093). Every section after
// the ones the index keeps is one heading, one line and one link to a file
// of the directory; every file of the directory is linked from exactly one
// of them, and starts with the heading it is listed under.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";

const REPO = join(import.meta.dirname, "..", "..");

/**
 * The indexes, each with the directory of its files, beside it. `lastKept` is the last `## ` section the index
 * keeps whole; without one, every section is an entry of the index. With `subsections`, a `### ` heading is an
 * entry too: a section of the document that was split further.
 */
interface Index {
  index: string;
  files: string;
  lastKept?: string;
  subsections?: boolean;
}
const readme = (dir: string, lastKept?: string): Index => ({ index: `${dir}/README.md`, files: `${dir}/docs`, ...(lastKept === undefined ? {} : { lastKept }) });
const INDEXES: readonly Index[] = [
  readme("worker", "單獨執行"),
  readme("ios"),
  readme("web"),
  readme(".github"),
  readme("android"),
  { index: "design/copy/card-proof.md", files: "design/copy/card-proof", subsections: true },
  { index: "docs/api/card-proof.md", files: "docs/api/card-proof" },
];

/** The index: each section after the ones it keeps, as its heading and the file of the directory its one line links to. */
function entries({ index, files, lastKept, subsections }: Index): { heading: string; file: string }[] {
  const sections = readFileSync(join(REPO, index), "utf8").split(subsections ? /^(?=#{2,3} )/m : /^(?=## )/m);
  const last = lastKept === undefined ? 0 : sections.findIndex((s) => s.startsWith(`## ${lastKept}\n`));
  assert.notEqual(last, -1, `${index} has the section ${lastKept}`);
  assert.equal(dirname(files), dirname(index), `${files}/ is beside ${index}`);
  const dir = basename(files);
  // A link with an anchor is not an entry: the sections an index keeps may point into a file.
  for (const s of sections.slice(0, last + 1)) assert.ok(!new RegExp(`\\]\\(${dir}/[^)#]+\\)`).test(s), `${index}: nothing before the index is an entry of it`);
  assert.ok(sections.length > last + 1, `${index} has an index`);
  return sections.slice(last + 1).map((s) => {
    const [heading, ...rest] = s.split("\n");
    const lines = rest.filter((l) => l !== "");
    assert.equal(lines.length, 1, `${index}, ${heading}: one line under the heading`);
    const links = [...lines[0]!.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]!);
    assert.equal(links.length, 1, `${index}, ${heading}: one link`);
    const file = links[0]!.startsWith(`${dir}/`) ? /^[a-z0-9-]+\.md$/.exec(links[0]!.slice(dir.length + 1))?.[0] : undefined;
    assert.ok(file, `${index}, ${heading}: the link is a file of ${dir}/, named in lower case with hyphens: ${links[0]}`);
    return { heading: heading!, file };
  });
}

for (const index of INDEXES) {
  test(`${index.index}: each file of ${index.files}/ is in the index exactly once, and each file the index links to is there`, () => {
    assert.deepEqual(entries(index).map((x) => x.file).sort(), readdirSync(join(REPO, index.files)).sort());
  });

  test(`${index.index}: each file of ${index.files}/ starts with the heading the index lists it under`, () => {
    for (const { heading, file } of entries(index)) assert.equal(readFileSync(join(REPO, index.files, file), "utf8").split("\n")[0], heading, file);
  });
}
