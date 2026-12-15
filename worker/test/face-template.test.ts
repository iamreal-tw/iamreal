// The template for a face's artist (design/face-template/, written by
// scripts/face-template.ts): that the files are what the script writes,
// their size, the PSD's layers, and that the words are where the link
// preview of a card draws them (src/pages/card-image.ts).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { inflateSync } from "node:zlib";
import { type CardImage, TOKENS, cardBox, drawCardImage, layCardWords } from "../src/pages/card-image.ts";
import { CARD_VIEW, ISLAND_FACE } from "../src/pages/proof-card.ts";
import { ACCOUNTS, CHECKED_ON, DPI, HEIGHT, NAMES, ORDINAL, OVERLAYS, SMALL_BOX, TEMPLATE_DIR, WIDTH, faceTemplateFiles } from "../scripts/face-template.ts";
import { packBits } from "../scripts/psd.ts";
import { assertSameBytes } from "./same-bytes.ts";

const files = await faceTemplateFiles();
const committed = (file: string): Buffer => readFileSync(join(TEMPLATE_DIR, file));

/** A PNG with transparency read back: its size, its pixels per metre, its pixels, four bytes each. Only what the template is written as: 8-bit RGBA, sRGB, not interlaced, rows filtered with Sub. */
function readRgbaPng(png: Uint8Array): { width: number; height: number; perMetre: number; rgba: Buffer } {
  const b = Buffer.from(png);
  let at = 8;
  let [width, height, perMetre] = [0, 0, 0];
  const idat: Buffer[] = [];
  const types: string[] = [];
  while (at < b.length) {
    const length = b.readUInt32BE(at);
    const type = b.subarray(at + 4, at + 8).toString("latin1");
    const data = b.subarray(at + 8, at + 8 + length);
    types.push(type);
    if (type === "IHDR") {
      [width, height] = [data.readUInt32BE(0), data.readUInt32BE(4)];
      assert.deepEqual([...data.subarray(8)], [8, 6, 0, 0, 0], "8-bit RGBA, not interlaced");
    }
    if (type === "pHYs") {
      assert.equal(data.readUInt32BE(0), data.readUInt32BE(4), "square pixels");
      assert.equal(data[8], 1, "in pixels a metre");
      perMetre = data.readUInt32BE(0);
    }
    if (type === "IDAT") idat.push(data);
    at += 12 + length;
  }
  assert.deepEqual(types, ["IHDR", "sRGB", "gAMA", "pHYs", "IDAT", "IEND"]);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const rgba = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    assert.equal(raw[y * (stride + 1)], 1, `row ${y}: filter Sub`);
    for (let i = 0; i < stride; i++) rgba[y * stride + i] = (raw[y * (stride + 1) + 1 + i]! + (i >= 4 ? rgba[y * stride + i - 4]! : 0)) & 0xff;
  }
  return { width, height, perMetre, rgba };
}

/** The layers of a PSD as a tool lists them, the topmost first: name, whether shown, group or not; and the document's size and resolution. */
function readPsd(psd: Uint8Array): { width: number; height: number; dpi: number; layers: { name: string; visible: boolean; group: boolean; depth: number }[] } {
  const b = Buffer.from(psd);
  assert.equal(b.subarray(0, 4).toString("latin1"), "8BPS");
  const [height, width] = [b.readUInt32BE(14), b.readUInt32BE(18)];
  assert.deepEqual([b.readUInt16BE(12), b.readUInt16BE(22), b.readUInt16BE(24)], [3, 8, 3], "three channels, 8 bits, RGB");
  let at = 26;
  at += 4 + b.readUInt32BE(at); // colour mode data
  const resourcesEnd = at + 4 + b.readUInt32BE(at);
  let dpi = 0;
  for (let r = at + 4; r < resourcesEnd; ) {
    const id = b.readUInt16BE(r + 4);
    const nameLength = b[r + 6]!;
    const dataAt = r + 6 + ((nameLength + 2) & ~1);
    const size = b.readUInt32BE(dataAt);
    if (id === 1005) dpi = b.readUInt32BE(dataAt + 4) / 65536;
    r = dataAt + 4 + size + (size % 2);
  }
  at = resourcesEnd + 4 + 4; // the layer and mask section's length, the layer info's length
  const count = b.readInt16BE(at);
  at += 2;
  const records: { name: string; visible: boolean; section: number }[] = [];
  for (let i = 0; i < count; i++) {
    const channels = b.readUInt16BE(at + 16);
    at += 18 + channels * 6 + 12;
    const flags = b[at - 2]!;
    const extraEnd = at + 4 + b.readUInt32BE(at);
    let e = at + 4;
    e += 4 + b.readUInt32BE(e); // mask
    e += 4 + b.readUInt32BE(e); // blending ranges
    e += (1 + b[e]! + 3) & ~3; // the Pascal name
    let name = "";
    let section = 0;
    while (e < extraEnd) {
      const key = b.subarray(e + 4, e + 8).toString("latin1");
      const length = b.readUInt32BE(e + 8);
      const data = b.subarray(e + 12, e + 12 + length);
      if (key === "luni") name = String.fromCharCode(...Array.from({ length: data.readUInt32BE(0) }, (_, j) => data.readUInt16BE(4 + 2 * j)));
      if (key === "lsct") section = data.readUInt32BE(0);
      e += 12 + length;
    }
    records.push({ name, visible: (flags & 2) === 0, section });
    at = extraEnd;
  }
  // From the topmost down: a group's folder (1, 2) opens it, its end (3) closes it.
  const layers: { name: string; visible: boolean; group: boolean; depth: number }[] = [];
  let depth = 0;
  for (const r of records.reverse()) {
    if (r.section === 3) depth--;
    else {
      layers.push({ name: r.name, visible: r.visible, group: r.section !== 0, depth });
      if (r.section !== 0) depth++;
    }
  }
  return { width, height, dpi, layers };
}

test("the template's files are what scripts/face-template.ts writes: run it after the card's layout changes", () => {
  assert.deepEqual(Object.keys(files).sort(), ["face-template.psd", "face-template.svg", ...Object.keys(OVERLAYS)].sort());
  assert.ok(Buffer.from(files["face-template.psd"]!).equals(committed("face-template.psd")), "face-template.psd");
  assert.equal(committed("face-template.svg").toString("utf8"), new TextDecoder().decode(files["face-template.svg"]), "face-template.svg");
  // A PNG by its pixels: the bytes zlib writes are not the same in every runtime.
  for (const file of Object.keys(OVERLAYS)) assertSameBytes(readRgbaPng(files[file]!).rgba, readRgbaPng(committed(file)).rgba, file);
});

test("each template has the dimensions required of a submission", () => {
  const { submission } = JSON.parse(readFileSync(new URL("../../design/face-contract.json", import.meta.url), "utf8"));
  const { widthPx, heightPx } = submission;
  const psd = readPsd(files["face-template.psd"]!);
  assert.deepEqual([psd.width, psd.height, psd.dpi], [widthPx, heightPx, DPI]);
  const svg = new TextDecoder().decode(files["face-template.svg"]);
  assert.match(svg, new RegExp(`<svg [^>]*width="${widthPx}" height="${heightPx}" viewBox="0 0 ${widthPx} ${heightPx}"`));
  for (const file of Object.keys(OVERLAYS)) {
    const png = readRgbaPng(files[file]!);
    assert.deepEqual([png.width, png.height, png.perMetre], [widthPx, heightPx, Math.round(DPI / 0.0254)], file);
  }
});

test("the PSD keeps artwork and guides in separate groups, with text bounds off by default", () => {
  const W = NAMES.words;
  const want = [
    { name: NAMES.guide, visible: true, group: true, depth: 0 },
    { name: "文字佔用範圍", visible: false, group: false, depth: 1 },
    { name: NAMES.small, visible: true, group: false, depth: 1 },
    { name: NAMES.corners, visible: true, group: false, depth: 1 },
    { name: W.ink.short, visible: true, group: false, depth: 1 },
    { name: W.ink.long, visible: false, group: false, depth: 1 },
    { name: W.white.short, visible: false, group: false, depth: 1 },
    { name: W.white.long, visible: false, group: false, depth: 1 },
    { name: NAMES.gradient, visible: false, group: false, depth: 1 },
    { name: "創作", visible: true, group: true, depth: 0 },
    { name: NAMES.draw, visible: true, group: false, depth: 1 },
  ];
  assert.deepEqual(readPsd(files["face-template.psd"]!).layers, want);
  // The SVG lists them the bottom first, as it draws them.
  const svg = new TextDecoder().decode(files["face-template.svg"]);
  const svgLayers = [...svg.matchAll(/<g id="[^"]+" data-name="([^"]+)" inkscape:groupmode="layer" inkscape:label="\1"( style="display:none")?>/g)].map((m) => ({ name: m[1], visible: m[2] === undefined }));
  const draw = want.at(-1)!;
  assert.deepEqual(svgLayers, [draw, want[0]!, ...want.slice(2, -2).reverse()].map(({ name, visible }) => ({ name, visible })));
});

test("the part of a face a small card shows is marked, in the SVG and in every overlay, where the site cuts it", () => {
  const { x, y, width, height } = SMALL_BOX;
  // src/face-list.ts, SMALL_PART, in the template's pixels: a part of the card 856 by 540.
  assert.deepEqual([x, y, width, height].map(Math.round), [862, 298, 1160, 733]);
  const svg = new TextDecoder().decode(files["face-template.svg"]);
  const rect = /<g id="small-card"[^>]*><rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="none" stroke="#BF2150" stroke-width="5"\/><\/g>/.exec(svg);
  assert.ok(rect !== null);
  for (const [i, want] of [x + 2.5, y + 2.5, width - 5, height - 5].entries()) assert.ok(Math.abs(Number(rect[i + 1]) - want) < 0.001);
  for (const file of Object.keys(OVERLAYS)) {
    const { rgba } = readRgbaPng(files[file]!);
    const at = (px: number, py: number): string => rgba.subarray((py * WIDTH + px) * 4, (py * WIDTH + px) * 4 + 4).toString("hex");
    for (const [px, py] of [[865, 600], [2019, 600], [1500, 301], [1500, 1028]] as const) assert.equal(at(px, py), "bf2150ff", `${file} at ${px}, ${py}`);
    assert.notEqual(at(1500, 600), "bf2150ff", "a line around it, not a field");
  }
});

test("PackBits: runs and stretches of at most 128, read back to the row", () => {
  const unpack = (p: Uint8Array): number[] => {
    const out: number[] = [];
    for (let i = 0; i < p.length; ) {
      const h = p[i++]!;
      if (h < 128) for (let j = 0; j <= h; j++) out.push(p[i++]!);
      else {
        for (let j = 0; j < 257 - h; j++) out.push(p[i]!);
        i++;
      }
    }
    return out;
  };
  const rows = [[], [7], [1, 1], [1, 2], Array(300).fill(0), Array.from({ length: 300 }, (_, i) => i % 251), [1, 2, 2, 3, 3, 3, 4, 5, 5, ...Array(130).fill(9), 1]];
  for (const row of rows) assert.deepEqual(unpack(packBits(new Uint8Array(row))), row);
});

/** The box around the pixels in a region for which `inked` holds: left, top, right, bottom, each the pixel's edge. */
function inkBox(width: number, region: { x0: number; y0: number; x1: number; y1: number }, inked: (at: number) => boolean): { left: number; top: number; right: number; bottom: number } {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (let y = Math.floor(region.y0); y < Math.ceil(region.y1); y++) {
    for (let x = Math.floor(region.x0); x < Math.ceil(region.x1); x++) {
      if (!inked(y * width + x)) continue;
      box.left = Math.min(box.left, x);
      box.top = Math.min(box.top, y);
      box.right = Math.max(box.right, x + 1);
      box.bottom = Math.max(box.bottom, y + 1);
    }
  }
  return box;
}

test("the words and the mark are where the link preview draws them: each block in the same place, the card's width the unit, in both colours of words", () => {
  // Blocks of the card, in fractions of its width and height: the mark and the name at the top left, the ordinal and the day at the top right, the sentence and the account at the bottom left.
  const blocks = {
    mark: { x0: 0.03, y0: 0.03, x1: 0.13, y1: 0.2 },
    name: { x0: 0.13, y0: 0.05, x1: 0.4, y1: 0.2 },
    meta: { x0: 0.55, y0: 0.03, x1: 0.97, y1: 0.25 },
    claim: { x0: 0.03, y0: 0.45, x1: 0.97, y1: 0.97 },
  };
  const near = (rgb: Uint8Array | Buffer, at: number, stride: number, hex: string, by: number): boolean => {
    const want = Buffer.from(hex.slice(1), "hex");
    return [0, 1, 2].every((k) => Math.abs(rgb[at * stride + k]! - want[k]!) < by);
  };
  for (const length of ["short", "long"] as const) {
    const account = ACCOUNTS[length];
    const image: CardImage = { words: { account, checkedOn: CHECKED_ON, ordinal: ORDINAL }, face: ISLAND_FACE, over: "none" };
    const preview = drawCardImage(image);
    const { x0, y0, W } = cardBox("none");
    const H = (W * CARD_VIEW.height) / CARD_VIEW.width;
    for (const ink of ["ink", "white"] as const) {
      const overlay = readRgbaPng(files[`face-template-${ink}-${length}.png`]!);
      const opaque = (at: number): boolean => overlay.rgba[at * 4 + 3]! > 160;
      for (const [what, b] of Object.entries(blocks)) {
        // The mark by its red card; the words by their colour (the preview's words are ink; the template's white words are on a dark gradient, its ink words on nothing).
        const previewInked = (at: number): boolean => (what === "mark" ? near(preview.rgb, at, 3, TOKENS["--you"], 48) : near(preview.rgb, at, 3, TOKENS["--ink"], 64));
        const templateInked =
          what === "mark"
            ? (at: number): boolean => opaque(at) && near(overlay.rgba, at, 4, ink === "ink" ? TOKENS["--you"] : "#D94A72", 48)
            : (at: number): boolean => opaque(at) && (ink === "ink" ? overlay.rgba[at * 4]! < 90 : overlay.rgba[at * 4]! > 200);
        const p = inkBox(preview.width, { x0: x0 + b.x0 * W, y0: y0 + b.y0 * H, x1: x0 + b.x1 * W, y1: y0 + b.y1 * H }, previewInked);
        const t = inkBox(WIDTH, { x0: b.x0 * WIDTH, y0: b.y0 * HEIGHT, x1: b.x1 * WIDTH, y1: b.y1 * HEIGHT }, templateInked);
        // Each edge within a pixel and a half of the preview's, which draws the card about a quarter as wide.
        for (const edge of ["left", "right"] as const) assert.ok(Math.abs((p[edge] - x0) / W - t[edge] / WIDTH) < 1.5 / W, `${ink} @${account}, ${what}, ${edge}: ${(p[edge] - x0) / W} and ${t[edge] / WIDTH}`);
        for (const edge of ["top", "bottom"] as const) assert.ok(Math.abs((p[edge] - y0) / W - t[edge] / WIDTH) < 1.5 / W, `${ink} @${account}, ${what}, ${edge}: ${(p[edge] - y0) / W} and ${t[edge] / WIDTH}`);
      }
    }
  }
});

test("the SVG's words start where the layout puts them: each line's first character at its pen and baseline, in each set of words", () => {
  const svg = new TextDecoder().decode(files["face-template.svg"]);
  for (const ink of ["ink", "white"] as const) {
    for (const length of ["short", "long"] as const) {
      const group = new RegExp(`<g id="words-${ink}-${length}"[^>]*>(.*?)</g></g>`).exec(svg);
      assert.ok(group !== null, `words-${ink}-${length}`);
      const starts = [...group[1]!.matchAll(/<path transform="matrix\(([-\d.]+) 0 0 [-\d.]+ ([-\d.]+) ([-\d.]+)\)"/g)].map((m) => ({ x: Number(m[2]), y: Number(m[3]) }));
      const { lines } = layCardWords({ account: ACCOUNTS[length], checkedOn: CHECKED_ON, ordinal: ORDINAL }, 0, 0, WIDTH);
      for (const line of lines) assert.ok(starts.some((p) => Math.abs(p.x - line.x) < 0.01 && Math.abs(p.y - line.baseline) < 0.01), `${ink} ${length}: ${line.text} at ${line.x}, ${line.baseline}`);
    }
  }
});
