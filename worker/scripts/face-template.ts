// Writes the template for a face's artist into design/face-template/
// (design/DESIGN.md, 島民證明卡; the page for artists is
// design/face-template/README.md): a layered PSD, an SVG, and four PNGs to
// lay over a drawing, all 2022 by 1276 pixels, the card at 600 dpi. The
// mark and the words are where the link preview draws them
// (src/pages/card-image.ts, layCardWords), in the same outlines; the
// gradient behind white words and the reversed mark of a face with white
// words are #687's (定了的, 13 and 14); ink words have no gradient (#881). Run it by hand after the card's
// layout changes:
//
//   node --experimental-strip-types scripts/face-template.ts
//
// test/face-template.test.ts checks that the files are what this writes.
import contract from "../../design/face-contract.json" with { type: "json" };
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseDay } from "iamreal-protocol/date.ts";
import { CARD, type CardWordsLayout, type MarkColours, type PlacedLine, REVERSED_MARK, TOKENS, glyph, layCardWords, lineOutlines, markShapes } from "../src/pages/card-image.ts";
import { ISLAND_PATH, LOGO_DRAWING } from "../src/pages/layout.ts";
import { SMALL_PART } from "../src/face-list.ts";
import { DEFAULT_SHADE, SHADE_LEVELS, SHADE_SHAPE } from "../src/face-shade.ts";
import { CARD_VIEW, type CardWords } from "../src/pages/proof-card.ts";
import { type Colour, Layer, type Outline, type Point, colour, layerPng, roundedRect } from "../src/raster.ts";
import { type PsdGroup, type PsdLayer, psd } from "./psd.ts";

export const TEMPLATE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "design", "face-template");

/** The resolution the template is drawn at. */
export const DPI = 600;
/** The template's canvas is the size a designer submits. */
export const { widthPx: WIDTH, heightPx: HEIGHT } = contract.submission;
/** The card's corners, in hundredths of its width (pages.css, --radius-card). */
const RADIUS = CARD.radius;

/** The two accounts the words are shown with: a short one, and one of 30 characters, the longest Threads allows. */
export const ACCOUNTS = { short: "alice", long: "carol.tw_with_thirty_letters__" } as const;
/** The rest of the card's words, as an example. */
export const ORDINAL = 1284;
export const CHECKED_ON = parseDay("2026-12-01")!;

type Ink = "ink" | "white";

/** Each colour of words: the words' colour and the mark's (#687, 定了的, 14). */
const INKS: Record<Ink, { words: Colour; mark: MarkColours }> = {
  ink: {
    words: colour(TOKENS["--ink"]),
    mark: { card: colour(TOKENS["--you"]), chip: colour(TOKENS["--bg"]), island: colour(TOKENS["--ink"]), around: colour(TOKENS["--bg"]) },
  },
  white: {
    words: colour(TOKENS["--bg"]),
    mark: { card: colour(REVERSED_MARK.card), chip: colour(REVERSED_MARK.chip), island: colour(REVERSED_MARK.island), around: colour(REVERSED_MARK.around) },
  },
};

/**
 * The default gradient behind white words (ink words have
 * none), as CSS draws it on a card W by H:
 * radial-gradient(130% 105% at 0% 100%, a, b 40%, transparent 74%) over
 * linear-gradient(180deg, c, transparent 30%), all one colour.
 */
const gradient = SHADE_LEVELS[DEFAULT_SHADE];
const { radiusX, radiusY, midStop, endStop, topEnds } = SHADE_SHAPE;

function gradientOpacity(): (x: number, y: number) => number {
  if (!("low" in gradient)) return () => 0;
  const { low: { first, middle }, top } = gradient;
  const [rx, ry] = [radiusX * WIDTH, radiusY * HEIGHT];
  return (x, y) => {
    const t = Math.hypot(x / rx, (y - HEIGHT) / ry);
    const a = t <= midStop ? first + ((middle - first) * t) / midStop : t < endStop ? middle * (1 - (t - midStop) / (endStop - midStop)) : 0;
    const v = y / HEIGHT;
    const b = v < topEnds ? top * (1 - v / topEnds) : 0;
    return a + b * (1 - a);
  };
}

const words = (account: string): CardWords => ({ account, checkedOn: CHECKED_ON, ordinal: ORDINAL });
const layout = (account: string): CardWordsLayout => layCardWords(words(account), 0, 0, WIDTH);

/** What the rounded corners cut away: the whole template, with the card's rounded rectangle taken out. */
function cornerOutlines(): Outline[] {
  const card = roundedRect(0, 0, WIDTH, HEIGHT, (RADIUS * WIDTH) / 100);
  return [[{ x: 0, y: 0 }, { x: WIDTH, y: 0 }, { x: WIDTH, y: HEIGHT }, { x: 0, y: HEIGHT }], [...card].reverse()];
}

/** The colour of what the corners cut away: the page's white. */
const CORNER: Colour = colour(TOKENS["--bg"]);

/** The part of a face a small card with no words shows (src/face-list.ts, SMALL_PART), in the template's pixels. */
export const SMALL_BOX = { x: (SMALL_PART.x / CARD_VIEW.width) * WIDTH, y: (SMALL_PART.y / CARD_VIEW.height) * HEIGHT, width: (SMALL_PART.width / CARD_VIEW.width) * WIDTH, height: (SMALL_PART.height / CARD_VIEW.height) * HEIGHT } as const;
/** The line that marks it, inside it: in the raspberry no word of the card has. */
const SMALL_LINE = { width: 5, colour: colour(TOKENS["--you"]) } as const;

/** Draws one part of the template onto a layer. */
type Draw = (layer: Layer) => void;

const drawWords =
  (ink: Ink, account: string): Draw =>
  (layer) => {
    const { mark, lines } = layout(account);
    for (const shape of markShapes(mark.x, mark.y, mark.size, INKS[ink].mark)) layer.fill(shape.outlines, shape.colour);
    for (const line of lines) layer.fill(lineOutlines(line), INKS[ink].words);
  };
const drawGradient: Draw = (layer) => layer.paint(colour(SHADE_SHAPE.colour), gradientOpacity());
const drawCorners: Draw = (layer) => layer.fill(cornerOutlines(), CORNER);
const drawSmall: Draw = (layer) => {
  const { x, y, width, height } = SMALL_BOX;
  const w = SMALL_LINE.width;
  layer.fill([roundedRect(x, y, width, height, 0), [...roundedRect(x + w, y + w, width - 2 * w, height - 2 * w, 0)].reverse()], SMALL_LINE.colour);
};

/** Frame the area each text block occupies across both example accounts. */
const drawTextBounds: Draw = (layer) => {
  const blocks = new Map<PlacedLine["block"], Point[]>();
  for (const account of Object.values(ACCOUNTS)) {
    for (const line of layout(account).lines) {
      const points = blocks.get(line.block) ?? [];
      for (const outline of lineOutlines(line)) points.push(...outline);
      blocks.set(line.block, points);
    }
  }
  const padding = 4;
  const stroke = 3;
  for (const points of blocks.values()) {
    const xs = points.map(({ x }) => x);
    const ys = points.map(({ y }) => y);
    const x = Math.floor(Math.min(...xs)) - padding;
    const y = Math.floor(Math.min(...ys)) - padding;
    const width = Math.ceil(Math.max(...xs)) + padding - x;
    const height = Math.ceil(Math.max(...ys)) + padding - y;
    layer.fill([
      roundedRect(x, y, width, height, 0),
      [...roundedRect(x + stroke, y + stroke, width - 2 * stroke, height - 2 * stroke, 0)].reverse(),
    ], SMALL_LINE.colour);
  }
};

/** The layers' names, as the artist's tool lists them. */
export const NAMES = {
  guide: "示意",
  textBounds: "文字佔用範圍",
  small: "留言小卡預設取景",
  corners: "圓角範圍",
  words: { ink: { short: "墨色字・短帳號", long: "墨色字・長帳號" }, white: { short: "白字・短帳號", long: "白字・長帳號" } },
  gradient: "白字漸層",
  artwork: "創作",
  draw: "底圖",
} as const;

/** One layer of the group of guides: its name, its id in the SVG, whether it is shown when the file is opened, how it is drawn. */
interface Guide {
  readonly name: string;
  readonly id: string;
  readonly visible: boolean;
  readonly draw: Draw;
  readonly svg: () => string;
}

/** The guides, the topmost first: the part a small card shows; the corners; the words, each colour with each account; the gradient behind white words. Shown at first: ink words with the short account. */
function guides(): Guide[] {
  const out: Guide[] = [
    { name: NAMES.small, id: "small-card", visible: true, draw: drawSmall, svg: svgSmall },
    { name: NAMES.corners, id: "corners", visible: true, draw: drawCorners, svg: svgCorners },
  ];
  for (const ink of ["ink", "white"] as const) {
    for (const length of ["short", "long"] as const) {
      out.push({ name: NAMES.words[ink][length], id: `words-${ink}-${length}`, visible: ink === "ink" && length === "short", draw: drawWords(ink, ACCOUNTS[length]), svg: () => svgWords(ink, ACCOUNTS[length]) });
    }
  }
  out.push({ name: NAMES.gradient, id: "gradient-white", visible: false, draw: drawGradient, svg: svgGradient });
  return out;
}

/** A number in the SVG: at most three places. */
const n = (v: number): string => String(Math.round(v * 1000) / 1000);
/** A glyph's scale in the SVG: six places, as it multiplies a font's units (a thousand an em) into pixels. */
const n6 = (v: number): string => String(Math.round(v * 1e6) / 1e6);
const hex = (c: Colour): string => `#${c.map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
const escape = (s: string): string => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");

function svgCorners(): string {
  const r = n((RADIUS * WIDTH) / 100);
  return `<path fill="${hex(CORNER)}" fill-rule="evenodd" d="M0 0H${WIDTH}V${HEIGHT}H0Z M${r} 0H${n(WIDTH - Number(r))}A${r} ${r} 0 0 1 ${WIDTH} ${r}V${n(HEIGHT - Number(r))}A${r} ${r} 0 0 1 ${n(WIDTH - Number(r))} ${HEIGHT}H${r}A${r} ${r} 0 0 1 0 ${n(HEIGHT - Number(r))}V${r}A${r} ${r} 0 0 1 ${r} 0Z"/>`;
}

function svgSmall(): string {
  const { x, y, width, height } = SMALL_BOX;
  const w = SMALL_LINE.width;
  return `<rect x="${n(x + w / 2)}" y="${n(y + w / 2)}" width="${n(width - w)}" height="${n(height - w)}" fill="none" stroke="${hex(SMALL_LINE.colour)}" stroke-width="${w}"/>`;
}

function svgWords(ink: Ink, account: string): string {
  const { mark, lines } = layout(account);
  const { view, turn, card, chip, island } = LOGO_DRAWING;
  const colours = INKS[ink].mark;
  const rect = (r: { x: number; y: number; width: number; height: number; radius: number }, c: Colour): string => `<rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" rx="${r.radius}" fill="${hex(c)}"/>`;
  const islandAt = `translate(${island.x} ${island.y}) scale(${island.scale})`;
  // The island's line drawn first, then the island over it: as paint-order: stroke does, which not every tool reads.
  const markSvg = `<g transform="translate(${n(mark.x)} ${n(mark.y)}) scale(${n(mark.size / view)})"><g transform="rotate(${turn.degrees} ${turn.x} ${turn.y})">${rect(card, colours.card)}${rect(chip, colours.chip)}</g><path d="${ISLAND_PATH}" transform="${islandAt}" fill="none" stroke="${hex(colours.around)}" stroke-width="${island.stroke}" stroke-linejoin="round"/><path d="${ISLAND_PATH}" transform="${islandAt}" fill="${hex(colours.island)}"/></g>`;
  const text = lines
    .map((l) => {
      const scale = l.size / l.typeface.unitsPerEm;
      let pen = l.x;
      const glyphs: string[] = [];
      for (const ch of l.text) {
        const g = glyph(l.typeface, ch);
        if (g.path !== "") glyphs.push(`<path transform="matrix(${n6(scale)} 0 0 ${n6(-scale)} ${n(pen)} ${n(l.baseline)})" d="${g.path}"/>`);
        pen += g.advance * scale + l.tracking * l.size;
      }
      return glyphs.join("");
    })
    .join("");
  return `${markSvg}<g fill="${hex(INKS[ink].words)}">${text}</g>`;
}

function svgGradient(): string {
  if (!("low" in gradient)) return "";
  const { low: { first, middle }, top } = gradient;
  const c = colour(SHADE_SHAPE.colour);
  return `<defs><radialGradient id="radial-white" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(0 ${HEIGHT}) scale(${n(radiusX * WIDTH)} ${n(radiusY * HEIGHT)})"><stop offset="0" stop-color="${hex(c)}" stop-opacity="${first}"/><stop offset="${midStop}" stop-color="${hex(c)}" stop-opacity="${middle}"/><stop offset="${endStop}" stop-color="${hex(c)}" stop-opacity="0"/></radialGradient><linearGradient id="top-white" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${HEIGHT}"><stop offset="0" stop-color="${hex(c)}" stop-opacity="${top}"/><stop offset="${topEnds}" stop-color="${hex(c)}" stop-opacity="0"/></linearGradient></defs><rect width="${WIDTH}" height="${HEIGHT}" fill="url(#top-white)"/><rect width="${WIDTH}" height="${HEIGHT}" fill="url(#radial-white)"/>`;
}

/** A layer of the SVG: a group, named for Illustrator (data-name), Inkscape (its label) and SVG readers (its id). */
const svgLayer = (id: string, name: string, visible: boolean, inner: string): string =>
  `<g id="${id}" data-name="${escape(name)}" inkscape:groupmode="layer" inkscape:label="${escape(name)}"${visible ? "" : ' style="display:none"'}>${inner}</g>`;

function svg(): string {
  const inner = [...guides()]
    .reverse()
    .map((g) => `\n${svgLayer(g.id, g.name, g.visible, g.svg())}`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
<title>島民證明卡面的樣板</title>
${svgLayer("draw", NAMES.draw, true, "")}
${svgLayer("guide", NAMES.guide, true, `${inner}\n`)}
</svg>
`;
}

/** A layer of the template, drawn. */
function drawn(...draws: Draw[]): Layer {
  const layer = new Layer(WIDTH, HEIGHT);
  for (const d of [...draws].reverse()) d(layer);
  return layer;
}

/** What the layers are flattened onto: a grey (--dot), on which the corners and the gradient show. */
const UNDER: Colour = colour(TOKENS["--dot"]);

/** The layers flattened onto UNDER: what a tool that does not read the PSD's layers shows. */
function flatten(layer: Layer): Uint8Array {
  const rgba = layer.rgba();
  const out = new Uint8Array(WIDTH * HEIGHT * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    const a = rgba[i + 3]! / 255;
    for (let k = 0; k < 3; k++) out[j + k] = Math.round(rgba[i + k]! * a + UNDER[k]! * (1 - a));
  }
  return out;
}

/** Each PNG to lay over a drawing: the part a small card shows, the corners, the words of one colour with one account, and under white words their gradient. */
export const OVERLAYS: Readonly<Record<string, { ink: Ink; length: keyof typeof ACCOUNTS }>> = {
  "face-template-ink-short.png": { ink: "ink", length: "short" },
  "face-template-ink-long.png": { ink: "ink", length: "long" },
  "face-template-white-short.png": { ink: "white", length: "short" },
  "face-template-white-long.png": { ink: "white", length: "long" },
};

/** Every file of the template, by its name in design/face-template/. */
export async function faceTemplateFiles(): Promise<Record<string, Uint8Array>> {
  const all = guides();
  const psdLayers: PsdLayer[] = all.map((g) => ({ kind: "pixels", name: g.name, visible: g.visible, rgba: drawn(g.draw).rgba() }));
  const bounds: PsdLayer = { kind: "pixels", name: NAMES.textBounds, visible: false, rgba: drawn(drawTextBounds).rgba() };
  const reference: PsdGroup = { kind: "group", name: NAMES.guide, visible: true, layers: [bounds, ...psdLayers] };
  const empty: PsdLayer = { kind: "pixels", name: NAMES.draw, visible: true, rgba: new Uint8Array(WIDTH * HEIGHT * 4) };
  const artwork: PsdGroup = { kind: "group", name: NAMES.artwork, visible: true, layers: [empty] };
  const composite = flatten(drawn(...all.filter((g) => g.visible).map((g) => g.draw)));
  const files: Record<string, Uint8Array> = {
    "face-template.psd": psd({ width: WIDTH, height: HEIGHT, dpi: DPI, layers: [reference, artwork], composite }),
    "face-template.svg": new TextEncoder().encode(svg()),
  };
  for (const [file, { ink, length }] of Object.entries(OVERLAYS)) files[file] = await layerPng(drawn(drawSmall, drawCorners, drawWords(ink, ACCOUNTS[length]), ...(ink === "white" ? [drawGradient] : [])), DPI);
  return files;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const [file, bytes] of Object.entries(await faceTemplateFiles())) writeFileSync(join(TEMPLATE_DIR, file), bytes);
}
