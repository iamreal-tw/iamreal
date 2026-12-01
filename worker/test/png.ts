// A PNG read back, by a decoder of the tests' own: the link preview's image
// of a card (src/raster.ts, src/pages/card-image.ts), as the Worker sends it.
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";

/** A PNG read back: its size and its pixels, three bytes each. Only what the image is written as: 8-bit RGB, not interlaced, rows filtered with None or Sub. */
export function readPng(png: Uint8Array): { width: number; height: number; rgb: Buffer } {
  const b = Buffer.from(png);
  assert.ok(b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "the PNG signature");
  let at = 8;
  let width = 0;
  let height = 0;
  const idat: Buffer[] = [];
  const types: string[] = [];
  while (at < b.length) {
    const length = b.readUInt32BE(at);
    const type = b.subarray(at + 4, at + 8).toString("latin1");
    const data = b.subarray(at + 8, at + 8 + length);
    types.push(type);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      assert.deepEqual([...data.subarray(8)], [8, 2, 0, 0, 0], "8-bit RGB, not interlaced");
    }
    if (type === "IDAT") idat.push(data);
    at += 12 + length;
  }
  assert.deepEqual(types, ["IHDR", "IDAT", "IEND"]);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 3;
  assert.equal(raw.length, (stride + 1) * height);
  const rgb = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    assert.ok(filter === 0 || filter === 1, `row ${y}: filter None or Sub`);
    for (let i = 0; i < stride; i++) {
      const v = raw[y * (stride + 1) + 1 + i]!;
      rgb[y * stride + i] = filter === 1 && i >= 3 ? (v + rgb[y * stride + i - 3]!) & 0xff : v;
    }
  }
  return { width, height, rgb };
}
