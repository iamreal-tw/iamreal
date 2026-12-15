// A card whose face is a picture (src/pages/proof-card.ts, PictureFace): the
// card on the page, the link preview's image (src/pages/card-image.ts), and
// the check of the words' contrast on the picture (src/face-check.ts). The
// pictures are drawn here. What the Worker sends, and the list of faces, is
// test/faces.test.ts.
import contract from "../../design/face-contract.json" with { type: "json" };
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parseDay } from "iamreal-protocol/date.ts";
import { CHECK_ACCOUNTS, CONTRAST_LEAST, WORD_BLOCKS, contrastShown, contrastsOf, faceContrast, leastOf, tooFaint } from "../src/face-check.ts";
import { type CardImage, DRAWING, REVERSED_MARK, TOKENS, type WordBlock, drawCardImage, layCardWords } from "../src/pages/card-image.ts";
import { smallOf } from "../src/face-copies.ts";
import { faceSmallPath } from "../src/face-list.ts";
import { CARD_VIEW, ISLAND_FACE, type PictureFace, cardFace, facePicturePath, islandDots, proofCard } from "../src/pages/proof-card.ts";
import type { Shade } from "../src/face-shade.ts";
import { faceCredit } from "../src/pages/face-credit.tsx";
import { fromReact } from "../src/pages/react.ts";
import { listProblem } from "../src/admin/faces-page.ts";
import { block } from "./copy.ts";
import { Canvas, type Colour, type Outline, type Pixels, roundedRect } from "../src/raster.ts";
import { WORKER_DIR } from "./build.ts";
import { readPng } from "./png.ts";
import { assertSameBytes } from "./same-bytes.ts";

const SHA = "ab".repeat(32);
const face = (ink: "dark" | "light", shade: Shade): PictureFace => ({ name: "test-face", ink, sha256: SHA, shade, listed: { name: "測試的卡面", credit: "島民證明", designer: "official" } });
const hexOf = (c: Colour): string => `#${Buffer.from(c).toString("hex").toUpperCase()}`;

/** A picture in the card's proportions: a field, and whatever `draw` lays on it (in a box 856 by 540, the card's own units). */
function picture(field: Colour, draw: (canvas: Canvas) => void = () => {}): Pixels {
  const canvas = new Canvas(856, 540, field);
  draw(canvas);
  return canvas;
}

const DARK_FIELD: Colour = [24, 40, 56];
const LIGHT_FIELD: Colour = [236, 240, 232];
/** The lightest grey on which white words with no shade come to CONTRAST_LEAST: 3.03 on it, 2.995 on the next. */
const GREY_AT_LEAST = 148;
const WORDS = { account: "alice", checkedOn: parseDay("2026-11-06")!, ordinal: 128 };
const image = (f: PictureFace, p: Pixels, over: CardImage["over"] = "none"): CardImage => ({ words: WORDS, face: f, over, picture: p });

const pixel = (c: Canvas, x: number, y: number): string => hexOf([c.rgb[(y * c.width + x) * 3]!, c.rgb[(y * c.width + x) * 3 + 1]!, c.rgb[(y * c.width + x) * 3 + 2]!]);
function count(c: Canvas, hex: string): number {
  const want = Buffer.from(hex.slice(1), "hex");
  let n = 0;
  for (let i = 0; i < c.rgb.length; i += 3) if (c.rgb[i] === want[0] && c.rgb[i + 1] === want[1] && c.rgb[i + 2] === want[2]) n++;
  return n;
}

test("the card of a picture has the picture from this site as its face, the shade if it is of white words and has it, and the same words in the same places as the default card", () => {
  const strip = (html: string): string => html.replace(/<svg class="face".*?<\/svg>\n|<img class="face"[^>]*>\n(<div class="shade[^"]*"><\/div>\n)?/s, "").replace(/class="proof-card [^"]*"/, "");
  const usual = proofCard(WORDS, { heading: "h1" }).text;
  // A face of ink words has no shade, whatever its setting says (#881).
  for (const shade of ["none", "light", "standard", "deep"] as const) for (const ink of ["light", "dark"] as const) {
    const card = proofCard(WORDS, { face: face(ink, shade), heading: "h1" }).text;
    const css = shade === "standard" ? "shade" : `shade shade-${shade}`;
    assert.match(card, new RegExp(`^<div class="proof-card face-picture ink-${ink}">\n<img class="face" src="/face-img/${SHA}\\.png" alt="">\n${shade !== "none" && ink === "light" ? `<div class="${css}"></div>\n` : ""}<h1`));
    assert.equal(strip(card), strip(usual), "everything but the face is the default card's");
    assert.ok(!card.includes("test-face"), "the face's code is no class of the page");
  }
  assert.equal(facePicturePath(SHA), `/face-img/${SHA}.png`);
  // A card far down a page: its picture is asked for when it is about to be seen, and nothing else is different.
  assert.equal(proofCard(WORDS, { face: face("light", "standard"), lazy: true }).text, proofCard(WORDS, { face: face("light", "standard") }).text.replace('<img class="face" ', '<img class="face" loading="lazy" '));
});

test("a small card with no words shows the part of the face where its subject is, from this site, with no shade", async () => {
  assert.equal(cardFace(face("light", "standard")).text, `<div class="proof-card face-picture ink-light face-only" aria-hidden="true">\n<img class="face" loading="lazy" src="/face-img/${SHA}.small.png" alt="">\n</div>`);
  assert.equal(faceSmallPath(SHA), `/face-img/${SHA}.small.png`);
  // The part is in the card's proportions, inside the card, right of its middle, between the words at the top right and the line of a long account.
  const { x, y, width, height } = contract.smallCard.cropUnits;
  assert.ok(Math.abs(width / height - CARD_VIEW.width / CARD_VIEW.height) < 0.002);
  assert.equal(x + width, CARD_VIEW.width, "to the card's right edge");
  const { lines } = layCardWords({ ...WORDS, account: CHECK_ACCOUNTS[1]! }, 0, 0, CARD_VIEW.width);
  const signed = lines.find((l) => l.text.endsWith("簽署"))!;
  const account = lines.find((l) => l.text === `@${CHECK_ACCOUNTS[1]}`)!;
  assert.ok(signed.baseline < y, "under the two lines at the top right");
  assert.ok(y + height < account.baseline - account.size * 0.7, "above a long account");
  // The whole island of the face this site draws is in it: its dots, whole.
  for (const dot of islandDots()) assert.ok(dot.x - CARD_VIEW.dot >= x && dot.x + CARD_VIEW.dot <= x + width && dot.y - CARD_VIEW.dot >= y && dot.y + CARD_VIEW.dot <= y + height, `${dot.x}, ${dot.y}`);
  // The picture of the part: what is in it and nothing of the rest, from edge to edge.
  const red: Colour = [200, 30, 30];
  const marked = picture(DARK_FIELD, (c) => c.fill([roundedRect(x, y, width, height, 0)], red));
  const small = readPng(await smallOf(marked));
  assert.deepEqual([small.width, small.height], [contract.smallCard.widthPx, Math.round(contract.smallCard.widthPx * height / width)]);
  const colourAt = (image: typeof small, px: number, py: number): string => {
    const at = (py * image.width + px) * 3;
    return hexOf([image.rgb[at]!, image.rgb[at + 1]!, image.rgb[at + 2]!]);
  };
  for (const py of [2, small.height - 3]) for (const px of [2, small.width - 3]) {
    assert.equal(colourAt(small, px, py), hexOf(red), `${px}, ${py}`);
  }
  const crop = "0-0-150";
  const custom = readPng(await smallOf(marked, crop));
  assert.equal(colourAt(custom, 220, 139), hexOf(DARK_FIELD));
  const adjusted = { ...face("light", "standard"), crop };
  assert.ok(cardFace(adjusted).text.includes(`/face-img/${SHA}.small.0-0-150.png`));
  assert.equal(cardFace(adjusted, { whole: true }).text, cardFace(face("light", "standard"), { whole: true }).text);
  // A spot at the middle of its right edge is at the middle of the small picture's.
  const spotted = readPng(await smallOf(picture(DARK_FIELD, (c) => c.fill([roundedRect(x + width - 10, y + height / 2 - 5, 10, 10, 0)], red))));
  assert.equal(colourAt(spotted, spotted.width - 4, Math.floor(spotted.height / 2)), hexOf(red));
});

test("the line that credits a face links to its page and the designer’s page, with escaped names", async () => {
  const credited = async (name: string, credit: string, designer: string | null): Promise<string> =>
    (await fromReact(faceCredit({ ...face("light", "standard"), listed: { name, credit, designer } }))).text;
  const [copy] = block("proof-page.md", "1. ", 3);
  const line = (name: string, credit: string): string => `<p class="face-credit">${copy!.replace("台灣黑熊", `<a href="/faces/test-face">${name}</a>`).replace("島民證明", credit)}</p>`;
  assert.equal(faceCredit(ISLAND_FACE), null);
  assert.equal(await credited("<b>台灣黑熊</b>", "某某 & 某某", "ds-7k2q9fm4"), line("&lt;b&gt;台灣黑熊&lt;/b&gt;", '<a href="/designers/ds-7k2q9fm4">某某 &amp; 某某</a>'));
  assert.equal(await credited("台灣黑熊", "島民證明", "official"), line("台灣黑熊", '<a href="/designers/official">島民證明</a>'));
  assert.equal(await credited("台灣黑熊", "某某 & 某某", null), line("台灣黑熊", "某某 &amp; 某某"));
});

test("the link preview draws the same words and the same mark in the same places on a picture as on the default face", () => {
  const shapes = (i: CardImage): [WordBlock, readonly Outline[]][] => {
    const seen: [WordBlock, readonly Outline[]][] = [];
    drawCardImage(i, { drawn: (block, outlines) => seen.push([block, outlines]) });
    return seen;
  };
  const usual = shapes({ words: WORDS, face: ISLAND_FACE, over: "none" });
  assert.deepEqual([...new Set(usual.map(([block]) => block))].sort(), [...WORD_BLOCKS].sort(), "every block of the card's words is told");
  assert.deepEqual(shapes(image(face("light", "standard"), picture(DARK_FIELD))), usual);
  assert.deepEqual(shapes(image(face("dark", "none"), picture(LIGHT_FIELD))), usual);
});

test("the link preview of a picture: the picture in the card's rounded corners, the shade where the words are and none at the right, the words and the mark in the face's colours", () => {
  const dark = picture(DARK_FIELD);
  // The card is 884.6 wide and 558 high in the middle of the image: from (157.7, 36).
  const [left, top, right, bottom] = [158, 36, 1042, 594];
  const plain = drawCardImage(image(face("light", "none"), dark), { words: false });
  assert.equal(pixel(plain, 600, 300), hexOf(DARK_FIELD), "the picture, as it is");
  assert.equal(pixel(plain, left + 30, bottom - 30), hexOf(DARK_FIELD), "no shade on a face that has none");
  assert.equal(pixel(plain, 5, 5), TOKENS["--bg"]);
  assert.notEqual(pixel(plain, left + 2, top + 2), hexOf(DARK_FIELD), "the corner is cut round");
  // The shade under white words: darker at the bottom left and along the top, nothing at the right of the middle.
  const shaded = drawCardImage(image(face("light", "standard"), dark), { words: false });
  const luma = (c: Canvas, x: number, y: number): number => c.rgb[(y * c.width + x) * 3]! + c.rgb[(y * c.width + x) * 3 + 1]! + c.rgb[(y * c.width + x) * 3 + 2]!;
  assert.ok(luma(shaded, left + 30, bottom - 30) < luma(plain, left + 30, bottom - 30), "darker at the bottom left");
  assert.ok(luma(shaded, 600, top + 20) < luma(plain, 600, top + 20), "darker along the top");
  assert.equal(pixel(shaded, right - 40, 380), hexOf(DARK_FIELD), "none at the right, under the top");
  // Nothing under ink words, whatever the face's setting says (#881): the picture as it is.
  const light = picture(LIGHT_FIELD);
  const inkWithoutShade = drawCardImage(image(face("dark", "none"), light), { words: false }).rgb;
  for (const shade of ["light", "standard", "deep"] as const) {
    assertSameBytes(drawCardImage(image(face("dark", shade), light), { words: false }).rgb, inkWithoutShade, shade);
  }
  // The words: white on a face of white words, with the mark of REVERSED_MARK; ink on one of ink words, with the page's mark.
  const written = drawCardImage(image(face("light", "standard"), dark));
  assert.ok(count(written, TOKENS["--bg"]) - count(shaded, TOKENS["--bg"]) > 1000, "white words");
  assert.ok(count(written, REVERSED_MARK.card) > 100 && count(written, REVERSED_MARK.island) > 20, "the mark of a face of white words");
  assert.equal(count(written, TOKENS["--you"]), 0);
  const inked = drawCardImage(image(face("dark", "standard"), light));
  assert.ok(count(inked, TOKENS["--ink"]) > 1000 && count(inked, TOKENS["--you"]) > 100, "ink words and the page's mark");
  // More than three months: the amber line under a smaller card, as on the default face.
  assert.ok(count(drawCardImage(image(face("light", "standard"), dark, "three-months")), TOKENS["--stale"]) > 100);
  assert.throws(() => drawCardImage({ words: WORDS, face: face("light", "standard"), over: "none" }), /was not read/, "a picture face with no picture is not drawn as another");
});

test("the four shade levels darken the same areas of the preview by increasing amounts", () => {
  const drawn = (shade: PictureFace["shade"]) => drawCardImage(image(face("light", shade), picture(LIGHT_FIELD)), { words: false });
  const previews = (["none", "light", "standard", "deep"] as const).map(drawn);
  for (const [x, y] of [[188, 564], [600, 56]] as const) {
    const colours = previews.map((preview) => pixel(preview, x, y));
    assert.deepEqual(colours, [...new Set(colours)].sort().reverse());
  }
  for (const preview of previews) assert.equal(pixel(preview, 1002, 380), hexOf(LIGHT_FIELD));
});

test("the pixels of two cards of a picture are the ones they were: a change of the drawing raises DRAWING", () => {
  const spotted = picture(DARK_FIELD, (c) => c.fill([roundedRect(520, 120, 260, 300, 40)], [200, 120, 60]));
  const pixels = (i: CardImage): string => createHash("sha256").update(drawCardImage(i).rgb).digest("hex");
  assert.deepEqual(
    { light: pixels(image(face("light", "standard"), spotted)), dark: pixels(image(face("dark", "none"), picture(LIGHT_FIELD), "three-months")) },
    { light: "05b391330546888b0eaf6cfb167b976bf0e2e322921374ed08735cb82f877139", dark: "e38af7b23cf9e1cd817e2bc4ef388f3aade1d5eb68714f3c074fd8b1bdd60bcc" },
    `the drawing changed: raise DRAWING (now ${DRAWING}) in src/pages/card-image.ts, then write these here`,
  );
});

test("the contrast of the words on a face: every block is measured with a short account and one of 30 characters, and a block under CONTRAST_LEAST is found", () => {
  assert.equal(CONTRAST_LEAST, 3);
  assert.deepEqual(CHECK_ACCOUNTS.map((a) => a.length), [5, 30]);
  const blocks = (f: PictureFace, p: Pixels): string[] => tooFaint(faceContrast(f, p)).map((c) => c.block);
  const all = faceContrast(face("light", "standard"), picture(DARK_FIELD));
  assert.deepEqual(all.map((c) => c.block), WORD_BLOCKS);
  assert.ok(all.every((c) => c.contrast >= 10), "white on a dark field under the shade");
  assert.deepEqual(blocks(face("light", "none"), picture(DARK_FIELD)), []);
  assert.deepEqual(blocks(face("dark", "none"), picture(LIGHT_FIELD)), []);
  assert.deepEqual(blocks(face("light", "none"), picture(LIGHT_FIELD)), WORD_BLOCKS, "white words on a light picture: every block");
  assert.deepEqual(blocks(face("dark", "none"), picture(DARK_FIELD)), WORD_BLOCKS, "ink words on a dark picture: every block");
  // A light patch under one block only: that block, and no other.
  const patch = (x: number, y: number, w: number, h: number): Pixels => picture(DARK_FIELD, (c) => c.fill([roundedRect(x, y, w, h, 0)], [255, 255, 255]));
  assert.deepEqual(blocks(face("light", "none"), patch(0, 440, 856, 100)), ["account"], "along the bottom, where the account is");
  assert.deepEqual(blocks(face("light", "none"), patch(600, 0, 256, 70)), ["ordinal"], "at the top right, where the ordinal is");
  assert.deepEqual(blocks(face("light", "none"), patch(0, 0, 90, 110)), ["mark"], "at the top left, where the mark is");
  // What a short account does not reach, the one of 30 characters does: a patch at the bottom right.
  const far = tooFaint(faceContrast(face("light", "none"), patch(560, 440, 296, 100)));
  assert.deepEqual(far.map((c) => [c.block, c.account]), [["account", CHECK_ACCOUNTS[1]]]);
  // Each account's own card, as the designers' studio shows them: on the short one every block can be read.
  const each = contrastsOf(face("light", "none"), patch(560, 440, 296, 100));
  assert.deepEqual(each.map((c) => [c.account, c.block]), CHECK_ACCOUNTS.flatMap((account) => WORD_BLOCKS.map((block) => [account, block])));
  assert.deepEqual(tooFaint(each), far);
  assert.deepEqual(leastOf(each), faceContrast(face("light", "none"), patch(560, 440, 296, 100)));
  // The shade is part of what is measured: a mid-grey picture fails with white words, and passes under their shade at the bottom left.
  const grey = picture([150, 150, 150]);
  assert.ok(blocks(face("light", "none"), grey).includes("say"));
  assert.ok(!blocks(face("light", "standard"), grey).includes("say"));
  // Ink words have no shade, so the setting changes nothing of what is measured (#881).
  assert.deepEqual(faceContrast(face("dark", "standard"), grey), faceContrast(face("dark", "none"), grey));
});

test("face contrast needs complete readings before taking the minimum for each block", t => {
  t.mock.method(Canvas.prototype, "under", (_outlines: Outline[], see: (r: number, g: number, b: number, amount: number) => void) => {
    see(NaN, 0, 0, 1);
  });
  assert.throws(() => faceContrast(face("light", "none"), picture(DARK_FIELD)), /incomplete contrast/);
});

test("a contrast refusal without readings reports a measurement failure", () => {
  assert.equal(listProblem("contrast"), block("studio-contrast.md", "固定帳號的對比")[9]);
});

test("non-finite readings never meet the contrast threshold", () => {
  const invalid = [NaN, Infinity, -Infinity].map(contrast => ({ block: "mark" as const, account: CHECK_ACCOUNTS[0], contrast }));
  assert.deepEqual(tooFaint(invalid), invalid);
});

test("the least contrast is 3: a block at 2.99 is too faint and one at 3 is not, and a picture one step lighter than the lightest that passes is found by the block and what was measured (#922)", () => {
  const at = (contrast: number): { block: WordBlock; account: string; contrast: number } => ({ block: "signed", account: CHECK_ACCOUNTS[0], contrast });
  assert.deepEqual(tooFaint([at(2.99), at(3), at(3.01)]).map((c) => c.contrast), [2.99]);
  // What a page writes of a measured contrast is cut, not rounded up to the 3 it did not come to.
  assert.deepEqual([2.996, 3, 3.019, 4.5].map(contrastShown), ["2.99", "3.00", "3.01", "4.50"]);
  // White words with no shade on a field of one grey: every character has the same contrast, so the five blocks of
  // words do. The mark's island is not quite white (REVERSED_MARK), so it is under 3 on both greys and is left out here.
  const words = WORD_BLOCKS.filter((b) => b !== "mark");
  const onGrey = (v: number) => faceContrast(face("light", "none"), picture([v, v, v])).filter((c) => c.block !== "mark");
  const [passes, fails] = [onGrey(GREY_AT_LEAST), onGrey(GREY_AT_LEAST + 1)];
  assert.ok(passes.every((c) => c.contrast >= 3 && c.contrast < 3.05), `the lightest grey that passes: ${passes.map((c) => c.contrast.toFixed(3)).join(" ")}`);
  assert.deepEqual(tooFaint(passes), []);
  assert.deepEqual(tooFaint(fails).map((c) => c.block), words);
  assert.ok(fails.every((c) => c.contrast < 3 && c.contrast > 2.99 && (CHECK_ACCOUNTS as readonly string[]).includes(c.account)), `one step lighter: ${fails.map((c) => c.contrast.toFixed(3)).join(" ")}`);
});

test("the stylesheet draws the face contract shade and the light mark from the design tokens", () => {
  const tokens = JSON.parse(readFileSync(join(WORKER_DIR, "..", "design", "tokens.json"), "utf8")) as Record<string, string>;
  const rgb = (hex: string, alpha: number): string => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(" ")} / ${alpha})`;
  const css = readFileSync(join(WORKER_DIR, "site", "pages.css"), "utf8").replace(/\s+/g, " ");
  const { colour, radiusX, radiusY, midStop, endStop, topEnds } = contract.shade.shape;
  for (const [level, preset] of Object.entries(contract.shade.levels)) {
    if (!("low" in preset)) continue;
    const token = level === "standard" ? "--card-shade" : `--card-shade-${level}`;
    const { low, top } = preset;
    assert.ok(css.includes(`${token}: radial-gradient(${radiusX * 100}% ${radiusY * 100}% at 0% 100%, ${rgb(colour, low.first)}, ${rgb(colour, low.middle)} ${midStop * 100}%, ${rgb(colour, 0)} ${endStop * 100}%), linear-gradient(180deg, ${rgb(colour, top)}, ${rgb(colour, 0)} ${topEnds * 100}%);`), token);
  }
  assert.deepEqual([tokens["--mark-light-card"], tokens["--mark-light-chip"], tokens["--mark-light-island"]], [REVERSED_MARK.card, REVERSED_MARK.chip, REVERSED_MARK.island]);
  assert.equal(REVERSED_MARK.around, REVERSED_MARK.chip, "the line around the island is the chip's colour");
  for (const rule of [
    ".proof-card .shade { position: absolute; inset: 0; background: var(--card-shade); }",
    ".proof-card .shade-light { background: var(--card-shade-light); }",
    ".proof-card .shade-deep { background: var(--card-shade-deep); }",
    ".proof-card.ink-light .logo-card-body { fill: var(--mark-light-card); }",
    ".proof-card.ink-light .logo-chip { fill: var(--mark-light-chip); }",
    ".proof-card.ink-light .logo-island-body { fill: var(--mark-light-island); stroke: var(--mark-light-chip); }",
  ]) assert.ok(css.includes(rule), rule);
});
