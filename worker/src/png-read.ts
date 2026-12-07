// Reads a PNG into its pixels, with no library: the picture of a card face
// (faces.ts), which a maintainer uploads and the link preview of a card is
// drawn from (pages/card-image.ts). The other way round is raster.ts, `png`.
//
// Only what a face is taken as: 8 bits a sample, RGB or RGB with alpha, not
// interlaced, and with alpha only if every pixel is opaque: a face covers
// the whole card. Anything else is refused by name (`PngRefusal`), never
// drawn as something close to it.
//
// A designer's file comes here too (studio/src/picture.ts). The size is read
// before anything is inflated, nothing more is inflated than a picture of
// that size takes (inflate.ts), and what is kept of the file is one copy of
// its data, in however many chunks it comes: so a file cannot make the
// Worker fill its memory.
import contract from "../../design/face-contract.json" with { type: "json" };
import { InflateError, inflate } from "./inflate.ts";
import type { Pixels } from "./raster.ts";

/**
 * Why a file is not read: `not_png`, it does not begin as a PNG does or its
 * chunks do not follow one another to the end; `size`, its width and height
 * are not the ones asked for; `format`, it is not 8-bit RGB or RGBA, or it
 * is interlaced; `transparent`, RGB declares a transparent colour or an
 * RGBA pixel is not opaque; `damaged`, its data
 * does not inflate to a picture of its size, or a chunk's check does not fit.
 */
export type PngRefusal = keyof typeof contract.pngRefusals;

/** A file that is not read, and why. */
export class PngRefused extends Error {
  readonly why: PngRefusal;
  constructor(why: PngRefusal) {
    super(`png: ${why}`);
    this.why = why;
  }
}

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** The width and height a PNG says it has, or null if it does not begin as one does (the signature, then IHDR). */
export function pngSize(file: Uint8Array): { width: number; height: number } | null {
  if (file.length < 33 || !SIGNATURE.every((b, i) => file[i] === b)) return null;
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (view.getUint32(8) !== 13 || String.fromCharCode(...file.subarray(12, 16)) !== "IHDR") return null;
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/**
 * The pixels of a PNG that is `width` by `height`, or throws PngRefused.
 * RGB with a tRNS chunk is refused. Other ancillary chunks (a colour
 * profile, a gamma, text) change no byte of the pixels read.
 */
export async function readPng(file: Uint8Array, width: number, height: number): Promise<Pixels> {
  const size = pngSize(file);
  if (size === null) throw new PngRefused("not_png");
  if (size.width !== width || size.height !== height) throw new PngRefused("size");
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const [depth, colourType, compression, filterMethod, interlace] = file.subarray(24, 29);
  const { bitDepth, colourTypes, interlaceMethod, opaqueAlpha } = contract.submission.png;
  if (depth !== bitDepth || (colourType !== colourTypes.RGB && colourType !== colourTypes.RGBA) || compression !== 0 || filterMethod !== 0 || interlace !== interlaceMethod) throw new PngRefused("format");
  const channels = colourType === colourTypes.RGBA ? 4 : 3;
  // What the IDAT chunks hold, one after another: `held` bytes of it.
  const data = new Uint8Array(file.length);
  let held = 0;
  let ended = false;
  for (let at = 8; at < file.length; ) {
    if (ended || at + 12 > file.length) throw new PngRefused("not_png");
    const length = view.getUint32(at);
    if (at + 12 + length > file.length) throw new PngRefused("not_png");
    const type = String.fromCharCode(...file.subarray(at + 4, at + 8));
    if (colourType === 2 && type === "tRNS") throw new PngRefused("transparent");
    if (type === "IDAT" || type === "IHDR" || type === "IEND") {
      if (crc32(file.subarray(at + 4, at + 8 + length)) !== view.getUint32(at + 8 + length)) throw new PngRefused("damaged");
    }
    if (type === "IHDR" && at !== 8) throw new PngRefused("not_png");
    if (type === "IDAT") {
      data.set(file.subarray(at + 8, at + 8 + length), held);
      held += length;
    }
    if (type === "IEND") ended = true;
    at += 12 + length;
  }
  if (!ended || held === 0) throw new PngRefused("not_png");

  const stride = width * channels;
  let raw: Uint8Array;
  try {
    raw = inflate(data.subarray(0, held), (stride + 1) * height);
  } catch (e) {
    throw e instanceof InflateError ? new PngRefused("damaged") : e;
  }
  // Each row's filter undone in place (https://www.w3.org/TR/png-3/#9Filters): a byte is what is stored plus what the
  // filter predicts from the byte one pixel to the left (a), the one above (b) and the one above that to the left (c).
  const rgb = new Uint8Array(width * height * 3);
  let above: Uint8Array | null = null;
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    if (filter > 4) throw new PngRefused("damaged");
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? row[i - channels]! : 0;
      const b = above === null ? 0 : above[i]!;
      let predicted = 0;
      if (filter === 1) predicted = a;
      else if (filter === 2) predicted = b;
      else if (filter === 3) predicted = (a + b) >> 1;
      else if (filter === 4) {
        const c = above === null || i < channels ? 0 : above[i - channels]!;
        const p = a + b - c;
        const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
        predicted = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      row[i] = (row[i]! + predicted) & 0xff;
    }
    if (channels === 3) rgb.set(row, y * width * 3);
    else {
      for (let x = 0; x < width; x++) {
        if (row[x * 4 + 3] !== opaqueAlpha) throw new PngRefused("transparent");
        rgb[(y * width + x) * 3] = row[x * 4]!;
        rgb[(y * width + x) * 3 + 1] = row[x * 4 + 1]!;
        rgb[(y * width + x) * 3 + 2] = row[x * 4 + 2]!;
      }
    }
    above = row;
  }
  return { width, height, rgb };
}
