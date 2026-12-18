// The visitors' style sheet (site/pages.css) and the admin's
// (src/admin/style.ts) against design/tokens.json: every value each sets is
// the token's of the same name, every colour comes from one, and the narrow
// layout starts where --breakpoint says (design/DESIGN.md, 數值怎麼用). The
// admin's has sizes of its own besides, named `--tool-`, and no colour among
// them: it is a tool, not a page to read through (#931). The
// visitors' is read from the file: what the browser is sent is checked in
// test/pages.test.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { faceCss } from "../scripts/face-css.ts";
import { FONT_STYLE_FILE, siteCardCss } from "../scripts/site-files.ts";
import { UI_CSS_END, UI_CSS_START, siteComponents, uiCss, withUiCss } from "../scripts/ui-css.ts";
import grid from "../src/admin/face-assets.ts";
import accounts from "../src/admin/account-assets.ts";
import { ADMIN_CSS } from "../src/admin/style.ts";
import { ADMIN_UTILITIES } from "../src/admin/utilities.ts";
import { adminSources, adminUtilities } from "../scripts/admin-assets.ts";
import { componentsOf } from "iamreal-ui/tailwind.ts";
import { WORKER_DIR } from "./build.ts";

const tokens = JSON.parse(readFileSync(join(WORKER_DIR, "..", "design", "tokens.json"), "utf8")) as Record<string, string>;
const withoutComments = (sheet: string): string => sheet.replace(/\/\*[\s\S]*?\*\//g, "");
const site = readFileSync(join(WORKER_DIR, "site", "pages.css"), "utf8");
/** The Tailwind utilities of the shared components at the end of pages.css (scripts/ui-css.ts): generated, and checked on their own below. */
const generated = site.slice(site.indexOf(UI_CSS_START), site.indexOf(UI_CSS_END));
const css = withoutComments(site.replace(generated, ""));
const cardValues = new Map(faceCss().trim().split("\n").map((line) => {
  const [, name, value] = /^\s*(--[a-z0-9-]+): (.*);$/.exec(line)!;
  return [name!, value!] as const;
}));

test("the site card properties are regenerated from the face contract", () => {
  assert.equal(siteCardCss(site), site);
});

test("the shared components' utilities are regenerated from design/ui", async () => {
  assert.equal(withUiCss(site, await uiCss()), site);
});

/**
 * The classes of `files` (design/ui/src): a class list is a double-quoted literal with a space in it. A class Tailwind
 * does not know, or one whose theme value is missing, builds nothing and would leave the component without it.
 */
export function classesOf(files: readonly string[]): Set<string> {
  return new Set(files.flatMap((f) =>
    [...readFileSync(f, "utf8").matchAll(/"([^"\n]*)"/g)].map((m) => m[1]!).filter((l) => l.includes(" ") && l !== "use client").flatMap((l) => l.split(/\s+/)).filter(Boolean)));
}

/** The classes of `classes` that `block` has no rule for; a group or a peer only marks an element that other classes ask about, and has none. */
export const withoutRule = (classes: Iterable<string>, block: string): string[] =>
  [...classes].filter((c) => !/^(group|peer)(\/[a-z-]+)?$/.test(c)).filter((c) => !block.includes(`.${c.replace(/[^a-zA-Z0-9_-]/g, (ch) => `\\${ch}`)}`));

test("every class the components of the visitors' pages write has a rule in the generated utilities", () => {
  const classes = classesOf(siteComponents());
  assert.ok(classes.has("font-bold") && classes.has("focus-within:ring-halo"), "the check read the components");
  assert.deepEqual(withoutRule(classes, generated), []);
});

test("the shared components' utilities take every colour and size from a token, and query only forced colours and the narrow layout", () => {
  // The theme (design/ui/src/theme.css) names the tokens; what else is set is Tailwind's own --tw- properties.
  const names = [...generated.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]!).filter((name) => !name.startsWith("--tw-"));
  assert.ok(names.includes("--ink") && names.includes("--frame"), "the check read the block");
  const root = rootValues(css);
  for (const name of names) assert.ok(name in tokens && root.has(name), `${name} is a token, set in the :root of pages.css`);
  const queries = [...generated.matchAll(/@media\s*([^{]*)\{/g)].map((m) => m[1]!.trim());
  // No hover in a media query (design/ui/src/theme.css): a phone keeps a link :hover after a tap, and the page's a:hover
  // would show through a button made of a link.
  // The narrow layout is the one width a component asks (max-narrow:, design/ui/src/theme.css): below --breakpoint.
  assert.deepEqual([...new Set(queries)].sort(), ["(forced-colors: active)", `(width < ${tokens["--breakpoint"]})`]);
  assert.ok(/\.hover\\:bg-primary-hover:hover\s*\{/.test(generated), "a hover is a plain :hover");
});
test("the admin's utilities are regenerated from its frame, its pages and design/ui", async () => {
  assert.equal(ADMIN_UTILITIES, await adminUtilities());
});

test("every class the shared components of the admin write has a rule in the admin's utilities", () => {
  const classes = classesOf(componentsOf(adminSources()));
  assert.ok(classes.has("data-[active=true]:bg-sidebar-accent"), "the check read the components");
  assert.deepEqual(withoutRule(classes, ADMIN_UTILITIES), []);
});

test("the admin's utilities take every colour and size from a token or the admin's own sizes, and query only forced colours and the narrow layout", () => {
  // Tailwind's own --tw- properties, and the theme's values it writes into the block (src/theme.css: --spacing), are set there.
  const own = new Set([...ADMIN_UTILITIES.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]!));
  const names = [...ADMIN_UTILITIES.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]!).filter((name) => !name.startsWith("--tw-") && !own.has(name));
  assert.ok(names.includes("--ink") && names.includes("--min-target"), "the check read the block");
  const root = rootValues(withoutComments(ADMIN_CSS));
  for (const name of names) assert.ok((name in tokens || name.startsWith("--tool-")) && root.has(name), `${name} is a token, set in the :root of the admin's sheet`);
  const queries = [...ADMIN_UTILITIES.matchAll(/@media\s*([^{]*)\{/g)].map((m) => m[1]!.trim());
  assert.deepEqual([...new Set(queries)].filter((q) => q !== "(forced-colors: active)"), [`(width < ${tokens["--breakpoint"]})`]);
});

/** Each sheet, by what it is, and the names of the values it may set that are no token: the checks of the tokens are the same for both. */
const gridSheet = withoutComments(ADMIN_CSS + grid.css);
const SHEETS: readonly (readonly [string, string, RegExp | null])[] = [
  ["site/pages.css", css, null],
  ["the face grid with the shared frame", gridSheet, /^--tool-[a-z-]+$/],
  ["the account workspace with the shared frame", withoutComments(ADMIN_CSS + accounts.css), /^--tool-[a-z-]+$/],
  ["the admin's (src/admin/style.ts)", withoutComments(ADMIN_CSS), /^--tool-[a-z-]+$/],
];

/** The declarations of the rule whose selector is `:root`, by property. */
function rootValues(text: string): Map<string, string> {
  const roots = [...text.matchAll(/(^|[};])\s*:root\s*\{([^}]*)\}/g)];
  assert.ok(roots.length, "the style sheet has a :root rule");
  const out = new Map<string, string>();
  for (const decl of roots.flatMap(m => m[2]!.split(";"))) {
    if (decl.trim() === "") continue;
    const at = decl.indexOf(":");
    const name = decl.slice(0, at).trim();
    assert.ok(!out.has(name), `${name} is set once`);
    out.set(name, decl.slice(at + 1).trim());
  }
  return out;
}

/** The one media query that is not about the width: reduced motion (the test of what moves). */
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

/** Where the navigation bar's links go into the menu, the button staying out (design/DESIGN.md, 元件): --breakpoint-nav. */
const NAV_QUERY = `(width < ${tokens["--breakpoint-nav"]})`;

/** Wide face details reserve room beside the grid. */
const WIDE_FACE_QUERY = "(width >= 1440px)";

for (const [which, sheet, own] of SHEETS) {
  test(`${which}: every value :root sets is design/tokens.json's of the same name, and it sets the ones the sheet uses`, () => {
    const root = rootValues(sheet);
    assert.ok(root.size > 10, "the check read :root");
    for (const [name, value] of root) {
      if ((sheet === css || sheet === gridSheet) && cardValues.has(name)) {
        assert.equal(value, cardValues.get(name), name);
        continue;
      }
      if (own?.test(name)) {
        assert.ok(!(name in tokens), `${name} is a token`);
        assert.match(value, /^[0-9.]+(px)?$/, `${name} is a size: a colour is a token's`);
        continue;
      }
      assert.ok(name in tokens, `${name} is not a token of design/tokens.json`);
      assert.equal(value, tokens[name], `${name}`);
    }
    const used = new Set([...sheet.matchAll(/var\((--[a-z0-9-]+)\)/g)].map((m) => m[1]!));
    for (const name of used) assert.ok(root.has(name), `${name} is used and not set in :root`);
    // A custom property is set nowhere but in :root: a value cannot drift from the token there.
    assert.equal([...sheet.matchAll(/(^|[{;\s])--[a-z0-9-]+\s*:/g)].length, root.size, "custom properties are set in :root only");
  });

  test(`${which}: every colour is a token: no colour is written outside :root`, () => {
    const outside = sheet.replace(/(^|[};])\s*:root\s*\{[^}]*\}/g, "$1");
    assert.deepEqual([...outside.matchAll(/#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|\b(white|black|red|green|blue|teal)\b(?![-\w])/g)].map((m) => m[0]), []);
  });

  test(`${which}: the narrow layout starts below --breakpoint`, () => {
    const queries = [...sheet.matchAll(/@(media|container)\b([^{]*)\{/g)];
    const narrow = `(width < ${tokens["--breakpoint"]})`;
    assert.ok(queries.some(m => m[2]!.trim() === narrow), `the sheet has a narrow layout at ${narrow}`);
    for (const [, kind, condition] of queries) {
      const query = condition!.trim();
      if (query === REDUCED_MOTION || query === NAV_QUERY) continue;
      if (sheet === gridSheet && kind === "media" && query === WIDE_FACE_QUERY) continue;
      // The gallery adds its five-picture grid only when there is room for it.
      if (sheet === css && kind === "container" && query === `(width >= ${tokens["--breakpoint"]})`) continue;
      assert.equal(query, narrow, `@${kind} ${query}`);
    }
  });
}

test("below --breakpoint-nav the bar's links go into the menu and the button stays: that query sets nothing else", () => {
  const blocks = [...css.matchAll(/@media\s*([^{]*)\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)].filter((m) => m[1]!.trim() === NAV_QUERY);
  assert.equal(blocks.length, 1, `one @media ${NAV_QUERY}`);
  const selectors = [...blocks[0]![2]!.matchAll(/([^{}]+)\{/g)].map((m) => m[1]!.trim());
  assert.deepEqual(selectors, [".top .links", ".menu", ".menu .nav-button"]);
});

test("teal is the default card face's only: no other rule of the visitors' pages uses it", () => {
  // design/DESIGN.md, 顏色: the page is white, ink, grey and raspberry red; teal stays on the default face of the island proof card.
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /var\(--proof(-soft)?\)/.test(m[2]!));
  assert.ok(rules.length > 0, "the default face is drawn");
  for (const m of rules) assert.match(m[1]!.trim(), /^\.proof-card\.face-island\b/, `${m[1]!.trim()} uses teal`);
});

test("nothing of the visitors' pages moves by itself in the style sheet: the demonstrations of hanging a proof are the player's", () => {
  // design/DESIGN.md, 動態. Every place the sheet sets an animation.
  const animations = [...css.matchAll(/([^{}]+)\{[^}]*?\banimation(-name)?\s*:\s*([^;}]+)/g)].map((m) => [m[1]!.trim(), m[3]!.trim()]);
  assert.deepEqual(animations.filter(([, value]) => value !== "none"), []);
  assert.ok(!/@keyframes/.test(css), "no @keyframes");
});

test("the headings' typeface is the slices the site sends, under the name --font-display gives first", () => {
  // The sheet imports the slices' style sheet, first, and has no @font-face of its own: the one address in it is that file of this site.
  assert.equal(css.trimStart().indexOf("@import"), 0, "the @import is the sheet's first rule");
  assert.deepEqual([...css.matchAll(/url\(([^)]*)\)/g)].map((m) => m[1]), [`"/${FONT_STYLE_FILE}"`]);
  assert.doesNotMatch(css, /@font-face/);
  const faces = [...readFileSync(join(WORKER_DIR, "site", FONT_STYLE_FILE), "utf8").matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]!);
  assert.ok(faces.length > 1, "the check read the slices' style sheet");
  const family = /^"([^"]+)"/.exec(tokens["--font-display"]!)![1]!;
  for (const face of faces) {
    assert.match(face, new RegExp(`font-family:\\s*"${family}";`));
    assert.match(face, new RegExp(`font-weight:\\s*${tokens["--weight-heading"]};`));
  }
});

test("how to check a proof is laid out in ink, text, secondary, line, soft, the page's white and, in its pictures only, the highlighter yellow: no teal, no raspberry red, in its pictures either", () => {
  // design/DESIGN.md, 顏色: a page where visitors judge an account; check.md, 示意圖. Its link is a link's colour, from the rule of every <a>, not from these.
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /body\.check\b/.test(m[1]!));
  assert.ok(rules.length > 10, "the sheet lays the page out");
  const colours = new Set(rules.flatMap((m) => [...m[2]!.matchAll(/var\((--[a-z0-9-]+)\)/g)].map((v) => v[1]!)).filter((name) => !/^--(font|size|weight|leading|gutter|section|column|max|measure|button|radius|min|focus|dot-pitch)/.test(name)));
  assert.deepEqual([...colours].filter((c) => !["--bg", "--ink", "--text", "--mute", "--line", "--soft", "--mark"].includes(c)), []);
  // The highlighter yellow is the words to look at in a picture, and nothing outside one (DESIGN.md, `--mark`); but
  // for the one other thing drawn in it, the chip of a citizen certificate card: the card in the picture of the home
  // page's step 1 (home.md, 三個步驟), and the same card in how it works' picture 1 (how.md, 示意圖).
  const CHIPS = ["body.home .card-phone .chip", "body.how .device .chip"];
  const yellow = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /var\(--mark\)/.test(m[2]!)).map((m) => m[1]!.trim());
  assert.ok(yellow.length > 0, "the words to look at are on the highlighter yellow");
  for (const chip of CHIPS) assert.equal(yellow.filter((selector) => selector === chip).length, 1, `the chip ${chip}, in one rule`);
  for (const selector of yellow.filter((selector) => !CHIPS.includes(selector))) for (const one of selector.split(",")) assert.match(one.trim(), /\.sketch\b.*\bmark$/, `${one.trim()} uses the highlighter yellow`);
  assert.ok(colours.has("--ink"), "its lines and headings are in ink");
  assert.ok(colours.has("--soft"), "the pictures are on the soft grey");
});
