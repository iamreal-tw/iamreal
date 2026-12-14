// Byte-for-byte comparison of PNGs and pixel buffers, for the tests of
// worker/ and studio/ (#1719). On a mismatch, assert.deepEqual builds an
// element-by-element diff of the two arrays: for two PNGs of ~80 000 bytes one
// run took over 60 GB and several minutes before failing. This fails at once
// with the first differing offset, the two lengths and the two hashes.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

type Bytes = Uint8Array | ArrayBuffer;

const view = (bytes: Bytes): Buffer => (ArrayBuffer.isView(bytes) ? Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength) : Buffer.from(bytes));
const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

/** Passes only when the two hold the same bytes. */
export function assertSameBytes(actual: Bytes | undefined, expected: Bytes | undefined, message?: string): void {
  const withMessage = (what: string): string => (message === undefined ? what : `${message}: ${what}`);
  if (actual === undefined) assert.fail(withMessage("no bytes"));
  if (expected === undefined) assert.fail(withMessage("no bytes expected"));
  const a = view(actual);
  const e = view(expected);
  if (a.equals(e)) return;
  let at = 0;
  while (at < a.length && at < e.length && a[at] === e[at]) at++;
  assert.fail(withMessage(`the bytes differ at offset ${at}: ${a.length} bytes (SHA-256 ${sha256(a)}), expected ${e.length} (SHA-256 ${sha256(e)})`));
}
