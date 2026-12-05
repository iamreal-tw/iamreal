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
 * An index: the file, and the directory of the files it lists. The directory is beside the index, which links to
 * `<directory>/<name>.md`; or the index is in it, and links to the files by name alone. `lastKept` is the last `## `
 * section the index keeps whole; without one, every section is an entry of the index. With `subsections`, a `### `
 * heading is an entry too: a section of the document that was split further.
 */
interface Index {
  file: string;
  dir: string;
  lastKept?: string;
  subsections?: boolean;
}
const readme = (dir: string, lastKept?: string): Index => ({ file: `${dir}/README.md`, dir: `${dir}/docs`, ...(lastKept === undefined ? {} : { lastKept }) });
const INDEXES: readonly Index[] = [
  readme("worker", "單獨執行"),
  readme("ios"),
  readme("web"),
  // In docs/, not the directory's own: GitHub shows a README.md of .github/ as the repository's front page, ahead of the one in the root (#1091).
  { file: ".github/docs/README.md", dir: ".github/docs" },
  readme("android"),
  { file: "design/copy/card-proof.md", dir: "design/copy/card-proof", subsections: true },
  { file: "docs/api/card-proof.md", dir: "docs/api/card-proof" },
];

/** Whether the index is one of the files of its directory. */
const inside = ({ file, dir }: Index): boolean => dirname(file) === dir;

/** The index: each section after the ones it keeps, as its heading and the file of the directory its one line links to. */
function entries(index: Index): { heading: string; file: string }[] {
  const { file: name, dir, lastKept, subsections } = index;
  if (!inside(index)) assert.equal(dirname(dir), dirname(name), `${dir}/ is beside ${name}`);
  const prefix = inside(index) ? "" : `${basename(dir)}/`;
  const entryOf = (link: string): string | undefined => (link.startsWith(prefix) ? /^[a-z0-9-]+\.md$/.exec(link.slice(prefix.length))?.[0] : undefined);
  const sections = readFileSync(join(REPO, name), "utf8").split(subsections ? /^(?=#{2,3} )/m : /^(?=## )/m);
  const last = lastKept === undefined ? 0 : sections.findIndex((s) => s.startsWith(`## ${lastKept}\n`));
  assert.notEqual(last, -1, `${name} has the section ${lastKept}`);
  // A link with an anchor is not an entry: the sections an index keeps may point into a file.
  for (const s of sections.slice(0, last + 1)) for (const m of s.matchAll(/\]\(([^)#]+)\)/g)) assert.ok(!entryOf(m[1]!), `${name}: nothing before the index is an entry of it: ${m[1]}`);
  assert.ok(sections.length > last + 1, `${name} has an index`);
  return sections.slice(last + 1).map((s) => {
    const [heading, ...rest] = s.split("\n");
    const lines = rest.filter((l) => l !== "");
    assert.equal(lines.length, 1, `${name}, ${heading}: one line under the heading`);
    const links = [...lines[0]!.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]!);
    assert.equal(links.length, 1, `${name}, ${heading}: one link`);
    const file = entryOf(links[0]!);
    assert.ok(file, `${name}, ${heading}: the link is a file of ${dir}/, named in lower case with hyphens: ${links[0]}`);
    return { heading: heading!, file };
  });
}

for (const index of INDEXES) {
  test(`${index.file}: each file of ${index.dir}/ is in the index exactly once, and each file the index links to is there`, () => {
    const files = readdirSync(join(REPO, index.dir)).filter((f) => !(inside(index) && f === basename(index.file)));
    assert.deepEqual(entries(index).map((x) => x.file).sort(), files.sort());
  });

  test(`${index.file}: each file of ${index.dir}/ starts with the heading the index lists it under`, () => {
    for (const { heading, file } of entries(index)) assert.equal(readFileSync(join(REPO, index.dir, file), "utf8").split("\n")[0], heading, file);
  });

  if (inside(index)) {
    test(`${dirname(index.dir)}/: no README.md of its own, which GitHub would show as the repository's front page`, () => {
      assert.ok(!readdirSync(join(REPO, dirname(index.dir))).some((f) => /^readme(\.|$)/i.test(f)));
    });
  }
}
