// The studio's style sheet (src/style.ts) against design/tokens.json: every
// value :root sets under a token's name is the token's, every colour written
// in the sheet is one of the tokens', and the narrow layout starts below
// --breakpoint.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ACCOUNT_SIZES } from "../../worker/src/pages/proof-card.ts";
import { cardCssModule, guidelinesAssets } from "../scripts/guidelines-assets.ts";
import { substituteFaceContract } from "../scripts/face-contract-copy.ts";
import { CARD_CSS } from "../src/card-css.ts";
import { STUDIO_CSS } from "../src/style.ts";
import { STUDIO_UTILITIES } from "../src/ui-utilities.ts";
import { STUDIO_DIR } from "./build.ts";

const TOKENS = JSON.parse(readFileSync(join(STUDIO_DIR, "..", "design", "tokens.json"), "utf8")) as Record<string, string>;
/** Values the sheet sets that the tokens do not have: the admin's sheet sets the same (worker/src/admin/style.ts). */
const OWN = ["--radius", "--button-height", "--focus-ring"];

test("every value :root sets is the token's", () => {
  const root = /:root \{([^}]*)\}/.exec(STUDIO_CSS)![1]!;
  const set = [...root.matchAll(/^\s*(--[a-z0-9-]+): (.*);$/gm)].map((m) => [m[1]!, m[2]!] as const);
  assert.ok(set.length > 10);
  for (const [name, value] of set) {
    if (OWN.includes(name)) continue;
    assert.equal(value, TOKENS[name], name);
  }
});

test("every colour written in the sheet is a token's", () => {
  const colours = new Set(Object.values(TOKENS).filter((v) => /^#[0-9A-F]{6}$/.test(v)));
  for (const [c] of STUDIO_CSS.matchAll(/#[0-9A-Fa-f]{3,8}\b/g)) assert.ok(colours.has(c), c);
  for (const [colour] of STUDIO_CSS.matchAll(/(?:rgb|hsl)\([^)]+\)/g)) {
    assert.ok(Object.values(TOKENS).some((value) => value.includes(colour)) || CARD_CSS.includes(colour), colour);
  }
});

test("the editor uses the design breakpoints", () => {
  assert.deepEqual([...STUDIO_CSS.matchAll(/@media \(([^)]*width[^)]*)\)/g)].map((m) => m[1]), [
    `min-width: ${TOKENS["--breakpoint"]}`,
    `min-width: ${TOKENS["--breakpoint-nav"]}`,
    `width < ${TOKENS["--breakpoint"]}`,
  ]);
});

test("the sheet loads nothing: no url() and no @import", () => {
  assert.ok(!/url\(|@import|@font-face/.test(STUDIO_CSS));
});

test("the live preview uses the same card rules as the public card", () => {
  const site = readFileSync(join(STUDIO_DIR, "..", "worker", "site", "pages.css"), "utf8");
  const rules = [...STUDIO_CSS.matchAll(/^\.proof-card[^{}]*\{[^{}]*\}/gm)].map(([rule]) => rule);
  assert.ok(rules.length > 15);
  for (const rule of rules) assert.ok(site.includes(rule), rule);
});

test("the card's account sizes have no matching utility in the studio or admin", () => {
  const admin = readFileSync(join(STUDIO_DIR, "..", "worker", "src", "admin", "utilities.ts"), "utf8");
  for (const [site, css] of [["studio", STUDIO_UTILITIES], ["admin", admin]] as const) {
    const classes = new Set([...css.matchAll(/\.([\w-]+)/g)].map((match) => match[1]));
    for (const name of Object.keys(ACCOUNT_SIZES)) {
      assert.ok(!classes.has(name), `${site}: .${name}`);
    }
  }
});

test("the Studio CSS and guideline assets are regenerated from the face contract", () => {
  for (const [name, generate] of [["card-css.ts", cardCssModule], ["guidelines-assets.ts", guidelinesAssets]] as const) {
    assert.ok(readFileSync(join(STUDIO_DIR, "src", name), "utf8") === generate(), name);
  }
  assert.throws(() => substituteFaceContract("{{unknownValue}}"), /Unknown face contract placeholder: unknownValue/);
});

test("the studio's script and the shared components' utilities are built from their sources (scripts/ui-assets.ts)", async () => {
  const { generated } = await import("../scripts/ui-assets.ts");
  for (const [file, bytes] of await generated()) assert.equal(readFileSync(file, "utf8"), bytes, `${file}: run node --experimental-strip-types scripts/ui-assets.ts`);
});

test("every variable the shared components' utilities read is one both style sheets set", async () => {
  const { ADMIN_CSS } = await import("../../worker/src/admin/style.ts");
  // The utilities set a few of their own (Tailwind's --spacing): those are not the sheets' to set.
  const own = new Set([...STUDIO_UTILITIES.matchAll(/(--[a-z0-9-]+):/g)].map((m) => m[1]!));
  const read = new Set([...STUDIO_UTILITIES.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]!).filter((name) => !name.startsWith("--tw-") && !own.has(name)));
  assert.ok(read.size > 5);
  for (const [sheet, css] of [["/studio.css", STUDIO_CSS], ["/admin/admin.css", ADMIN_CSS]] as const) {
    const root = /:root \{([^}]*)\}/.exec(css)![1]!;
    const set = new Set([...root.matchAll(/^\s*(--[a-z0-9-]+):/gm)].map((m) => m[1]!));
    for (const name of read) assert.ok(set.has(name), `${sheet} sets ${name}`);
  }
});
