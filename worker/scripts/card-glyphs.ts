// Writes src/pages/card-glyphs.ts again: the outlines of every character the
// link preview of a card draws (src/pages/card-image.ts, `GLYPH_TEXT`), in
// the typefaces the page writes them in (design/DESIGN.md, 字):
//
//   display  the headings' typeface, the subset of design/fonts/
//            (GenRyuMin2TW-B.otf): the card's name and its ordinal.
//   regular  Noto Sans TC at weight 400, one of the system's sans-serifs
//            the page names (pages.css, --font-body): the sentence, the
//            checked facts and their days, the amber line.
//   heavy    the same at weight 800 (--weight-account): the account.
//
// Each holds the printable ASCII too (U+0020 to U+007E: an account, a date
// and a number are not in the copy), as the subset of design/fonts/ does.
//
// Run it by hand after a change of what the image writes:
//
//   node --experimental-strip-types scripts/card-glyphs.ts
//
// It downloads Noto Sans TC (Google Fonts' repository, at a pinned commit;
// SIL Open Font License 1.1, scripts/card-glyphs-OFL.txt) and checks its
// SHA-256 before reading it, and reads the outlines with fonttools, pinned,
// through uv (scripts/card-glyphs.py). Nothing of a deploy or a build runs
// it: the outlines are the committed file. test/card-image.test.ts checks
// that every character the image can draw is in it.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { GLYPH_TEXT } from "../src/pages/card-image.ts";

const WORKER = join(dirname(fileURLToPath(import.meta.url)), "..");
export const GLYPHS_FILE = join(WORKER, "src", "pages", "card-glyphs.ts");

/** Noto Sans TC, the variable font with its weight axis, at a commit of google/fonts (2026-03-25). */
const NOTO_COMMIT = "3be1884c48c3e45b52ecc725676a08f87776373e";
const NOTO_URL = `https://raw.githubusercontent.com/google/fonts/${NOTO_COMMIT}/ofl/notosanstc/NotoSansTC%5Bwght%5D.ttf`;
const NOTO_SHA256 = "864727d210d54f2537bbe23b3a839436c3992af72de9322af5270897246bd44f";

/** The printable ASCII, U+0020 to U+007E. */
export const ASCII = Array.from({ length: 0x7f - 0x20 }, (_, i) => String.fromCharCode(0x20 + i)).join("");

const HEADER = `// Written by scripts/card-glyphs.ts: change src/pages/card-image.ts's
// GLYPH_TEXT and run the script, not this file.
//
// The outlines of the characters the link preview of a card draws, in the
// typefaces' units, y up (scripts/card-glyphs.py). From GenRyuMin2 TW Bold
// (源流明體 TW, ButTaiwan; design/fonts/, design/fonts/OFL.txt) and Noto Sans
// TC (Copyright 2014-2021 Adobe (http://www.adobe.com/), with Reserved Font
// Name 'Source'; scripts/card-glyphs-OFL.txt), both under the SIL Open Font
// License, Version 1.1.
`;

async function main(): Promise<void> {
  const tmp = mkdtempSync(join(tmpdir(), "card-glyphs-"));
  try {
    const res = await fetch(NOTO_URL);
    if (!res.ok) throw new Error(`${NOTO_URL}: ${res.status}`);
    const noto = Buffer.from(await res.arrayBuffer());
    const sha = createHash("sha256").update(noto).digest("hex");
    if (sha !== NOTO_SHA256) throw new Error(`Noto Sans TC: SHA-256 ${sha}, not ${NOTO_SHA256}`);
    const notoPath = join(tmp, "NotoSansTC.ttf");
    writeFileSync(notoPath, noto);
    const fonts = [
      { name: "display", path: join(WORKER, "..", "design", "fonts", "GenRyuMin2TW-B.otf"), wght: null, text: GLYPH_TEXT.display + ASCII },
      { name: "heavy", path: notoPath, wght: 800, text: GLYPH_TEXT.heavy + ASCII },
      { name: "regular", path: notoPath, wght: 400, text: GLYPH_TEXT.regular + ASCII },
    ];
    const out = execFileSync("uv", ["run", "--no-project", "--isolated", "--with", "fonttools==4.68.0", "python", join(WORKER, "scripts", "card-glyphs.py")], { input: JSON.stringify({ fonts }), maxBuffer: 64 << 20 });
    const read = JSON.parse(out.toString("utf8")) as Record<string, unknown>;
    const body = Object.entries(read)
      .map(([name, face]) => `  ${name}: ${JSON.stringify(face)},`)
      .join("\n");
    writeFileSync(
      GLYPHS_FILE,
      `${HEADER}
export interface Typeface {
  readonly unitsPerEm: number;
  readonly ascender: number;
  readonly descender: number;
  /** Each character's advance and outline: commands and numbers separated by spaces (raster.ts, pathOutlines). */
  readonly glyphs: Readonly<Record<string, { readonly advance: number; readonly path: string }>>;
}

export const GLYPHS: { readonly display: Typeface; readonly heavy: Typeface; readonly regular: Typeface } = {
${body}
};
`,
    );
    console.log(`wrote ${GLYPHS_FILE}: ${readFileSync(GLYPHS_FILE).length} bytes`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
