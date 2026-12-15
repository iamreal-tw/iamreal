import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { assertSameBytes } from "./same-bytes.ts";
import { darkPicture, lightPicture } from "./face-pictures.ts";

const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

test("the same bytes pass, whether a Uint8Array, a Buffer or an ArrayBuffer", () => {
  const bytes = new Uint8Array([1, 2, 3, 4]);
  assertSameBytes(bytes, new Uint8Array([1, 2, 3, 4]));
  assertSameBytes(Buffer.from(bytes), bytes);
  assertSameBytes(bytes.slice().buffer, bytes);
  assertSameBytes(new Uint8Array([9, 1, 2, 3, 4]).subarray(1), bytes, "a view into a larger buffer is its own bytes");
});

test("a wrong PNG fails at once, with the first differing offset, the two lengths and the two hashes", async () => {
  const dark = new Uint8Array(await darkPicture());
  const light = new Uint8Array(await lightPicture());
  let at = 0;
  while (dark[at] === light[at]) at++;
  const before = process.memoryUsage().rss;
  const started = performance.now();
  assert.throws(() => assertSameBytes(dark, light, "the picture"), (e: Error) => {
    assert.equal(e.message, `the picture: the bytes differ at offset ${at}: ${dark.length} bytes (SHA-256 ${sha256(dark)}), expected ${light.length} (SHA-256 ${sha256(light)})`);
    return true;
  });
  assert.ok(performance.now() - started < 5_000, "within seconds");
  assert.ok(process.memoryUsage().rss - before < 500e6, "under 500 MB");
});

test("one array a prefix of the other differs at the end of the shorter", () => {
  assert.throws(() => assertSameBytes(new Uint8Array([1, 2]), new Uint8Array([1, 2, 3])), (e: Error) => e.message.startsWith("the bytes differ at offset 2: 2 bytes"));
});

test("no bytes at all fails, rather than comparing undefined", () => {
  assert.throws(() => assertSameBytes(undefined, new Uint8Array([1])), (e: Error) => e.message === "no bytes");
  assert.throws(() => assertSameBytes(new Uint8Array([1]), undefined, "the copy"), (e: Error) => e.message === "the copy: no bytes expected");
});
