// The reader of a face's picture (src/png-read.ts): what it reads comes out
// as the pixels that were written, whatever filter each row has, and
// everything a face is not taken as is refused by name.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PngRefused, pngSize, readPng } from "../src/png-read.ts";
import { Canvas, circle, png } from "../src/raster.ts";
import { encodePng, textChunk } from "./face-pictures.ts";

/** Rows of `width` pixels of `channels` samples, each sample a value that changes along and down the picture. */
const rows = (width: number, height: number, channels: number, alpha = 255): Uint8Array[] =>
  Array.from({ length: height }, (_, y) => Uint8Array.from({ length: width * channels }, (_, i) => (channels === 4 && i % 4 === 3 ? alpha : (i * 7 + y * 31 + ((i * y) % 13) * 17) & 0xff)));

const refusal = async (file: Uint8Array, width: number, height: number): Promise<string> => {
  try {
    await readPng(file, width, height);
  } catch (e) {
    assert.ok(e instanceof PngRefused, String(e));
    return e.why;
  }
  return "read";
};

test("a PNG the Worker wrote is read back as the pixels it was written from", async () => {
  const canvas = new Canvas(64, 40, [10, 200, 90]);
  canvas.fill([circle(30, 20, 12)], [250, 250, 0]);
  const file = await png(canvas);
  assert.deepEqual(pngSize(file), { width: 64, height: 40 });
  const read = await readPng(file, 64, 40);
  assert.deepEqual([read.width, read.height], [64, 40]);
  assert.ok(Buffer.from(read.rgb).equals(Buffer.from(canvas.rgb)));
});

test("rows of each of the five filters, RGB and RGB with alpha, come out as they went in; chunks that say nothing of the pixels are passed over", async () => {
  for (const channels of [3, 4] as const) {
    const written = rows(9, 7, channels);
    const file = encodePng({ width: 9, height: 7, colourType: channels === 4 ? 6 : 2, rows: written, filters: [0, 1, 2, 3, 4, 4, 3], extra: [textChunk()] });
    const read = await readPng(file, 9, 7);
    const want = Buffer.concat(written.map((row) => Buffer.from(channels === 3 ? row : row.filter((_, i) => i % 4 !== 3))));
    assert.ok(Buffer.from(read.rgb).equals(want), `${channels} samples a pixel`);
  }
});

test("what a face is not taken as is refused, each by its name", async () => {
  const good = encodePng({ width: 4, height: 3, colourType: 2, rows: rows(4, 3, 3) });
  assert.equal(await refusal(good, 4, 3), "read");
  assert.equal(await refusal(good, 5, 3), "size", "another size than the one asked for");
  assert.equal(await refusal(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Uint8Array(40)]), 4, 3), "not_png", "a JPEG");
  assert.equal(await refusal(good.subarray(0, good.length - 12), 4, 3), "not_png", "no IEND");
  assert.equal(await refusal(encodePng({ width: 4, height: 3, colourType: 0, rows: rows(4, 3, 1) }), 4, 3), "format", "greyscale");
  assert.equal(await refusal(encodePng({ width: 4, height: 3, colourType: 3, rows: rows(4, 3, 1) }), 4, 3), "format", "a palette");
  assert.equal(await refusal(encodePng({ width: 4, height: 3, colourType: 2, depth: 16, rows: rows(4, 3, 6) }), 4, 3), "format", "16 bits a sample");
  assert.equal(await refusal(encodePng({ width: 4, height: 3, colourType: 2, interlace: 1, rows: rows(4, 3, 3) }), 4, 3), "format", "interlaced");
  assert.equal(await refusal(encodePng({ width: 4, height: 3, colourType: 6, rows: rows(4, 3, 4, 254) }), 4, 3), "transparent", "a pixel that is not opaque");
  assert.equal(await refusal(encodePng({ width: 4, height: 3, colourType: 2, rows: rows(4, 2, 3) }), 4, 3), "damaged", "fewer rows than its height");
  assert.equal(await refusal(encodePng({ width: 4, height: 3, colourType: 2, rows: rows(4, 4, 3) }), 4, 3), "damaged", "more rows than its height");
  const flipped = Uint8Array.from(good);
  flipped[flipped.length - 20] = flipped[flipped.length - 20]! ^ 1;
  assert.equal(await refusal(flipped, 4, 3), "damaged", "a byte of the data changed");
});
