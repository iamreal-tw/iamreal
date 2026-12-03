// The card proof page's style sheets (src/ui/style.css, and
// src/ui/test-proof-log.css, which the test site's build adds) against
// design/tokens.json: every value :root sets is the token's of the same
// name, every colour comes from one, and the narrow layout starts where
// --breakpoint says (design/DESIGN.md, 數值怎麼用). The headings' typeface is
// the slices of design/fonts/web/, which the build bundles.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const web = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const tokens = JSON.parse(readFileSync(join(web, "..", "design", "tokens.json"), "utf8")) as Record<string, string>;
const read = (file: string): string => readFileSync(join(web, "src", "ui", file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const style = read("style.css");
const sheets = [style, read("test-proof-log.css")].join("\n");
const ROOT = /(^|[};])\s*:root\s*\{([^}]*)\}/;

/** The declarations of the rule whose selector is `:root`, by property. */
function rootValues(text: string): Map<string, string> {
  const m = ROOT.exec(text);
  assert.ok(m, "style.css has a :root rule");
  const out = new Map<string, string>();
  for (const decl of m[2]!.split(";")) {
    if (decl.trim() === "") continue;
    const at = decl.indexOf(":");
    const name = decl.slice(0, at).trim();
    assert.ok(!out.has(name), `${name} is set once`);
    out.set(name, decl.slice(at + 1).trim());
  }
  return out;
}

test("every value :root sets is design/tokens.json's of the same name, and it sets the ones the sheets use", () => {
  const root = rootValues(style);
  assert.ok(root.size > 10, "the check read :root");
  for (const [name, value] of root) {
    assert.ok(name in tokens, `${name} is not a token of design/tokens.json`);
    assert.equal(value, tokens[name], name);
  }
  for (const m of sheets.matchAll(/var\((--[a-z0-9-]+)\)/g)) assert.ok(root.has(m[1]!), `${m[1]} is used and not set in :root`);
  assert.equal([...sheets.matchAll(/(^|[{;\s])--[a-z0-9-]+\s*:/g)].length, root.size, "custom properties are set in style.css's :root only");
});

test("every colour is a token: no colour is written outside :root", () => {
  const outside = sheets.replace(ROOT, "$1");
  assert.deepEqual([...outside.matchAll(/#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|\b(white|black|red|green|blue|teal)\b(?![-\w])/g)].map((m) => m[0]), []);
});

/** WCAG's contrast of two colours written #RRGGBB. */
function contrast(a: string, b: string): number {
  const light = (hex: string): number => {
    const [r, g, bl] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

test("--stop is the ground of why a card proof stopped, and of nothing else; words, links and small print read on it", () => {
  const rules = [...sheets.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[2]!.includes("var(--stop)")).map((m) => m[1]!.trim());
  assert.deepEqual(rules, [".stop", ".task .why"]);
  for (const name of ["--ink", "--you", "--you-hover", "--mute"]) assert.ok(contrast(tokens[name]!, tokens["--stop"]!) >= 4.5, `${name} on --stop: ${contrast(tokens[name]!, tokens["--stop"]!).toFixed(2)}`);
});

test("the narrow layout starts below --breakpoint", () => {
  const widths = [...sheets.matchAll(/@(media|container)\b([^{]*)\{/g)].map((m) => m[2]!.trim()).filter((q) => /width/.test(q));
  assert.ok(widths.length > 0, "the sheet has a narrow layout");
  for (const q of widths) assert.equal(q, `(width < ${tokens["--breakpoint"]})`, `@media ${q}`);
});

test("the headings' typeface is the slices of design/fonts/web/, under the name --font-display gives first", () => {
  // The one file the sheets name: the slices' style sheet, imported first, which the build puts in the page's sheet with the slices it names (bundled, loaded from the page's own origin under /proof/assets/).
  assert.deepEqual([...sheets.matchAll(/@import\b[^;]*;/g)].map((m) => m[0]), ['@import "../../../design/fonts/web/GenRyuMin2TW-B.css";']);
  assert.equal(style.trimStart().indexOf("@import"), 0, "the @import is the sheet's first rule");
  assert.deepEqual([...sheets.matchAll(/url\(([^)]*)\)/g)].map((m) => m[1]), []);
  assert.doesNotMatch(sheets, /@font-face/);
  const faces = [...readFileSync(join(web, "..", "design", "fonts", "web", "GenRyuMin2TW-B.css"), "utf8").matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]!);
  assert.ok(faces.length > 1, "the check read the slices' style sheet");
  const family = /^"([^"]+)"/.exec(tokens["--font-display"]!)![1]!;
  for (const face of faces) {
    assert.match(face, new RegExp(`font-family:\\s*"${family}";`));
    assert.match(face, new RegExp(`font-weight:\\s*${tokens["--weight-heading"]};`));
  }
});
