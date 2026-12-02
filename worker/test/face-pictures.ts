// Pictures for the tests of the faces of cards (src/faces.ts): drawn here,
// never a designer's work. `darkPicture` and `lightPicture` are flat fields
// with a few shapes on the right, the size a face is taken at; `encodePng`
// writes any PNG a test needs, the ones a face is not taken as too.
import { crc32, deflateSync } from "node:zlib";
import { FACE_HEIGHT, FACE_WIDTH, type FaceFields } from "../src/face-list.ts";
import { Canvas, type Colour, circle, png } from "../src/raster.ts";
import type { TestWorker } from "./harness.ts";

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

/** The faces listed for the example cards of the home page and /why: the codes home.md names ("示意圖的卡面") and the default one, each a picture of its own colours, on which its words can be read. */
const EXAMPLE_FACES: readonly { readonly code: string; readonly category: string; readonly ink: FaceFields["ink"]; readonly field: Colour; readonly spots: Colour }[] = [
  { code: "lily", category: "example-plants", ink: "dark", field: [240, 244, 236], spots: [168, 200, 156] },
  { code: "lily-night", category: "example-plants", ink: "light", field: [22, 34, 66], spots: [84, 104, 160] },
  { code: "island-gold", category: "example-taiwan", ink: "light", field: [24, 24, 24], spots: [140, 104, 36] },
  { code: "island-dark", category: "example-taiwan", ink: "light", field: [40, 48, 52], spots: [84, 100, 104] },
  { code: "bear-walk", category: "example-animals", ink: "dark", field: [243, 234, 216], spots: [206, 180, 150] },
  { code: "bear-sit", category: "example-animals", ink: "dark", field: [228, 236, 240], spots: [160, 186, 216] },
  { code: "deer-sand", category: "example-animals", ink: "dark", field: [240, 222, 190], spots: [222, 172, 124] },
];
/** Lists them, with lily the default, and throws if one is not taken. */
export async function listExampleFaces(worker: TestWorker): Promise<void> {
  const done = (what: string, setting: unknown): void => {
    if (setting !== "done") throw new Error(`${what}: ${JSON.stringify(setting)}`);
  };
  for (const [i, category] of [...new Set(EXAMPLE_FACES.map((f) => f.category))].entries()) done(category, await worker.faces.setCategory(category, category, i + 1, []));
  for (const { code, category, ink, field, spots } of EXAMPLE_FACES) {
    const listing = await worker.faces.list({ code, name: code, credit: "島民證明提供", creditUrl: "", ink, shade: false, licence: "repository", political: false }, [category], await picture(field, spots));
    if (!listing.listed) throw new Error(`${code} was not listed: ${JSON.stringify(listing)}`);
  }
  done("the default face", await worker.faces.setDefault("lily"));
}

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
