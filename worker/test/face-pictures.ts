// Pictures for the tests of the faces of cards (src/faces.ts): drawn here,
// never a designer's work. `darkPicture` and `lightPicture` are flat fields
// with a few shapes on the right, the size a face is taken at; `encodePng`
// writes any PNG a test needs, the ones a face is not taken as too.
import { crc32, deflateSync } from "node:zlib";
import { FACE_HEIGHT, FACE_WIDTH } from "../src/face-list.ts";
import { Canvas, type Colour, circle, png } from "../src/raster.ts";

/** A field of `field` with three circles of `spots` at its right, FACE_WIDTH by FACE_HEIGHT, as the PNG the Worker's own writer makes: 8-bit RGB. */
async function picture(field: Colour, spots: Colour, width = FACE_WIDTH, height = FACE_HEIGHT): Promise<Uint8Array> {
  const canvas = new Canvas(width, height, field);
  for (const [x, y, r] of [[0.8, 0.55, 0.22], [0.66, 0.3, 0.08], [0.9, 0.2, 0.05]] as const) canvas.fill([circle(x * width, y * height, r * height)], spots);
  return png(canvas);
}

/** The colours of the two pictures: what a test looks for on a card drawn with one. */
export const DARK = { field: [24, 40, 56], spots: [200, 120, 60] } as const satisfies Record<string, Colour>;
export const LIGHT = { field: [236, 240, 232], spots: [90, 150, 170] } as const satisfies Record<string, Colour>;

/** A dark picture: white words can be read on it. */
export const darkPicture = (): Promise<Uint8Array> => picture(DARK.field, DARK.spots);
/** A light picture: ink words can be read on it, white ones cannot. */
export const lightPicture = (): Promise<Uint8Array> => picture(LIGHT.field, LIGHT.spots);
/** A dark picture of another size than a face's. */
export const smallPicture = (): Promise<Uint8Array> => picture(DARK.field, DARK.spots, 1712, 1080);

function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  out.set(data, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/**
 * A PNG of these rows as they are given: each row's bytes are the samples
 * before filtering, and `filters` says which filter each row is written
 * with (0 to 4, the last repeated; None if not given).
 */
export function encodePng(o: { width: number; height: number; colourType: number; depth?: number; interlace?: number; rows: readonly Uint8Array[]; filters?: readonly number[]; extra?: readonly Buffer[] }): Uint8Array {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(o.width, 0);
  header.writeUInt32BE(o.height, 4);
  header.set([o.depth ?? 8, o.colourType, 0, 0, o.interlace ?? 0], 8);
  const channels = o.colourType === 6 ? 4 : o.colourType === 2 ? 3 : 1;
  const raw: number[] = [];
  for (const [y, row] of o.rows.entries()) {
    const filter = o.filters?.[Math.min(y, o.filters.length - 1)] ?? 0;
    const above = y === 0 ? null : o.rows[y - 1]!;
    raw.push(filter);
    for (let i = 0; i < row.length; i++) {
      const a = i >= channels ? row[i - channels]! : 0;
      const b = above === null ? 0 : above[i]!;
      const c = above === null || i < channels ? 0 : above[i - channels]!;
      const p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      const predicted = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter]!;
      raw.push((row[i]! - predicted) & 0xff);
    }
  }
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), ...(o.extra ?? []), chunk("IDAT", deflateSync(Buffer.from(raw))), chunk("IEND", new Uint8Array(0))]));
}

/** A chunk that says nothing of the pixels, for `encodePng`'s `extra`: text. */
export const textChunk = (): Buffer => chunk("tEXt", Buffer.from("Comment\0a test", "latin1"));
