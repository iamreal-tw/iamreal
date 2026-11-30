// A photo's EXIF, written into a JPEG, and what a JPEG or a PNG says of its
// size: for test/worker-card-proof.ts, which attaches a JPEG with a place
// and a camera in its EXIF to the feedback form and reads back what the
// Worker kept (ADR-0041, "回饋收什麼"). Made by hand, byte by byte, from the
// formats themselves: JPEG (ITU T.81, B.1.1), EXIF 2.3 (CIPA DC-008, 4.6:
// a TIFF in an APP1 segment) and PNG (5.3, IHDR).

/** The camera the EXIF names, so that the test can look for it in what was kept. */
export const EXIF_CAMERA = "iamreal-test-camera";

const u16 = (n: number): number[] => [(n >> 8) & 0xff, n & 0xff];
const u32 = (n: number): number[] => [(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));

/** One entry of an IFD: its tag, its type (2 ASCII, 4 LONG, 5 RATIONAL), how many values, and the four bytes of the value or of where it is. */
const entry = (tag: number, type: number, count: number, value: number[]): number[] => [...u16(tag), ...u16(type), ...u32(count), ...value, ...Array(4 - value.length).fill(0)];

/** Degrees, minutes and seconds as three RATIONALs. */
const dms = (degrees: number): number[] => {
  const d = Math.floor(degrees);
  const m = Math.floor((degrees - d) * 60);
  const s = Math.round(((degrees - d) * 60 - m) * 60 * 100);
  return [...u32(d), ...u32(1), ...u32(m), ...u32(1), ...u32(s), ...u32(100)];
};

/**
 * The JPEG with an APP1 segment of EXIF right after its start: the camera's
 * make (EXIF_CAMERA) and where it was taken, north `latitude` and east
 * `longitude`, in a GPS IFD; and, if given, its orientation (EXIF 2.3,
 * 4.6.4 A, Orientation: 6 is to be turned a quarter clockwise to be seen).
 */
export function withExifPlace(jpeg: Uint8Array, latitude: number, longitude: number, orientation?: number): Uint8Array {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error("not a JPEG");
  const make = [...ascii(EXIF_CAMERA), 0];
  // Big-endian TIFF: the header (8), IFD0 of two or three entries, the make, the GPS IFD of four (54), then the two places' RATIONALs.
  const ifd0At = 8;
  const ifd0Entries = orientation === undefined ? 2 : 3;
  const makeAt = ifd0At + 2 + ifd0Entries * 12 + 4;
  const gpsAt = makeAt + make.length;
  const latitudeAt = gpsAt + 2 + 4 * 12 + 4;
  const longitudeAt = latitudeAt + 24;
  const tiff = [
    ...ascii("MM"), ...u16(42), ...u32(ifd0At),
    // The entries in the order of their tags, as an IFD has them.
    ...u16(ifd0Entries), ...entry(0x010f, 2, make.length, u32(makeAt)), ...(orientation === undefined ? [] : entry(0x0112, 3, 1, u16(orientation))), ...entry(0x8825, 4, 1, u32(gpsAt)), ...u32(0),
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
  const body = [...ascii("Exif\0\0"), ...tiff];
  const app1 = [0xff, 0xe1, ...u16(2 + body.length), ...body];
  return new Uint8Array([0xff, 0xd8, ...app1, ...jpeg.subarray(2)]);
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

/** A PNG's width and height, from its IHDR. */
export function pngSize(png: Uint8Array): { width: number; height: number } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** Whether `bytes` hold `text` (ASCII) anywhere. */
export const holds = (bytes: Uint8Array, text: string): boolean => Buffer.from(bytes).includes(Buffer.from(text, "latin1"));
