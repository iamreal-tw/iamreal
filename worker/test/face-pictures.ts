// Pictures for the tests of the faces of cards (src/faces.ts): drawn here,
// never a designer's work. `darkPicture` and `lightPicture` are flat fields
// with a few shapes on the right, the size a face is taken at, and no two
// calls give the same bytes; `encodePng`
// writes any PNG a test needs, the ones a face is not taken as too.
import { crc32, deflateSync } from "node:zlib";
import { FACE_HEIGHT, FACE_WIDTH } from "../src/face-list.ts";
import { COMMENT_FACES, DECK_FACES, ROW_FACES } from "../src/pages/example-faces.ts";
import { Canvas, type Colour, circle, png } from "../src/raster.ts";
import type { TestWorker } from "./harness.ts";

/** How many pictures this process has drawn: each one's number, written into its top row, makes its PNG differ from every other's. */
let drawn = 0;

/**
 * A field of `field` with three circles of `spots` at its right, FACE_WIDTH by FACE_HEIGHT, as the PNG the Worker's own writer makes: 8-bit RGB.
 * Every call gives other bytes, as a new code may not take a picture another face has (#1688): the red of the first 20 pixels of the top row
 * is one level off the field's (one more, or one less at 255) where a bit of the call's number is set. The same calls in the same order give the same pictures.
 */
async function picture(field: Colour, spots: Colour, width = FACE_WIDTH, height = FACE_HEIGHT): Promise<Uint8Array> {
  const canvas = new Canvas(width, height, field);
  for (const [x, y, r] of [[0.8, 0.55, 0.22], [0.66, 0.3, 0.08], [0.9, 0.2, 0.05]] as const) canvas.fill([circle(x * width, y * height, r * height)], spots);
  const number = ++drawn;
  for (let bit = 0; bit < 20; bit++) if (number & (1 << bit)) canvas.rgb[bit * 3] = field[0] < 255 ? field[0] + 1 : field[0] - 1;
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

/** The colour of this hue (degrees), saturation and lightness (0 to 1). */
function hsl(hue: number, saturation: number, lightness: number): Colour {
  const at = (n: number): number => {
    const k = (n + hue / 30) % 12;
    return Math.round(255 * (lightness - saturation * Math.min(lightness, 1 - lightness) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [at(0), at(8), at(4)];
}

/**
 * Lists every face the example cards of the home page and /why have
 * (src/pages/example-faces.ts) and makes lily the default one; throws if one
 * is not taken. Each is a picture of its own colour on which its words can be
 * read, light and dark in turn along the row, so that neighbours differ.
 */
export async function listExampleFaces(worker: TestWorker): Promise<void> {
  const done = (what: string, setting: unknown): void => {
    if (setting !== "done") throw new Error(`${what}: ${JSON.stringify(setting)}`);
  };
  const category = "example-faces";
  done(category, await worker.faces.setCategory(category, category, 1, []));
  for (const [i, code] of [...new Set<string>([...ROW_FACES, ...DECK_FACES, ...COMMENT_FACES, "lily"])].entries()) {
    const light = i % 2 === 0;
    // The golden angle: no two hues of the list are the same, and those that follow each other are far apart.
    const hue = (i * 137.5) % 360;
    const drawn = await (light ? picture(hsl(hue, 0.5, 0.9), hsl(hue, 0.45, 0.76)) : picture(hsl(hue, 0.4, 0.15), hsl(hue, 0.35, 0.32)));
    const listing = await worker.faces.list({ code, name: code, credit: "島民證明提供", creditUrl: "", ink: light ? "dark" : "light", shade: false, licence: "repository", designer: "official", series: null }, [category], drawn);
    if (!listing.listed) throw new Error(`${code} was not listed: ${JSON.stringify(listing)}`);
  }
  done("the default face", await worker.faces.setDefault("lily"));
}

export function chunk(type: string, data: Uint8Array): Buffer {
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
export function encodePng(o: { width: number; height: number; colourType: number; depth?: number; interlace?: number; rows: readonly Uint8Array[]; filters?: readonly number[]; extra?: readonly Buffer[]; idat?: (data: Buffer) => readonly Uint8Array[] }): Uint8Array {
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
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), ...(o.extra ?? []), ...(o.idat ?? ((data) => [data]))(deflateSync(Buffer.from(raw))).map((data) => chunk("IDAT", data)), chunk("IEND", new Uint8Array(0))]));
}

/** A chunk that says nothing of the pixels, for `encodePng`'s `extra`: text. */
export const textChunk = (): Buffer => chunk("tEXt", Buffer.from("Comment\0a test", "latin1"));
