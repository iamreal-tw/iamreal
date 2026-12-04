// Draws filled shapes and blurred shadows into an RGB image and writes it as a PNG: what the
// link preview of a card (pages/card-image.ts) is drawn with, with no
// library. A layer with transparency (`Layer`) is drawn the same way, for
// the template for a face's artist (scripts/face-template.ts). A shape is one or more closed outlines; a pixel is covered by
// the part of its area inside the shape (the signed-area accumulation of
// font-rs, https://github.com/raphlinus/font-rs, src/raster.rs), and the
// colour is laid over what is under it by that fraction, in sRGB values as
// a browser does.
//
// Inside a shape, outlines that go round the same way add up and are
// counted once (a stroke made of pieces, a glyph whose contours overlap);
// one that goes round the other way takes away (the hole of a ring, of a
// glyph). So a shape made of pieces gives each the same direction
// (`outward`), and a hole the other.

/** A point, in pixels: x to the right, y down. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A closed outline: the last point joins the first. */
export type Outline = readonly Point[];

/** An sRGB colour: three bytes. */
export type Colour = readonly [number, number, number];

/** `#RRGGBB` as a colour. */
export function colour(hex: string): Colour {
  const m = /^#([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})$/.exec(hex);
  if (m === null) throw new Error(`raster: ${hex} is not #RRGGBB`);
  return [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)];
}

/** A picture: three bytes a pixel (sRGB), row after row from the top. */
export interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly rgb: Uint8Array;
}

/** Twice the signed area of an outline: positive when it goes round clockwise on the screen (y down). */
function area2(o: Outline): number {
  let a = 0;
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) a += (o[j]!.x - o[i]!.x) * (o[j]!.y + o[i]!.y);
  return -a;
}

/** The outline going round clockwise on the screen. */
export function outward(o: Outline): Outline {
  return area2(o) < 0 ? [...o].reverse() : o;
}

/** How many straight pieces an arc or a curve of this length in pixels is drawn with: none longer than a pixel and a half. */
const pieces = (length: number): number => Math.max(4, Math.ceil(length / 1.5));

/** A circle, clockwise. */
export function circle(cx: number, cy: number, r: number): Outline {
  const n = Math.max(12, pieces(2 * Math.PI * r));
  return Array.from({ length: n }, (_, i) => ({ x: cx + r * Math.cos((2 * Math.PI * i) / n), y: cy + r * Math.sin((2 * Math.PI * i) / n) }));
}

/** A rectangle with corners of radius `r`, clockwise. */
export function roundedRect(x: number, y: number, w: number, h: number, r: number): Outline {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  if (rr === 0) return [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
  const out: Point[] = [];
  const n = pieces((Math.PI / 2) * rr);
  const corners: [number, number, number][] = [
    [x + w - rr, y + rr, -Math.PI / 2],
    [x + w - rr, y + h - rr, 0],
    [x + rr, y + h - rr, Math.PI / 2],
    [x + rr, y + rr, Math.PI],
  ];
  for (const [cx, cy, from] of corners) {
    for (let i = 0; i <= n; i++) {
      const t = from + ((Math.PI / 2) * i) / n;
      out.push({ x: cx + rr * Math.cos(t), y: cy + rr * Math.sin(t) });
    }
  }
  return out;
}

/** A line through `points`, `width` wide, with round ends and joins: a piece for each segment and a circle at each point, all clockwise. */
export function roundLine(points: readonly Point[], width: number): Outline[] {
  const half = width / 2;
  const out: Outline[] = points.map((p) => circle(p.x, p.y, half));
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len === 0) continue;
    const nx = (-(b.y - a.y) / len) * half;
    const ny = ((b.x - a.x) / len) * half;
    out.push(outward([{ x: a.x + nx, y: a.y + ny }, { x: b.x + nx, y: b.y + ny }, { x: b.x - nx, y: b.y - ny }, { x: a.x - nx, y: a.y - ny }]));
  }
  return out;
}

/**
 * The outlines of a path written as glyphs' are (scripts/card-glyphs.py):
 * `M x y`, `L x y`, `Q x1 y1 x y`, `C x1 y1 x2 y2 x y` and `Z`, separated
 * by spaces, in units with y up; each point is put through `at` to make it
 * a pixel.
 */
export function pathOutlines(path: string, at: (x: number, y: number) => Point): Outline[] {
  const t = path.split(" ").filter((s) => s !== "");
  const out: Outline[] = [];
  let current: Point[] = [];
  let i = 0;
  const n = (): number => {
    const v = Number(t[i++]);
    if (!Number.isFinite(v)) throw new Error("raster: a path with a number missing");
    return v;
  };
  let last = { x: 0, y: 0 };
  const close = (): void => {
    if (current.length > 2) out.push(current);
    current = [];
  };
  while (i < t.length) {
    const op = t[i++];
    if (op === "M") {
      close();
      last = { x: n(), y: n() };
      current.push(at(last.x, last.y));
    } else if (op === "L") {
      last = { x: n(), y: n() };
      current.push(at(last.x, last.y));
    } else if (op === "Q") {
      const c = { x: n(), y: n() };
      const e = { x: n(), y: n() };
      const [p0, p1, p2] = [at(last.x, last.y), at(c.x, c.y), at(e.x, e.y)];
      const k = pieces(Math.hypot(p1.x - p0.x, p1.y - p0.y) + Math.hypot(p2.x - p1.x, p2.y - p1.y));
      for (let j = 1; j <= k; j++) {
        const s = j / k;
        const u = 1 - s;
        current.push({ x: u * u * p0.x + 2 * u * s * p1.x + s * s * p2.x, y: u * u * p0.y + 2 * u * s * p1.y + s * s * p2.y });
      }
      last = e;
    } else if (op === "C") {
      const c1 = { x: n(), y: n() };
      const c2 = { x: n(), y: n() };
      const e = { x: n(), y: n() };
      const [p0, p1, p2, p3] = [at(last.x, last.y), at(c1.x, c1.y), at(c2.x, c2.y), at(e.x, e.y)];
      const k = pieces(Math.hypot(p1.x - p0.x, p1.y - p0.y) + Math.hypot(p2.x - p1.x, p2.y - p1.y) + Math.hypot(p3.x - p2.x, p3.y - p2.y));
      for (let j = 1; j <= k; j++) {
        const s = j / k;
        const u = 1 - s;
        current.push({
          x: u * u * u * p0.x + 3 * u * u * s * p1.x + 3 * u * s * s * p2.x + s * s * s * p3.x,
          y: u * u * u * p0.y + 3 * u * u * s * p1.y + 3 * u * s * s * p2.y + s * s * s * p3.y,
        });
      }
      last = e;
    } else if (op === "Z") close();
    else throw new Error(`raster: ${op} is not a command of a path`);
  }
  close();
  return out;
}

/**
 * Calls `paint` with each pixel of a `width` by `height` image the shape's
 * outlines cover part of, by its index (row after row from the top) and how
 * much of it they cover, from 0 to 1.
 */
function cover(outlines: readonly Outline[], width: number, height: number, paint: (at: number, amount: number) => void): void {
  const points = outlines.flat();
  if (points.length === 0) return;
  const left = Math.floor(Math.min(...points.map((p) => p.x)));
  const right = Math.ceil(Math.max(...points.map((p) => p.x)));
  // Rows above the image are not kept: `line` starts its area at row 0.
  const top = Math.max(0, Math.floor(Math.min(...points.map((p) => p.y))));
  const bottom = Math.min(height, Math.ceil(Math.max(...points.map((p) => p.y))));
  if (right <= 0 || left >= width || bottom <= top) return;
  // Two columns more on the left and three on the right than the shape's: an edge's area can go one column past it.
  const ox = left - 2;
  const w = right - left + 5;
  const h = bottom - top;
  const acc = new Float32Array(w * h);
  for (const o of outlines) {
    for (let i = 0, j = o.length - 1; i < o.length; j = i++) {
      line(acc, w, h, o[j]!.x - ox, o[j]!.y - top, o[i]!.x - ox, o[i]!.y - top);
    }
  }
  for (let y = 0; y < h; y++) {
    let sum = 0;
    for (let x = 0; x < w; x++) {
      sum += acc[y * w + x]!;
      const amount = Math.min(1, Math.abs(sum));
      const px = x + ox;
      if (amount < 1 / 512 || px < 0 || px >= width) continue;
      paint((y + top) * width + px, amount);
    }
  }
}

/**
 * An image with transparency, every pixel transparent to begin with: a layer
 * of the template for a face's artist (scripts/face-template.ts). Kept
 * premultiplied, in fractions, so that shapes laid over each other round
 * once, when the layer is read out (`rgba`).
 */
export class Layer {
  readonly width: number;
  readonly height: number;
  /** Red, green, blue times alpha, and alpha, four fractions a pixel. */
  private readonly px: Float64Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.px = new Float64Array(width * height * 4);
  }

  /** Lays `colour` at `opacity` (from 0 to 1) over the pixel at index `at`. */
  private over(at: number, c: Colour, opacity: number): void {
    const i = at * 4;
    const keep = 1 - opacity;
    for (let k = 0; k < 3; k++) this.px[i + k] = (c[k]! / 255) * opacity + this.px[i + k]! * keep;
    this.px[i + 3] = opacity + this.px[i + 3]! * keep;
  }

  /** Lays `colour` over every pixel by how much of it the shape's outlines cover. */
  fill(outlines: readonly Outline[], c: Colour): void {
    cover(outlines, this.width, this.height, (at, amount) => this.over(at, c, amount));
  }

  /** Lays `colour` over every pixel by the opacity `opacity(x, y)` gives for its middle, from 0 to 1. */
  paint(c: Colour, opacity: (x: number, y: number) => number): void {
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const a = opacity(x + 0.5, y + 0.5);
        if (a > 0) this.over(y * this.width + x, c, Math.min(1, a));
      }
    }
  }

  /** The layer in bytes, four a pixel (red, green, blue, alpha), not premultiplied; a pixel with no alpha is all zeros. */
  rgba(): Uint8Array {
    const out = new Uint8Array(this.width * this.height * 4);
    for (let i = 0; i < out.length; i += 4) {
      const a = Math.round(this.px[i + 3]! * 255);
      if (a === 0) continue;
      for (let k = 0; k < 3; k++) out[i + k] = Math.min(255, Math.round((this.px[i + k]! / this.px[i + 3]!) * 255));
      out[i + 3] = a;
    }
    return out;
  }
}

/** An RGB image, every pixel `background` to begin with. */
export class Canvas {
  readonly width: number;
  readonly height: number;
  /** Three bytes a pixel, row after row from the top. */
  readonly rgb: Uint8Array;

  constructor(width: number, height: number, background: Colour) {
    this.width = width;
    this.height = height;
    this.rgb = new Uint8Array(width * height * 3);
    // One pixel, then the filled part copied after itself until the whole is.
    this.rgb.set(background, 0);
    for (let filled = 3; filled < this.rgb.length; filled *= 2) this.rgb.copyWithin(filled, 0, Math.min(filled, this.rgb.length - filled));
  }

  /** Lays `colour` over every pixel by how much of it the shape's outlines cover. */
  fill(outlines: readonly Outline[], c: Colour): void {
    cover(outlines, this.width, this.height, (at, amount) => {
      for (let k = 0; k < 3; k++) this.rgb[at * 3 + k] = Math.round(this.rgb[at * 3 + k]! * (1 - amount) + c[k]! * amount);
    });
  }

  /** Lays the pixels of `from`, a canvas of this size, over this one's by how much of each the shape's outlines cover. */
  fillFrom(outlines: readonly Outline[], from: Canvas): void {
    if (from.width !== this.width || from.height !== this.height) throw new Error("raster: a canvas of another size");
    cover(outlines, this.width, this.height, (at, amount) => {
      for (let k = 0; k < 3; k++) this.rgb[at * 3 + k] = Math.round(this.rgb[at * 3 + k]! * (1 - amount) + from.rgb[at * 3 + k]! * amount);
    });
  }

  /** Calls `see` for every pixel the shape's outlines cover a part of, with the pixel's colour as it is and how much of it is covered. Draws nothing. */
  under(outlines: readonly Outline[], see: (r: number, g: number, b: number, amount: number) => void): void {
    cover(outlines, this.width, this.height, (at, amount) => see(this.rgb[at * 3]!, this.rgb[at * 3 + 1]!, this.rgb[at * 3 + 2]!, amount));
  }

  /**
   * Draws a picture into the rectangle at (x, y), `w` by `h`, over every
   * pixel the rectangle touches: each takes the mean of the part of the
   * picture that falls on it (a box filter both ways), so a picture larger
   * than the rectangle is made smaller without leaving any of its pixels
   * out. A pixel at the rectangle's edge is drawn whole, from the picture's
   * edge: what is drawn is cut to a shape afterwards (`fillFrom`).
   */
  picture(picture: Pixels, x: number, y: number, w: number, h: number): void {
    const left = Math.max(0, Math.floor(x));
    const right = Math.min(this.width, Math.ceil(x + w));
    const top = Math.max(0, Math.floor(y));
    const bottom = Math.min(this.height, Math.ceil(y + h));
    if (right <= left || bottom <= top) return;
    const across = spans(left, right, x, picture.width / w, picture.width);
    const down = spans(top, bottom, y, picture.height / h, picture.height);
    // Across first: each row of the picture that is used, at the width it is drawn.
    const columns = right - left;
    const rows = new Map<number, Float32Array>();
    const rowOf = (sy: number): Float32Array => {
      let row = rows.get(sy);
      if (row === undefined) {
        row = new Float32Array(columns * 3);
        const from = sy * picture.width * 3;
        for (let i = 0; i < columns; i++) {
          const { first, weights } = across[i]!;
          let [r, g, b] = [0, 0, 0];
          for (let j = 0; j < weights.length; j++) {
            const at = from + (first + j) * 3;
            const wt = weights[j]!;
            r += picture.rgb[at]! * wt;
            g += picture.rgb[at + 1]! * wt;
            b += picture.rgb[at + 2]! * wt;
          }
          row.set([r, g, b], i * 3);
        }
        rows.set(sy, row);
      }
      return row;
    };
    const mixed = new Float32Array(columns * 3);
    for (let py = top; py < bottom; py++) {
      const { first, weights } = down[py - top]!;
      mixed.fill(0);
      for (let j = 0; j < weights.length; j++) {
        const row = rowOf(first + j);
        const wt = weights[j]!;
        for (let i = 0; i < mixed.length; i++) mixed[i] = mixed[i]! + row[i]! * wt;
      }
      // A row of the picture above the ones this row of pixels used is not used again.
      for (const sy of rows.keys()) if (sy < first) rows.delete(sy);
      const at = (py * this.width + left) * 3;
      for (let i = 0; i < mixed.length; i++) this.rgb[at + i] = Math.round(mixed[i]!);
    }
  }

  /**
   * Lays `colour` over every pixel the rectangle at (x, y), `w` by `h`,
   * touches, by `alpha` of where the pixel's middle is in the rectangle
   * (0 to 1 across, 0 to 1 down): a CSS gradient of one colour whose stops
   * differ in how much of it there is.
   */
  shade(x: number, y: number, w: number, h: number, c: Colour, alpha: (across: number, down: number) => number): void {
    const left = Math.max(0, Math.floor(x));
    const right = Math.min(this.width, Math.ceil(x + w));
    const top = Math.max(0, Math.floor(y));
    const bottom = Math.min(this.height, Math.ceil(y + h));
    for (let py = top; py < bottom; py++) {
      for (let px = left; px < right; px++) {
        const a = alpha((px + 0.5 - x) / w, (py + 0.5 - y) / h);
        if (a <= 0) continue;
        const at = (py * this.width + px) * 3;
        for (let k = 0; k < 3; k++) this.rgb[at + k] = Math.round(this.rgb[at + k]! * (1 - a) + c[k]! * a);
      }
    }
  }

  /**
   * The shadow of a rectangle with corners of radius `r`, blurred: black
   * laid over every pixel by `opacity` times how far inside the blurred
   * edge it is. The edge is blurred as a straight one is by a Gaussian of
   * standard deviation `sigma` (half a CSS box-shadow's blur radius): by
   * the pixel's distance to the rectangle's edge, which is what a browser
   * draws but for the corners, where it is a little darker than that.
   */
  shadow(x: number, y: number, w: number, h: number, r: number, sigma: number, opacity: number): void {
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    const reach = 3 * sigma;
    const top = Math.max(0, Math.floor(y - reach));
    const bottom = Math.min(this.height, Math.ceil(y + h + reach));
    const left = Math.max(0, Math.floor(x - reach));
    const right = Math.min(this.width, Math.ceil(x + w + reach));
    const [cx, cy] = [x + w / 2, y + h / 2];
    const scale = 1 / (sigma * Math.SQRT2);
    for (let py = top; py < bottom; py++) {
      const qy = Math.abs(py + 0.5 - cy) - (h / 2 - rr);
      for (let px = left; px < right; px++) {
        // The distance from the pixel's middle to the rounded rectangle's edge, negative inside.
        const qx = Math.abs(px + 0.5 - cx) - (w / 2 - rr);
        const d = (qx > 0 && qy > 0 ? Math.sqrt(qx * qx + qy * qy) : Math.max(qx, qy)) - rr;
        if (d >= reach) continue;
        // Further inside than the blur reaches: the whole of it.
        const keep = 1 - (d <= -reach ? opacity : opacity * 0.5 * (1 - erf(d * scale)));
        if (keep > 1 - 1 / 512) continue;
        const at = (py * this.width + px) * 3;
        this.rgb[at] = Math.round(this.rgb[at]! * keep);
        this.rgb[at + 1] = Math.round(this.rgb[at + 1]! * keep);
        this.rgb[at + 2] = Math.round(this.rgb[at + 2]! * keep);
      }
    }
  }
}

/**
 * For each pixel from `from` up to `to` along one direction: which pixels of
 * a picture fall on it, the first and how much of each, the weights adding up
 * to 1. The picture starts at `origin` and has `scale` of its pixels to one
 * of these; what would be before its first pixel or after its last (`size`)
 * is that pixel.
 */
function spans(from: number, to: number, origin: number, scale: number, size: number): { first: number; weights: number[] }[] {
  const out: { first: number; weights: number[] }[] = [];
  for (let p = from; p < to; p++) {
    const a = Math.min(size - 1e-9, Math.max(0, (p - origin) * scale));
    const b = Math.min(size, Math.max(a + 1e-9, (p + 1 - origin) * scale));
    const first = Math.floor(a);
    const last = Math.min(size - 1, Math.ceil(b) - 1);
    const weights: number[] = [];
    for (let s = first; s <= last; s++) weights.push((Math.min(b, s + 1) - Math.max(a, s)) / (b - a));
    out.push({ first, weights });
  }
  return out;
}

/** The error function, to about seven places (Abramowitz and Stegun, 7.1.26). */
function erf(v: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(v));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-v * v);
  return v < 0 ? -y : y;
}

/**
 * Adds the area a line from (x0, y0) to (x1, y1) leaves to its right, row by
 * row, into `acc`. Adapted into TypeScript from font-rs's `draw_line`
 * (src/raster.rs, "Copyright 2015 Google Inc. All rights reserved.",
 * Apache License, Version 2.0, the licence of this repository too): the
 * same arithmetic, with the column offset of the shape's box and no clamp
 * at the left edge, which `Canvas.fill` keeps every point clear of.
 */
function line(acc: Float32Array, w: number, h: number, x0: number, y0: number, x1: number, y1: number): void {
  if (y0 === y1) return;
  let dir = 1;
  if (y0 > y1) {
    dir = -1;
    [x0, y0, x1, y1] = [x1, y1, x0, y0];
  }
  const dxdy = (x1 - x0) / (y1 - y0);
  let x = x0;
  if (y0 < 0) x -= y0 * dxdy;
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(h, Math.ceil(y1)); y++) {
    const row = y * w;
    const dy = Math.min(y + 1, y1) - Math.max(y, y0);
    const xnext = x + dxdy * dy;
    const d = dy * dir;
    const [a, b] = x < xnext ? [x, xnext] : [xnext, x];
    const af = Math.floor(a);
    const bc = Math.ceil(b);
    if (bc <= af + 1) {
      const xm = 0.5 * (x + xnext) - af;
      acc[row + af] = acc[row + af]! + d - d * xm;
      acc[row + af + 1] = acc[row + af + 1]! + d * xm;
    } else {
      const s = 1 / (b - a);
      const a0f = a - af;
      const a0 = 0.5 * s * (1 - a0f) * (1 - a0f);
      const b1f = b - bc + 1;
      const am = 0.5 * s * b1f * b1f;
      acc[row + af] = acc[row + af]! + d * a0;
      if (bc === af + 2) acc[row + af + 1] = acc[row + af + 1]! + d * (1 - a0 - am);
      else {
        const a1 = s * (1.5 - a0f);
        acc[row + af + 1] = acc[row + af + 1]! + d * (a1 - a0);
        for (let xi = af + 2; xi < bc - 1; xi++) acc[row + xi] = acc[row + xi]! + d * s;
        const a2 = a1 + (bc - af - 3) * s;
        acc[row + bc - 1] = acc[row + bc - 1]! + d * (1 - a2 - am);
      }
      acc[row + bc] = acc[row + bc]! + d * am;
    }
    x = xnext;
  }
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(parts: readonly Uint8Array[]): number {
  let c = 0xffffffff;
  for (const p of parts) for (const b of p) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  const name = new TextEncoder().encode(type);
  out.set(name, 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32([name, data]));
  return out;
}

/** What a PNG's header says of its pixels: the PNG colour type and the bytes a pixel. */
const PNG_COLOUR = { rgb: { type: 2, bytes: 3 }, rgba: { type: 6, bytes: 4 } } as const;

/**
 * Pixels as a PNG: 8-bit, not interlaced, each row with the filter Sub (its
 * bytes less the pixel's to the left), compressed with zlib by the runtime's
 * CompressionStream. With `dpi`, the PNG says that it is sRGB and how many
 * pixels an inch it is printed at (the sRGB and pHYs chunks).
 */
async function encodePng(width: number, height: number, pixels: Uint8Array, kind: keyof typeof PNG_COLOUR, dpi?: number): Promise<Uint8Array> {
  const { type, bytes } = PNG_COLOUR[kind];
  const stride = width * bytes;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const at = y * (stride + 1);
    raw[at] = 1;
    for (let i = 0; i < stride; i++) raw[at + 1 + i] = (pixels[y * stride + i]! - (i >= bytes ? pixels[y * stride + i - bytes]! : 0)) & 0xff;
  }
  const compressed = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, type, 0, 0, 0], 8);
  const extra: Uint8Array[] = [];
  if (dpi !== undefined) {
    // Perceptual rendering; pixels a metre, the same both ways, the unit a metre.
    const phys = new Uint8Array(9);
    const perMetre = Math.round(dpi / 0.0254);
    new DataView(phys.buffer).setUint32(0, perMetre);
    new DataView(phys.buffer).setUint32(4, perMetre);
    phys[8] = 1;
    // gAMA with sRGB's gamma (1/2.2, in hundred-thousandths), for readers that do not know sRGB.
    const gama = new Uint8Array(4);
    new DataView(gama.buffer).setUint32(0, 45455);
    extra.push(chunk("sRGB", new Uint8Array([0])), chunk("gAMA", gama), chunk("pHYs", phys));
  }
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), ...extra, chunk("IDAT", compressed), chunk("IEND", new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** A picture, a canvas among them, as a PNG: 8-bit RGB (encodePng), with nothing in the file but its size and its pixels. */
export async function png(picture: Pixels): Promise<Uint8Array> {
  return encodePng(picture.width, picture.height, picture.rgb, "rgb");
}

/** A layer as a PNG with transparency: 8-bit RGBA, sRGB, printed at `dpi` (encodePng). */
export async function layerPng(layer: Layer, dpi: number): Promise<Uint8Array> {
  return encodePng(layer.width, layer.height, layer.rgba(), "rgba", dpi);
}
