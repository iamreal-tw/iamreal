// A photo for the feedback form's test (sections/feedback-forms.ts, "the feedback
// form"): a large JPEG with a place and a camera in its EXIF, which the
// app is to make anew without them (ADR-0041, "回饋收什麼"), and what a JPEG
// says of itself; and a PNG of noise, which takes the app a while to make
// anew. Made by hand, byte by byte, from the formats themselves: a baseline
// JPEG (ITU T.81, B.1.1, F.1.2), EXIF 2.3 (CIPA DC-008, 4.6: a TIFF in an
// APP1 segment), PNG (ISO/IEC 15948). The web's test has its own (web/test/fixtures/
// exif.ts): the apps' tests do not import web/.

import { crc32, deflateSync } from "node:zlib";

/** The camera the EXIF names, so that the test can look for it in what was kept. */
export const PHOTO_CAMERA = "iamreal-test-camera";

const u16 = (n: number): number[] => [(n >> 8) & 0xff, n & 0xff];
const u32 = (n: number): number[] => [(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
const segment = (marker: number, body: number[]): number[] => [0xff, marker, ...u16(2 + body.length), ...body];

/**
 * A grey JPEG of `width` × `height` (multiples of 8): one component, every block of it the same, so that each is two bits
 * of the scan. Huffman tables of one code each: the DC difference 0, and the AC end of block.
 */
function greyJpeg(width: number, height: number): Uint8Array {
  if (width % 8 !== 0 || height % 8 !== 0) throw new Error("a size of whole blocks");
  const blocks = (width / 8) * (height / 8);
  // Each block: the DC's code `0` (category 0) and the AC's `0` (EOB); padded with 1 bits to a whole byte.
  const bits = blocks * 2;
  const scan = new Array<number>(Math.ceil(bits / 8)).fill(0);
  if (bits % 8 !== 0) scan[scan.length - 1] = (1 << (8 - (bits % 8))) - 1;
  const oneCode = [1, ...new Array<number>(15).fill(0), 0x00];
  return new Uint8Array([
    0xff, 0xd8,
    ...segment(0xdb, [0x00, ...new Array<number>(64).fill(1)]),
    ...segment(0xc0, [8, ...u16(height), ...u16(width), 1, 1, 0x11, 0]),
    ...segment(0xc4, [0x00, ...oneCode]),
    ...segment(0xc4, [0x10, ...oneCode]),
    ...segment(0xda, [1, 1, 0x00, 0, 63, 0]),
    ...scan,
    0xff, 0xd9,
  ]);
}

/** One entry of an IFD: its tag, its type (2 ASCII, 4 LONG, 5 RATIONAL), how many values, and the four bytes of the value or of where it is. */
const entry = (tag: number, type: number, count: number, value: number[]): number[] => [...u16(tag), ...u16(type), ...u32(count), ...value, ...new Array<number>(4 - value.length).fill(0)];

/** Degrees, minutes and seconds as three RATIONALs. */
const dms = (degrees: number): number[] => {
  const d = Math.floor(degrees);
  const m = Math.floor((degrees - d) * 60);
  const s = Math.round(((degrees - d) * 60 - m) * 60 * 100);
  return [...u32(d), ...u32(1), ...u32(m), ...u32(1), ...u32(s), ...u32(100)];
};

/**
 * A photo of `width` × `height` taken by PHOTO_CAMERA at north `latitude`, east `longitude`: the JPEG with an APP1 segment
 * of EXIF right after its start, the camera's make in IFD0 and the place in a GPS IFD.
 */
export function photo(width: number, height: number, latitude: number, longitude: number): Uint8Array {
  const jpeg = greyJpeg(width, height);
  const make = [...ascii(PHOTO_CAMERA), 0];
  // Big-endian TIFF: the header (8), IFD0 of two entries (30), the make, the GPS IFD of four (54), then the two places' RATIONALs.
  const ifd0At = 8;
  const makeAt = ifd0At + 2 + 2 * 12 + 4;
  const gpsAt = makeAt + make.length;
  const latitudeAt = gpsAt + 2 + 4 * 12 + 4;
  const longitudeAt = latitudeAt + 24;
  const tiff = [
    ...ascii("MM"), ...u16(42), ...u32(ifd0At),
    ...u16(2), ...entry(0x010f, 2, make.length, u32(makeAt)), ...entry(0x8825, 4, 1, u32(gpsAt)), ...u32(0),
    ...make,
    ...u16(4),
    ...entry(0x0001, 2, 2, ascii("N\0")),
    ...entry(0x0002, 5, 3, u32(latitudeAt)),
    ...entry(0x0003, 2, 2, ascii("E\0")),
    ...entry(0x0004, 5, 3, u32(longitudeAt)),
    ...u32(0),
    ...dms(latitude),
    ...dms(longitude),
  ];
  return new Uint8Array([0xff, 0xd8, ...segment(0xe1, [...ascii("Exif\0\0"), ...tiff]), ...jpeg.subarray(2)]);
}

/** The markers of a JPEG's segments before its scan, in order (0xe1 for APP1, 0xc0 for SOF0, …). */
export function jpegMarkers(jpeg: Uint8Array): number[] {
  const markers: number[] = [];
  for (let at = 2; at + 4 <= jpeg.length; ) {
    if (jpeg[at] !== 0xff) throw new Error(`no marker at ${at}`);
    const marker = jpeg[at + 1]!;
    markers.push(marker);
    if (marker === 0xda) break;
    at += 2 + ((jpeg[at + 2]! << 8) | jpeg[at + 3]!);
  }
  return markers;
}

/** A JPEG's width and height, from its frame's header (SOF0 to SOF15 but DHT, JPG and DAC). */
export function jpegSize(jpeg: Uint8Array): { width: number; height: number } {
  for (let at = 2; at + 9 <= jpeg.length; ) {
    const marker = jpeg[at + 1]!;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: (jpeg[at + 5]! << 8) | jpeg[at + 6]!, width: (jpeg[at + 7]! << 8) | jpeg[at + 8]! };
    at += 2 + ((jpeg[at + 2]! << 8) | jpeg[at + 3]!);
  }
  throw new Error("no frame header");
}

/** Whether `bytes` hold `text`, as ASCII, anywhere. */
export const holds = (bytes: Uint8Array, text: string): boolean => Buffer.from(bytes).includes(Buffer.from(text, "latin1"));

/**
 * A PNG of `width` × `height` of noise (PNG, ISO/IEC 15948: RGB, 8 bits a sample, each row unfiltered), the same each time:
 * so large made anew that it is not a PNG of 1 MiB, nor a JPEG of it until it is smaller, which takes the app a while.
 */
export function noisePng(width: number, height: number): Uint8Array {
  const rows = Buffer.alloc(height * (1 + width * 3));
  let x = 0x2545f491;
  for (let at = 0; at < rows.length; at++) {
    if (at % (1 + width * 3) === 0) continue;
    // xorshift32
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    rows[at] = x & 0xff;
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(rows, { level: 1 })), chunk("IEND", Buffer.alloc(0))]);
}
