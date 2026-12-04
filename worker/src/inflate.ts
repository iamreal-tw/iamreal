// Inflates zlib data (RFC 1950, RFC 1951) of a size that is known before:
// the pixels of a PNG (png-read.ts), which may be a file an outsider made.
//
// Why not the runtime's own DecompressionStream: how much it holds of what
// it inflated is not for whoever reads it to say, and a Worker has 128 MB
// for all the requests it answers at once. Here there is one output, of the
// size asked for, made once, and a byte more is refused before it is
// written: what a file can take is that and the file itself.
//
// test/inflate.test.ts holds it against zlib: the same bytes of what zlib
// takes, and what zlib refuses is refused.

/** Data that does not inflate to what was asked for. */
export class InflateError extends Error {}

/** The most bits of a code, and how many of them are looked up at once (longer ones are followed bit by bit). */
const MOST_BITS = 15;
const FAST_BITS = 9;

/**
 * The most blocks the data may be in, for what it inflates to: one to 64
 * bytes, and 1000 more. An encoder starts a block to save more than its
 * codes take (zlib's smallest are of 128 symbols); a file of nothing but
 * empty blocks with codes of their own would only be work.
 */
const mostBlocks = (length: number): number => 1000 + length / 64;

/** The base and the number of extra bits of the lengths (symbols 257 to 285) and the distances (RFC 1951, 3.2.5). */
const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCE_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DISTANCE_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
/** The order the lengths of the code of the code lengths come in (RFC 1951, 3.2.7). */
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** A Huffman code: how many symbols each length has, the symbols in the code's order, and for the next FAST_BITS bits the symbol they begin with (times 16, plus its length; 0 for a longer one). */
interface Code {
  readonly counts: Uint16Array;
  readonly symbols: Uint16Array;
  readonly fast: Uint16Array;
}

/** The code whose symbols have these lengths. One that is over-full is refused, and one with room left but for a single code of one bit, or none at all (`lone`), as zlib does. */
function codeOf(lengths: Uint8Array, lone: boolean): Code {
  const counts = new Uint16Array(MOST_BITS + 1);
  for (const n of lengths) counts[n]!++;
  const used = lengths.length - counts[0]!;
  counts[0] = 0;
  let left = 1;
  for (let n = 1; n <= MOST_BITS; n++) {
    left = left * 2 - counts[n]!;
    if (left < 0) throw new InflateError("an over-full code");
  }
  if (left > 0 && !(lone && (used === 0 || (used === 1 && counts[1] === 1)))) throw new InflateError("an incomplete code");
  const starts = new Uint16Array(MOST_BITS + 2);
  const next = new Uint16Array(MOST_BITS + 2);
  for (let n = 1; n <= MOST_BITS; n++) {
    starts[n + 1] = starts[n]! + counts[n]!;
    next[n + 1] = (next[n]! + counts[n]!) * 2;
  }
  const symbols = new Uint16Array(used);
  const fast = new Uint16Array(1 << FAST_BITS);
  for (let symbol = 0; symbol < lengths.length; symbol++) {
    const n = lengths[symbol]!;
    if (n === 0) continue;
    symbols[starts[n]!++] = symbol;
    const code = next[n]!++;
    if (n > FAST_BITS) continue;
    // The bits of a code come the highest first, and the others of a byte the lowest first.
    let turned = 0;
    for (let i = 0; i < n; i++) turned |= ((code >> i) & 1) << (n - 1 - i);
    for (let i = turned; i < fast.length; i += 1 << n) fast[i] = symbol * 16 + n;
  }
  return { counts, symbols, fast };
}

const FIXED_LENGTHS = codeOf(
  Uint8Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)),
  false,
);
const FIXED_DISTANCES = codeOf(new Uint8Array(32).fill(5), false);

/** The zlib data `data`, inflated; or throws InflateError if it is not whole and sound, or not of exactly `length` bytes. */
export function inflate(data: Uint8Array, length: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(length);
  let written = 0;
  let at = 2;
  // The bits read of `data` and not used: `held` of them, the next the lowest.
  let bits = 0;
  let held = 0;

  /** The next `n` bits, 16 at the most. */
  const take = (n: number): number => {
    while (held < n) {
      if (at >= data.length) throw new InflateError("cut short");
      bits |= data[at++]! << held;
      held += 8;
    }
    const value = bits & ((1 << n) - 1);
    bits >>>= n;
    held -= n;
    return value;
  };

  const symbolOf = (code: Code): number => {
    while (held < MOST_BITS && at < data.length) {
      bits |= data[at++]! << held;
      held += 8;
    }
    const entry = code.fast[bits & ((1 << FAST_BITS) - 1)]!;
    let n = entry & 15;
    let symbol = entry >> 4;
    if (n === 0) {
      let value = 0;
      let first = 0;
      let index = 0;
      for (n = 1; ; n++) {
        if (n > MOST_BITS) throw new InflateError("no such code");
        value |= (bits >>> (n - 1)) & 1;
        const count = code.counts[n]!;
        if (value - first < count) {
          symbol = code.symbols[index + value - first]!;
          break;
        }
        index += count;
        first = (first + count) * 2;
        value *= 2;
      }
    }
    if (n > held) throw new InflateError("cut short");
    bits >>>= n;
    held -= n;
    return symbol;
  };

  if (data.length < 6 || (data[0]! & 15) !== 8 || data[0]! >> 4 > 7 || (data[0]! * 256 + data[1]!) % 31 !== 0 || (data[1]! & 32) !== 0) throw new InflateError("not zlib data");
  let blocks = 0;
  for (let last = false; !last; ) {
    if (++blocks > mostBlocks(length)) throw new InflateError("too many blocks");
    last = take(1) === 1;
    const type = take(2);
    if (type === 3) throw new InflateError("no such block");
    if (type === 0) {
      // Stored: from the next whole byte on. What was read ahead is given back.
      take(held & 7);
      at -= held >> 3;
      bits = 0;
      held = 0;
      const size = take(16);
      if (take(16) !== (size ^ 0xffff)) throw new InflateError("a stored block of two sizes");
      if (at + size > data.length) throw new InflateError("cut short");
      if (written + size > length) throw new InflateError("too long");
      out.set(data.subarray(at, at + size), written);
      at += size;
      written += size;
      continue;
    }
    let [lengths, distances] = [FIXED_LENGTHS, FIXED_DISTANCES];
    if (type === 2) {
      const [nLengths, nDistances, nCodes] = [take(5) + 257, take(5) + 1, take(4) + 4];
      if (nLengths > 286 || nDistances > 30) throw new InflateError("too many codes");
      const ofLengths = new Uint8Array(19);
      for (let i = 0; i < nCodes; i++) ofLengths[ORDER[i]!] = take(3);
      const code = codeOf(ofLengths, false);
      const all = new Uint8Array(nLengths + nDistances);
      for (let i = 0; i < all.length; ) {
        const symbol = symbolOf(code);
        if (symbol < 16) {
          all[i++] = symbol;
          continue;
        }
        if (symbol === 16 && i === 0) throw new InflateError("nothing to repeat");
        const value = symbol === 16 ? all[i - 1]! : 0;
        const times = symbol === 16 ? 3 + take(2) : symbol === 17 ? 3 + take(3) : 11 + take(7);
        if (i + times > all.length) throw new InflateError("too many lengths");
        all.fill(value, i, i + times);
        i += times;
      }
      if (all[256] === 0) throw new InflateError("a block without an end");
      lengths = codeOf(all.subarray(0, nLengths), true);
      distances = codeOf(all.subarray(nLengths), true);
    }
    for (;;) {
      const symbol = symbolOf(lengths);
      if (symbol === 256) break;
      if (symbol < 256) {
        if (written >= length) throw new InflateError("too long");
        out[written++] = symbol;
        continue;
      }
      if (symbol > 285) throw new InflateError("no such length");
      const size = LENGTH_BASE[symbol - 257]! + take(LENGTH_EXTRA[symbol - 257]!);
      const d = symbolOf(distances);
      if (d > 29) throw new InflateError("no such distance");
      const distance = DISTANCE_BASE[d]! + take(DISTANCE_EXTRA[d]!);
      if (distance > written) throw new InflateError("from before the beginning");
      if (written + size > length) throw new InflateError("too long");
      // Byte by byte: what is copied may be what this very copy writes.
      for (const end = written + size; written < end; written++) out[written] = out[written - distance]!;
    }
  }
  if (written !== length) throw new InflateError("too short");

  // The check of all of it (Adler-32), from the next whole byte on, and nothing after.
  at -= held >> 3;
  let [a, b] = [1, 0];
  for (let i = 0; i < length; ) {
    // 5552 is the most bytes whose sums fit in 32 bits (zlib's NMAX).
    for (const end = Math.min(i + 5552, length); i < end; i++) {
      a += out[i]!;
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  if (at + 4 !== data.length || new DataView(data.buffer, data.byteOffset + at, 4).getUint32(0) !== b * 65536 + a) throw new InflateError("its check does not fit");
  return out;
}
