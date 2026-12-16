// The reader of a face's picture (src/png-read.ts): what it reads comes out
// as the pixels that were written, whatever filter each row has, and
// everything a face is not taken as is refused by name.
import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateSync } from "node:zlib";
import { PngRefused, pngSize, readPng } from "../src/png-read.ts";
import { Canvas, circle, png } from "../src/raster.ts";
import { chunk, encodePng, textChunk } from "./face-pictures.ts";
import { assertSameBytes } from "./same-bytes.ts";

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
  assertSameBytes(read.rgb, canvas.rgb);
});

test("rows of each of the five filters, RGB and RGB with alpha, come out as they went in; chunks that say nothing of the pixels are passed over", async () => {
  for (const channels of [3, 4] as const) {
    const written = rows(9, 7, channels);
    const file = encodePng({ width: 9, height: 7, colourType: channels === 4 ? 6 : 2, rows: written, filters: [0, 1, 2, 3, 4, 4, 3], extra: [textChunk()] });
    const read = await readPng(file, 9, 7);
    const want = Buffer.concat(written.map((row) => Buffer.from(channels === 3 ? row : row.filter((_, i) => i % 4 !== 3))));
    assertSameBytes(read.rgb, want, `${channels} samples a pixel`);
  }
});

test("the data may be in any number of chunks, empty ones too", async () => {
  const one = await readPng(encodePng({ width: 4, height: 3, colourType: 2, rows: rows(4, 3, 3) }), 4, 3);
  const bytes = encodePng({ width: 4, height: 3, colourType: 2, rows: rows(4, 3, 3), idat: (data) => [new Uint8Array(), ...[...data].flatMap((b) => [Uint8Array.of(b), new Uint8Array()])] });
  assertSameBytes((await readPng(bytes, 4, 3)).rgb, one.rgb);
});

test("an RGB PNG with a transparent colour is refused as transparent", async () => {
  const file = encodePng({
    width: 1,
    height: 1,
    colourType: 2,
    rows: [Uint8Array.of(24, 40, 56)],
    extra: [chunk("tRNS", Uint8Array.of(0, 24, 0, 40, 0, 56))],
  });
  assert.equal(await refusal(file, 1, 1), "transparent");
});

test("data that inflates to far more than the picture is damaged (inflate.test.ts has what it takes)", async () => {
  assert.equal(await refusal(encodePng({ width: 4, height: 3, colourType: 2, rows: rows(4, 3, 3), idat: () => [deflateSync(Buffer.alloc(64 * 1024 * 1024))] }), 4, 3), "damaged");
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
