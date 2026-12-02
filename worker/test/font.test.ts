// The headings' typeface (design/fonts/README.md): the fixed list of its
// characters, design/fonts/charset.txt, has every character of design/copy/
// and of printable ASCII; the OpenType file the apps carry has exactly the
// characters of the list, and so have the WOFF2 slices of the pages taken
// together, each slice the characters its @font-face's unicode-range says;
// each file carries its licence; and the visitors' pages are sent the same
// files. Read with Node's own Brotli: no package.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { brotliDecompressSync } from "node:zlib";
import { FONT_FILES, FONT_SOURCE_DIR, FONT_STYLE_FILE, fontSource } from "../scripts/site-files.ts";
import { WORKER_DIR } from "./build.ts";

const DESIGN_DIR = join(WORKER_DIR, "..", "design");
/** The fixed list of the characters the typeface's files have. */
const CHARSET = join(DESIGN_DIR, "fonts", "charset.txt");
/** Every character of the list as OpenType, which the apps carry (android/, ios/). */
const ORIGINAL_OTF = join(DESIGN_DIR, "fonts", "GenRyuMin2TW-B.otf");
/** The slices' style sheet in design/fonts/web/: one @font-face per slice. */
const STYLE = fontSource(FONT_STYLE_FILE);

/**
 * Characters of design/copy/ that GenRyuMin2 TW itself does not have, so its
 * list cannot: a page shows them in the system's typeface. Each with where
 * it is written.
 */
const NOT_IN_TYPEFACE: Readonly<Record<string, string>> = {
  "▸": "card-proof.md, the mark before the two questions of step 1",
  "☑": "proof-page.md, the check mark before each of the two facts checked on the day of the last card proof (section 3), drawn on the page (layout.ts, TICK_SVG)",
  "✕": "hang.md, the mark at the top left of the screen of the links in Android's demonstration; check.md, the mark of a wrong domain in the picture of the third thing (第 3 塊)",
};

/** The code points of design/fonts/charset.txt, in its order: a line `U+<hex>`, then a space and the character unless it is a space. */
function charset(): number[] {
  const out: number[] = [];
  for (const [i, line] of readFileSync(CHARSET, "utf8").split("\n").entries()) {
    if (line === "" || line.startsWith("#")) continue;
    const m = /^U\+([0-9A-F]{4,6})(?: (.))?$/u.exec(line);
    assert.ok(m, `charset.txt line ${i + 1} is U+<code point>, a space and the character: ${JSON.stringify(line)}`);
    const point = Number.parseInt(m[1]!, 16);
    if (m[2] === undefined) assert.match(String.fromCodePoint(point), /\s/u, `charset.txt line ${i + 1}: the character after the code point`);
    else assert.equal(m[2].codePointAt(0), point, `charset.txt line ${i + 1}: the character is the code point's`);
    out.push(point);
  }
  return out;
}

/** The tables of a WOFF2 file, uncompressed, by tag (https://www.w3.org/TR/WOFF2/). Only tables that are stored as they are can be read. */
function woff2Tables(file: Buffer): Map<string, Buffer> {
  assert.equal(file.toString("latin1", 0, 4), "wOF2", "a WOFF2 file");
  const numTables = file.readUInt16BE(12);
  const compressedLength = file.readUInt32BE(20);
  const KNOWN = ["cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm", "glyf", "loca", "prep", "CFF ", "VORG", "EBDT", "EBLC", "gasp", "hdmx", "kern", "LTSH", "PCLT", "VDMX", "vhea", "vmtx", "BASE", "GDEF", "GPOS", "GSUB", "EBSC", "JSTF", "MATH", "CBDT", "CBLC", "COLR", "CPAL", "SVG ", "sbix", "acnt", "avar", "bdat", "bloc", "bsln", "cvar", "fdsc", "feat", "fmtx", "fvar", "gvar", "hsty", "just", "lcar", "mort", "morx", "opbd", "prop", "trak", "Zapf", "Silf", "Glat", "Gloc", "Feat", "Sill"];
  let at = 48;
  const base128 = (): number => {
    let n = 0;
    for (let i = 0; i < 5; i++) {
      const b = file[at++]!;
      n = n * 128 + (b & 0x7f);
      if ((b & 0x80) === 0) return n;
    }
    throw new Error("a UIntBase128 of more than 5 bytes");
  };
  const entries: { tag: string; length: number; stored: boolean }[] = [];
  for (let i = 0; i < numTables; i++) {
    const flags = file[at++]!;
    let tag: string;
    if ((flags & 0x3f) === 0x3f) {
      tag = file.toString("latin1", at, at + 4);
      at += 4;
    } else tag = KNOWN[flags & 0x3f]!;
    const version = flags >> 6;
    const origLength = base128();
    // glyf and loca are transformed unless the version is 3; any other table is transformed unless it is 0.
    const transformed = tag === "glyf" || tag === "loca" ? version !== 3 : version !== 0;
    const length = transformed ? base128() : origLength;
    entries.push({ tag, length, stored: !transformed });
  }
  const data = brotliDecompressSync(file.subarray(at, at + compressedLength));
  const tables = new Map<string, Buffer>();
  let offset = 0;
  for (const e of entries) {
    if (e.stored) tables.set(e.tag, data.subarray(offset, offset + e.length));
    offset += e.length;
  }
  assert.equal(offset, data.length, "the tables fill the compressed stream");
  return tables;
}

/** The tables of an OpenType file, by tag. */
function sfntTables(file: Buffer): Map<string, Buffer> {
  assert.equal(file.toString("latin1", 0, 4), "OTTO", "an OpenType file with CFF outlines, as the source is");
  const tables = new Map<string, Buffer>();
  for (let i = 0; i < file.readUInt16BE(4); i++) {
    const r = 12 + i * 16;
    const offset = file.readUInt32BE(r + 8);
    tables.set(file.toString("latin1", r, r + 4), file.subarray(offset, offset + file.readUInt32BE(r + 12)));
  }
  return tables;
}

/** Every code point a cmap table maps to a glyph, from its Unicode subtables of formats 4 and 12. */
function codePoints(cmap: Buffer): Set<number> {
  const out = new Set<number>();
  const n = cmap.readUInt16BE(2);
  for (let i = 0; i < n; i++) {
    const platform = cmap.readUInt16BE(4 + i * 8);
    const encoding = cmap.readUInt16BE(6 + i * 8);
    if (!(platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10)))) continue;
    const t = cmap.subarray(cmap.readUInt32BE(8 + i * 8));
    const format = t.readUInt16BE(0);
    if (format === 4) {
      const segs = t.readUInt16BE(6) / 2;
      const ends = 14;
      const starts = ends + segs * 2 + 2;
      const deltas = starts + segs * 2;
      const ranges = deltas + segs * 2;
      for (let s = 0; s < segs; s++) {
        const end = t.readUInt16BE(ends + s * 2);
        const start = t.readUInt16BE(starts + s * 2);
        const delta = t.readUInt16BE(deltas + s * 2);
        const rangeOffset = t.readUInt16BE(ranges + s * 2);
        for (let c = start; c <= end && c !== 0xffff; c++) {
          let glyph: number;
          if (rangeOffset === 0) glyph = (c + delta) & 0xffff;
          else {
            const g = t.readUInt16BE(ranges + s * 2 + rangeOffset + (c - start) * 2);
            glyph = g === 0 ? 0 : (g + delta) & 0xffff;
          }
          if (glyph !== 0) out.add(c);
        }
      }
    } else if (format === 12) {
      const groups = t.readUInt32BE(12);
      for (let g = 0; g < groups; g++) {
        const start = t.readUInt32BE(16 + g * 12);
        const end = t.readUInt32BE(20 + g * 12);
        const glyph = t.readUInt32BE(24 + g * 12);
        for (let c = start; c <= end; c++) if (glyph + (c - start) !== 0) out.add(c);
      }
    }
  }
  return out;
}

/** The IDs of the name table's records for Windows, Unicode, US English. */
function nameIds(name: Buffer): Set<number> {
  const out = new Set<number>();
  const count = name.readUInt16BE(2);
  for (let i = 0; i < count; i++) {
    const r = 6 + i * 12;
    if (name.readUInt16BE(r) === 3 && name.readUInt16BE(r + 2) === 1 && name.readUInt16BE(r + 4) === 0x409) out.add(name.readUInt16BE(r + 6));
  }
  return out;
}

/** Each @font-face of the slices' style sheet: its file and the code points of its unicode-range. */
function faces(css: string): { file: string; points: Set<number> }[] {
  return [...css.matchAll(/@font-face \{([^}]*)\}/g)].map((m) => {
    const body = m[1]!;
    assert.match(body, /font-family: "GenRyuMin2 TW";/);
    assert.match(body, /font-weight: 700;/);
    assert.match(body, /font-display: swap;/);
    const file = /src: url\("([^"]+)"\) format\("woff2"\);/.exec(body)![1]!;
    const points = new Set<number>();
    for (const part of /unicode-range: ([^;]+);/.exec(body)![1]!.split(", ")) {
      const [from, to = from] = part.replace("U+", "").split("-").map((h) => Number.parseInt(h, 16)) as [number, number?];
      for (let c = from; c <= to; c++) points.add(c);
    }
    return { file, points };
  });
}

const list = charset();
const slices = faces(readFileSync(STYLE, "utf8"));
const otfTables = sfntTables(readFileSync(ORIGINAL_OTF));

test("charset.txt lists each code point once", () => {
  assert.ok(list.length > 4808, "the check read charset.txt");
  assert.equal(new Set(list).size, list.length);
});

test("charset.txt has every character of design/copy/ and the printable ASCII", () => {
  const have = new Set(list);
  const files = readdirSync(join(DESIGN_DIR, "copy"), { recursive: true, encoding: "utf8" }).filter((f) => /\.(md|json)$/.test(f)).sort();
  assert.ok(files.includes("home.md") && files.includes(join("privacy", "01-opening.md")) && files.includes("card-proof.json") && files.includes("app.json"), "the check read design/copy/");
  const missing = new Map<string, string[]>();
  const want = new Set<string>();
  for (let c = 0x20; c <= 0x7e; c++) want.add(String.fromCodePoint(c));
  for (const file of files) {
    for (const ch of readFileSync(join(DESIGN_DIR, "copy", file), "utf8")) {
      if (/\p{Cc}/u.test(ch)) continue;
      want.add(ch);
      if (!have.has(ch.codePointAt(0)!) && !(ch in NOT_IN_TYPEFACE)) missing.set(ch, [...new Set([...(missing.get(ch) ?? []), file])]);
    }
  }
  for (const ch of want) if (!have.has(ch.codePointAt(0)!) && !(ch in NOT_IN_TYPEFACE) && !missing.has(ch)) missing.set(ch, ["printable ASCII"]);
  assert.deepEqual(Object.fromEntries(missing), {}, "characters not in design/fonts/charset.txt, by where they are written: add them to its section 4 and run design/fonts/subset.sh (design/fonts/README.md)");
  for (const ch of Object.keys(NOT_IN_TYPEFACE)) {
    assert.ok(want.has(ch), `${ch} is still written in design/copy/: take it off NOT_IN_TYPEFACE`);
    assert.ok(!have.has(ch.codePointAt(0)!), `charset.txt has ${ch} now: take it off NOT_IN_TYPEFACE`);
  }
});

test("GenRyuMin2TW-B.otf has the characters of charset.txt, no more and no fewer", () => {
  const sorted = (points: Iterable<number>): number[] => [...points].sort((a, b) => a - b);
  assert.deepEqual(sorted(codePoints(otfTables.get("cmap")!)), sorted(list), "run design/fonts/subset.sh (design/fonts/README.md)");
});

test("the slices of web/ have the characters of charset.txt between them, each in one slice, each slice the ones of its unicode-range", () => {
  assert.ok(slices.length > 1, "the check read the slices' style sheet");
  const files = readdirSync(FONT_SOURCE_DIR).sort();
  assert.deepEqual(slices.map((s) => s.file).sort(), files.filter((f) => f.endsWith(".woff2")), "the style sheet has one @font-face for each slice of web/");
  assert.deepEqual(files.filter((f) => !f.endsWith(".woff2")), ["GenRyuMin2TW-B.css"], "web/ holds the slices and their style sheet");
  const seen = new Map<number, string>();
  for (const { file, points } of slices) {
    const tables = woff2Tables(readFileSync(join(FONT_SOURCE_DIR, file)));
    assert.deepEqual([...codePoints(tables.get("cmap")!)].sort((a, b) => a - b), [...points].sort((a, b) => a - b), `${file} has the characters of its unicode-range`);
    for (const c of points) {
      assert.ok(!seen.has(c), `U+${c.toString(16).toUpperCase()} is in ${seen.get(c)} and in ${file}`);
      seen.set(c, file);
    }
  }
  assert.deepEqual([...seen.keys()].sort((a, b) => a - b), [...list].sort((a, b) => a - b), "the slices together are charset.txt: run design/fonts/subset.sh (design/fonts/README.md)");
});

test("every file of the typeface carries the licence: records 13 and 14 of its name table", () => {
  const files = [{ file: "GenRyuMin2TW-B.otf", tables: otfTables }, ...slices.map(({ file }) => ({ file, tables: woff2Tables(readFileSync(join(FONT_SOURCE_DIR, file))) }))];
  for (const { file, tables } of files) {
    const ids = nameIds(tables.get("name")!);
    assert.ok(ids.has(13), `${file}: the licence`);
    assert.ok(ids.has(14), `${file}: the licence's URL`);
    assert.ok(ids.has(1), `${file}: the check read the name table`);
  }
});

test("the visitors' pages are sent the files of design/fonts/web/, byte for byte, and pages.css imports their style sheet", () => {
  assert.deepEqual(FONT_FILES, readdirSync(FONT_SOURCE_DIR).sort().map((f) => `fonts/${f}`));
  assert.deepEqual(readdirSync(join(WORKER_DIR, "site", "fonts")).sort().map((f) => `fonts/${f}`), FONT_FILES, "site/fonts/ holds the copies and nothing else: run scripts/site-files.ts");
  for (const file of FONT_FILES) assert.ok(readFileSync(join(WORKER_DIR, "site", file)).equals(readFileSync(fontSource(file))), `site/${file} is the one of design/fonts/web/: run scripts/site-files.ts`);
  assert.ok(FONT_FILES.includes(FONT_STYLE_FILE));
});
