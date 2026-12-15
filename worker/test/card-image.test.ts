// The link preview's image of a card (src/pages/card-image.ts;
// design/copy/proof-page.md, section 7, 預覽圖): its version, its words, and
// the PNG it is, read back by a decoder of its own here. What the Worker
// sends at its address, and which pages point at it, is in
// test/pages.test.ts.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parseDay } from "iamreal-protocol/date.ts";
import { ASCII } from "../scripts/card-glyphs.ts";
import { CARD_IMAGE_SCREENS, screenPath } from "../scripts/card-image-screens.ts";
import { GLYPHS } from "../src/pages/card-glyphs.ts";
import { type CardImage, DRAWING, GLYPH_TEXT, CARD, IMAGE_HEIGHT, IMAGE_WIDTH, TOKENS, cardImageAlt, cardImagePath, cardImagePng, cardBox, cardImageVersion, overLine } from "../src/pages/card-image.ts";
import { CARD_VIEW, ISLAND_FACE } from "../src/pages/proof-card.ts";
import { WORKER_DIR } from "./build.ts";
import { cardImageAltCopy, cardImageOverLine } from "./copy.ts";
import { readPng } from "./png.ts";
import { assertSameBytes } from "./same-bytes.ts";

const day = (s: string): number => parseDay(s)!;

/** The copy's example: @alice, last checked 2026-11-06, the 128th card. */
const ALICE: CardImage = { words: { account: "alice", checkedOn: day("2026-11-06"), ordinal: 128 }, face: ISLAND_FACE, over: "none" };
/** The longest account, 30 characters, an ordinal with a comma, more than three months. */
const LONG: CardImage = { words: { account: "carol.tw_with_thirty_letters__", checkedOn: day("2026-08-01"), ordinal: 1284 }, face: ISLAND_FACE, over: "three-months" };
/** The longest account of the widest letter. */
const WIDEST: CardImage = { words: { account: "m".repeat(30), checkedOn: day("2026-11-06"), ordinal: 128 }, face: ISLAND_FACE, over: "none" };

const pixel = (img: { width: number; rgb: Buffer }, x: number, y: number): string => `#${img.rgb.subarray((y * img.width + x) * 3, (y * img.width + x) * 3 + 3).toString("hex").toUpperCase()}`;
/** How many pixels are exactly this colour. */
function count(img: { rgb: Buffer }, hex: string): number {
  const want = Buffer.from(hex.slice(1), "hex");
  let n = 0;
  for (let i = 0; i < img.rgb.length; i += 3) if (img.rgb[i] === want[0] && img.rgb[i + 1] === want[1] && img.rgb[i + 2] === want[2]) n++;
  return n;
}

test("the version is the first 12 hex digits of the SHA-256 of the lines README.md gives, and changes with each thing drawn", async () => {
  const lines = (image: CardImage, drawing = DRAWING): string =>
    `iamreal card image ${drawing}\nface ${image.face.name}\naccount ${image.words.account}\nchecked ${["2026-11-06", "2026-08-01"][image === ALICE ? 0 : 1]}\nordinal ${image.words.ordinal}\nover ${image.over}\n`;
  assert.equal(await cardImageVersion(ALICE), createHash("sha256").update(lines(ALICE)).digest("hex").slice(0, 12));
  assert.equal(await cardImageVersion(LONG), createHash("sha256").update(lines(LONG)).digest("hex").slice(0, 12));
  assert.match(await cardImageVersion(ALICE), /^[0-9a-f]{12}$/);
  assert.equal(await cardImageVersion({ ...ALICE, words: { ...ALICE.words } }), await cardImageVersion(ALICE), "the same card, the same version");
  const changed: [string, CardImage][] = [
    ["another account", { ...ALICE, words: { ...ALICE.words, account: "bob" } }],
    ["another day", { ...ALICE, words: { ...ALICE.words, checkedOn: ALICE.words.checkedOn + 1 } }],
    ["another ordinal", { ...ALICE, words: { ...ALICE.words, ordinal: 129 } }],
    ["more than three months", { ...ALICE, over: "three-months" }],
    ["another face", { ...ALICE, face: { ...ISLAND_FACE, name: "other" } }],
  ];
  const versions = new Set([await cardImageVersion(ALICE)]);
  for (const [what, image] of changed) versions.add(await cardImageVersion(image));
  assert.equal(versions.size, changed.length + 1, "each change gives a version of its own");
  assert.equal(cardImagePath("7K2Q9FM4XD", "0123456789ab"), "/p/7K2Q9FM4XD/card.png?v=0123456789ab");
});

test("the alt text and the amber line are proof-page.md's, with the card's values", () => {
  assert.equal(cardImageAlt(ALICE), cardImageAltCopy());
  assert.equal(overLine(day("2026-08-01")), cardImageOverLine());
  assert.equal(
    cardImageAlt(LONG),
    cardImageAltCopy().replace("@alice", "@carol.tw_with_thirty_letters__").replaceAll("2026-11-06", "2026-08-01").replace("第 128 張", "第 1,284 張") + `${cardImageOverLine()}。`,
    "more than three months: the amber line after the card's words",
  );
});

test("the image is a 1200 by 630 PNG: white around the card, the card's teal field and dots, ink words, the mark's red; amber words only with more than three months, with no field under them", async () => {
  const alice = readPng(await cardImagePng(ALICE));
  assert.deepEqual([alice.width, alice.height], [IMAGE_WIDTH, IMAGE_HEIGHT]);
  assert.deepEqual([IMAGE_WIDTH, IMAGE_HEIGHT], [1200, 630]);
  for (const [x, y] of [[5, 5], [1194, 5], [5, 300], [1194, 300], [600, 5]] as const) assert.equal(pixel(alice, x, y), TOKENS["--bg"], `(${x}, ${y}) is outside the card and its shadow`);
  // Inside the card, between the name and the ordinal: the field.
  assert.equal(pixel(alice, 600, 60), TOKENS["--proof-soft"]);
  for (const name of ["--proof-soft", "--proof", "--ink"] as const) assert.ok(count(alice, TOKENS[name]) > 1000, `many pixels of ${name}`);
  assert.ok(count(alice, TOKENS["--you"]) > 100, "the red card of the mark");
  assert.equal(count(alice, TOKENS["--stale"]), 0, "no amber within three months");
  // Under the card's lower edge, the shadow: darker than the page, and no line of ink around the card.
  const under = pixel(alice, 600, 598);
  assert.ok(under !== TOKENS["--bg"] && under !== TOKENS["--ink"], `the shadow under the card: ${under}`);
  const long = readPng(await cardImagePng(LONG));
  assert.ok(count(long, TOKENS["--stale"]) > 100, "amber words with more than three months");
});

test("the longest account is on one line inside the card: no ink is drawn right of the card's margin, the widest letters too", async () => {
  // The card is 884.6 wide in the middle of the image (36 above and under it): its words end 5.6% of it from its right edge.
  const cardRight = 600 + 884.6 / 2;
  const marginLeft = Math.floor(cardRight - 0.056 * 884.6) + 1;
  for (const [name, image] of [["30 characters", { ...LONG, over: "none" }], ["30 of m", WIDEST]] as const) {
    const img = readPng(await cardImagePng(image));
    // The account's line: the lowest sixth of the card.
    let dark = 0;
    for (let y = 450; y < 594; y++) for (let x = marginLeft; x < Math.floor(cardRight); x++) if (pixel(img, x, y) === TOKENS["--ink"]) dark++;
    assert.equal(dark, 0, `${name}: nothing of the account in the card's right margin`);
    let reaches = 0;
    for (let y = 450; y < 594; y++) for (let x = 600; x < marginLeft; x++) if (pixel(img, x, y) === TOKENS["--ink"]) reaches++;
    assert.ok(reaches > 100, `${name}: the account goes on past the middle of the card`);
  }
});

test("the pixels of three cards are the ones they were: a change of the drawing raises DRAWING", async () => {
  // The SHA-256 of the pixels, not of the PNG: another zlib may compress the same pixels to other bytes.
  const pixels = async (image: CardImage): Promise<string> => createHash("sha256").update(readPng(await cardImagePng(image)).rgb).digest("hex");
  const kept = { alice: await pixels(ALICE), long: await pixels(LONG), widest: await pixels(WIDEST) };
  assert.deepEqual(
    kept,
    { alice: "108c5dbfa9aab960fd0d11ed681f1d63ed774acd3936703d1d03c982f90dfe7a", long: "135a6cda9e7222e41b465da2e07538f848750e20ec290daf66e76cab50127858", widest: "7176539bdfc0a91d8c77ae0f96fd37a7fc10acd33ff102475f1dadbf2080b8e1" },
    `the drawing changed: raise DRAWING (now ${DRAWING}) in src/pages/card-image.ts, then write these here`,
  );
});

test("every character the image can draw has its outline: the card's words, the amber line and the printable ASCII in each typeface", () => {
  assert.deepEqual(Object.keys(GLYPH_TEXT).sort(), Object.keys(GLYPHS).sort(), "the typefaces the image writes in are the ones with outlines");
  for (const [name, text] of Object.entries(GLYPH_TEXT)) {
    const face = GLYPHS[name as keyof typeof GLYPHS];
    for (const ch of new Set(text + ASCII)) assert.ok(face.glyphs[ch] !== undefined, `${name} has ${JSON.stringify(ch)}: run scripts/card-glyphs.ts`);
  }
  // The amber line of any day: digits and the hyphen are ASCII.
  for (const ch of overLine(day("2026-08-01"))) assert.ok(GLYPHS.bold.glyphs[ch] !== undefined, `bold has ${ch}`);
});

test("the colours are design/tokens.json's", () => {
  const tokens = JSON.parse(readFileSync(join(WORKER_DIR, "..", "design", "tokens.json"), "utf8")) as Record<string, string>;
  for (const [name, value] of Object.entries(TOKENS)) assert.equal(value.toUpperCase(), tokens[name]?.toUpperCase(), name);
});

test("the two examples in design/screens/ are the drawing's: run scripts/card-image-screens.ts after it changes", async () => {
  for (const [file, image] of Object.entries(CARD_IMAGE_SCREENS)) {
    const kept = readPng(new Uint8Array(readFileSync(screenPath(file))));
    assertSameBytes(readPng(await cardImagePng(image)).rgb, kept.rgb, `design/screens/${file}`);
  }
});

test("the card's place on the image is where docs/api/card-proof/face-preview.md tells the devices it is", () => {
  const doc = readFileSync(join(WORKER_DIR, "..", "docs", "api", "card-proof", "face-preview.md"), "utf8").replace(/\s+/g, " ");
  const places = [...doc.matchAll(/(?:The card|it) is at (\d+), (\d+), (\d+) by (\d+)(?: pixels)?, its corners rounded by (\d+)/g)].map((m) => m.slice(1).map(Number));
  const placeOf = (over: CardImage["over"]): number[] => {
    const { x0, y0, W } = cardBox(over);
    const H = W * (CARD_VIEW.height / CARD_VIEW.width);
    const [left, top] = [Math.round(x0), Math.round(y0)];
    return [left, top, Math.round(x0 + W) - left, Math.round(y0 + H) - top, Math.round((W * CARD.radius) / 100)];
  };
  assert.deepEqual(places, [placeOf("none"), placeOf("three-months")]);
});
