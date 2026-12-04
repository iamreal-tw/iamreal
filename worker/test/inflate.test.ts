// The inflating of a picture's data (src/inflate.ts) against zlib: the same
// bytes of what zlib takes, what zlib refuses refused, and never more than
// was asked for, however small the data it comes from.
import assert from "node:assert/strict";
import { test } from "node:test";
import { constants, deflateSync, inflateSync } from "node:zlib";
import { InflateError, inflate } from "../src/inflate.ts";

/** Numbers below `n`, always the same ones. */
function numbers(seed: number): (n: number) => number {
  let x = seed;
  return (n) => (x = (x * 48271) % 2147483647) % n;
}

/** Data of several kinds: noise, few different bytes, runs, a ramp as a picture's rows have, and none. */
function samples(): Uint8Array[] {
  const next = numbers(7);
  const of = (length: number, byte: (i: number) => number): Uint8Array => Uint8Array.from({ length }, (_, i) => byte(i));
  let run = 0;
  return [
    new Uint8Array(),
    of(1, () => 7),
    of(70_000, () => next(256)),
    of(70_000, () => next(3) * 80),
    of(200_000, () => (next(50) === 0 ? (run = next(256)) : run)),
    of(200_000, (i) => (i >> 5) & 255),
    of(200_000, (i) => (next(20) === 0 ? next(256) : (i * 7) & 63)),
    new Uint8Array(300_000),
  ];
}

const OPTIONS = [0, 1, 6, 9].flatMap((level) => [constants.Z_DEFAULT_STRATEGY, constants.Z_HUFFMAN_ONLY, constants.Z_RLE, constants.Z_FIXED].map((strategy) => ({ level, strategy })));

test("what zlib writes is inflated to the same bytes: stored, with the fixed codes and with codes of its own, of every window", () => {
  for (const [i, data] of samples().entries()) {
    for (const options of [...OPTIONS, { windowBits: 9 }, { memLevel: 1 }]) assert.ok(Buffer.from(inflate(deflateSync(data, options), data.length)).equals(Buffer.from(data)), `sample ${i}, ${JSON.stringify(options)}`);
  }
});

test("data that is a byte longer or shorter than asked for is refused, and so is what is cut short or has more after it", () => {
  for (const data of samples().slice(1)) {
    const z = deflateSync(data);
    for (const length of [data.length - 1, data.length + 1, 0]) assert.throws(() => inflate(z, length), InflateError);
    assert.throws(() => inflate(z.subarray(0, z.length - 1), data.length), InflateError);
    assert.throws(() => inflate(Buffer.concat([z, Buffer.alloc(1)]), data.length), InflateError);
  }
});

test("damaged data is taken or refused as zlib takes or refuses it", () => {
  const next = numbers(11);
  let [taken, refused] = [0, 0];
  for (const data of samples().slice(1)) {
    const short = data.subarray(0, 3000);
    for (const options of OPTIONS) {
      const whole = deflateSync(short, options);
      for (let i = 0; i < 150; i++) {
        const z = Buffer.from(whole);
        // Near the beginning half of the time: that is where the codes are.
        const at = next(i % 2 === 0 ? Math.min(60, z.length) : z.length);
        z[at]! ^= 1 << next(8);
        let want: Buffer | null = null;
        try {
          want = inflateSync(z, { maxOutputLength: 1 << 20 });
        } catch {
          // Refused.
        }
        if (want !== null && want.length === short.length) {
          assert.ok(Buffer.from(inflate(z, short.length)).equals(want));
          taken++;
        } else {
          assert.throws(() => inflate(z, short.length), InflateError);
          refused++;
        }
      }
    }
  }
  assert.ok(refused > 10_000, `${taken} taken, ${refused} refused`);
});

test("damaged data whose check is made to fit is still the bytes zlib makes of it", () => {
  const next = numbers(13);
  let same = 0;
  for (const data of samples().slice(2)) {
    const short = data.subarray(0, 3000);
    for (const options of OPTIONS) {
      const whole = deflateSync(short, options);
      for (let i = 0; i < 150; i++) {
        const z = Buffer.from(whole);
        z[2 + next(Math.min(i % 2 === 0 ? 60 : z.length, z.length) - 6)]! ^= 1 << next(8);
        // The raw data in the middle, without the check, as zlib reads it.
        let want: Buffer;
        let used: number;
        try {
          const r = inflateSync(Buffer.concat([z.subarray(0, -4)]), { maxOutputLength: 1 << 20, finishFlush: constants.Z_SYNC_FLUSH, info: true } as never) as unknown as { buffer: Buffer; engine: { bytesWritten: number } };
          want = r.buffer;
          used = r.engine.bytesWritten;
        } catch {
          continue;
        }
        if (used !== z.length - 4) continue;
        let [a, b] = [1, 0];
        for (const v of want) {
          a = (a + v) % 65521;
          b = (b + a) % 65521;
        }
        z.writeUInt32BE(b * 65536 + a, z.length - 4);
        let checked: Buffer;
        try {
          checked = inflateSync(z);
        } catch {
          assert.throws(() => inflate(z, want.length), InflateError);
          continue;
        }
        assert.ok(Buffer.from(inflate(z, checked.length)).equals(checked));
        same++;
      }
    }
  }
  assert.ok(same > 1000, String(same));
});

test("data that inflates to far more than asked for is refused when that is reached, and takes no more memory than was asked for", () => {
  const bomb = deflateSync(Buffer.alloc(256 * 1024 * 1024), { level: 9 });
  assert.ok(bomb.length < 300_000);
  const before = process.memoryUsage().arrayBuffers;
  assert.throws(() => inflate(bomb, 1_000_000), /too long/);
  assert.ok(process.memoryUsage().arrayBuffers - before < 3_000_000);
});

test("data of many more blocks than an encoder makes is refused, and not worked through", () => {
  const whole = deflateSync(Buffer.alloc(0));
  const empty = Buffer.from([0x00, 0x00, 0x00, 0xff, 0xff]);
  const of = (n: number): Buffer => Buffer.concat([whole.subarray(0, 2), ...Array<Buffer>(n).fill(empty), whole.subarray(2)]);
  assert.equal(inflateSync(of(2000)).length, 0);
  assert.equal(inflate(of(900), 0).length, 0);
  assert.throws(() => inflate(of(2000), 0), /too many blocks/);
});
