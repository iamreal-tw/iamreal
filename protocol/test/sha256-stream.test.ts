import assert from "node:assert/strict";
import { test } from "node:test";
import { hexOf, sha256 } from "../src/bytes.ts";
import { Sha256 } from "../src/sha256-stream.ts";

const encoder = new TextEncoder();

test("a known digest: FIPS 180-4's two-block example", () => {
  const hash = new Sha256();
  hash.update("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq");
  assert.equal(hash.hex(), "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
  assert.equal(new Sha256().hex(), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
});

test("fed in pieces at every block boundary, it gives what WebCrypto gives for the whole", async () => {
  for (const length of [0, 1, 55, 56, 63, 64, 65, 119, 120, 127, 128, 129, 1000]) {
    const text = Array.from({ length }, (_, i) => String.fromCharCode(0x20 + (i * 7) % 95)).join("");
    const expected = hexOf(await sha256(encoder.encode(text)));
    for (const step of [1, 3, 64, 1000]) {
      const hash = new Sha256();
      for (let at = 0; at < text.length; at += step) hash.update(text.slice(at, at + step));
      assert.equal(hash.hex(), expected, `length ${length}, pieces of ${step}`);
    }
  }
});

test("text outside ASCII is hashed as its UTF-8 bytes", async () => {
  const hash = new Sha256();
  hash.update("島民");
  hash.update("證明\n");
  assert.equal(hash.hex(), hexOf(await sha256(encoder.encode("島民證明\n"))));
});

test("a copy goes on from where the original was, and neither changes the other; hex leaves the hash as it was", async () => {
  const hash = new Sha256();
  hash.update("a".repeat(100));
  const copy = hash.copy();
  assert.equal(hash.hex(), hash.hex());
  hash.update("b");
  copy.update("c");
  assert.equal(hash.hex(), hexOf(await sha256(encoder.encode("a".repeat(100) + "b"))));
  assert.equal(copy.hex(), hexOf(await sha256(encoder.encode("a".repeat(100) + "c"))));
});
