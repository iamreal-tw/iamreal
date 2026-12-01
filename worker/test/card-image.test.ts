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
import { type CardImage, DRAWING, GLYPH_TEXT, IMAGE_HEIGHT, IMAGE_WIDTH, TOKENS, cardImageAlt, cardImagePath, cardImagePng, cardImageVersion, overLine } from "../src/pages/card-image.ts";
import { ISLAND_FACE } from "../src/pages/proof-card.ts";
import { WORKER_DIR } from "./build.ts";
import { cardImageAltCopy, cardImageOverLine } from "./copy.ts";
import { readPng } from "./png.ts";

const day = (s: string): number => parseDay(s)!;

/** The copy's example: @alice, last checked 2026-11-06, the 128th card. */
const ALICE: CardImage = { words: { account: "alice", checkedOn: day("2026-11-06"), ordinal: 128 }, face: ISLAND_FACE, over: "none" };
/** A long account in two lines, an ordinal with a comma, more than three months. */
const LONG: CardImage = { words: { account: "carol.tw_with_thirty_letters_", checkedOn: day("2026-08-01"), ordinal: 1284 }, face: ISLAND_FACE, over: "three-months" };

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
    cardImageAltCopy().replace("@alice", "@carol.tw_with_thirty_letters_").replaceAll("2026-11-06", "2026-08-01").replace("第 128 張", "第 1,284 張") + `${cardImageOverLine()}。`,
    "more than three months: the amber line after the card's words",
  );
});

test("the image is a 1200 by 630 PNG: white around the card, the card's teal field and dots, ink words; the amber line only with more than three months", async () => {
  const alice = readPng(await cardImagePng(ALICE));
  assert.deepEqual([alice.width, alice.height], [IMAGE_WIDTH, IMAGE_HEIGHT]);
  assert.deepEqual([IMAGE_WIDTH, IMAGE_HEIGHT], [1200, 630]);
  for (const [x, y] of [[5, 5], [1194, 5], [5, 624], [1194, 624], [600, 5], [600, 624]] as const) assert.equal(pixel(alice, x, y), TOKENS["--bg"], `(${x}, ${y}) is outside the card`);
  // Inside the card's frame near its top right, above the island: the field.
  assert.equal(pixel(alice, 600, 60), TOKENS["--proof-soft"]);
  for (const name of ["--proof-soft", "--proof", "--ink"] as const) assert.ok(count(alice, TOKENS[name]) > 1000, `many pixels of ${name}`);
  for (const name of ["--stale", "--stale-soft", "--stale-line"] as const) assert.equal(count(alice, TOKENS[name]), 0, `no ${name} within three months`);
  const long = readPng(await cardImagePng(LONG));
  for (const name of ["--stale", "--stale-soft", "--stale-line"] as const) assert.ok(count(long, TOKENS[name]) > 100, `${name} with more than three months`);
});

test("the pixels of two cards are the ones they were: a change of the drawing raises DRAWING", async () => {
  // The SHA-256 of the pixels, not of the PNG: another zlib may compress the same pixels to other bytes.
  const pixels = async (image: CardImage): Promise<string> => createHash("sha256").update(readPng(await cardImagePng(image)).rgb).digest("hex");
  const kept = { alice: await pixels(ALICE), long: await pixels(LONG) };
  assert.deepEqual(kept, { alice: "80d58ecb34b01b76576fc00c7623046b43b0db0ccd0bb9ff69d4ddd368d051fd", long: "26e9133dedb55e7970d3cec7fd7f43a1bd0bc99c9685f70911f472ad85c468b5" }, `the drawing changed: raise DRAWING (now ${DRAWING}) in src/pages/card-image.ts, then write these here`);
});

test("every character the image can draw has its outline: the card's words, the amber line and the printable ASCII in each typeface", () => {
  for (const [name, text] of Object.entries(GLYPH_TEXT)) {
    const face = GLYPHS[name as keyof typeof GLYPHS];
    for (const ch of new Set(text + ASCII)) assert.ok(face.glyphs[ch] !== undefined, `${name} has ${JSON.stringify(ch)}: run scripts/card-glyphs.ts`);
  }
  // The amber line of any day: digits and the hyphen are ASCII.
  for (const ch of overLine(day("2026-08-01"))) assert.ok(GLYPHS.regular.glyphs[ch] !== undefined, `regular has ${ch}`);
});

test("the colours are design/tokens.json's", () => {
  const tokens = JSON.parse(readFileSync(join(WORKER_DIR, "..", "design", "tokens.json"), "utf8")) as Record<string, string>;
  for (const [name, value] of Object.entries(TOKENS)) assert.equal(value.toUpperCase(), tokens[name]?.toUpperCase(), name);
});

test("the two examples in design/screens/ are the drawing's: run scripts/card-image-screens.ts after it changes", async () => {
  for (const [file, image] of Object.entries(CARD_IMAGE_SCREENS)) {
    const kept = readPng(new Uint8Array(readFileSync(screenPath(file))));
    assert.ok(kept.rgb.equals(readPng(await cardImagePng(image)).rgb), `design/screens/${file}`);
  }
});
