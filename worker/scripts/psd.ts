// Writes a layered Photoshop document (PSD): the template for a face's
// artist (face-template.ts) is one, for the tools artists draw in to open.
// Only what the template needs: 8-bit RGB, layers with transparency, one
// level of groups, names in Unicode, the resolution, every channel
// compressed with PackBits (RLE). The format is Adobe's "Photoshop File
// Formats Specification" (https://www.adobe.com/devnet-apps/photoshop/fileformatashtml/).

/** A layer of pixels: four bytes a pixel (red, green, blue, alpha, not premultiplied), the document's size. */
export interface PsdLayer {
  readonly kind: "pixels";
  readonly name: string;
  readonly visible: boolean;
  readonly rgba: Uint8Array;
}

/** A group of layers, the topmost first. */
export interface PsdGroup {
  readonly kind: "group";
  readonly name: string;
  readonly visible: boolean;
  readonly layers: readonly PsdLayer[];
}

/** A document: its size, its resolution, its layers and groups the topmost first, and what it looks like flattened (three bytes a pixel). */
export interface PsdDocument {
  readonly width: number;
  readonly height: number;
  readonly dpi: number;
  readonly layers: readonly (PsdLayer | PsdGroup)[];
  readonly composite: Uint8Array;
}

/** Bytes written one after the other, big-endian. */
class Writer {
  private readonly parts: Uint8Array[] = [];
  length = 0;

  bytes(b: Uint8Array): this {
    this.parts.push(b);
    this.length += b.length;
    return this;
  }

  private number(n: number, size: 1 | 2 | 4, signed: boolean): this {
    const b = new Uint8Array(size);
    const v = new DataView(b.buffer);
    if (size === 1) v.setUint8(0, n);
    else if (size === 2) signed ? v.setInt16(0, n) : v.setUint16(0, n);
    else signed ? v.setInt32(0, n) : v.setUint32(0, n);
    return this.bytes(b);
  }

  u8 = (n: number): this => this.number(n, 1, false);
  u16 = (n: number): this => this.number(n, 2, false);
  i16 = (n: number): this => this.number(n, 2, true);
  u32 = (n: number): this => this.number(n, 4, false);
  i32 = (n: number): this => this.number(n, 4, true);
  ascii = (s: string): this => this.bytes(new Uint8Array([...s].map((c) => c.charCodeAt(0))));

  /** A block whose length, in four bytes, comes before it, made longer to a multiple of `pad` with zeros. */
  block(write: (w: Writer) => void, pad = 1): this {
    const inner = new Writer();
    write(inner);
    while (inner.length % pad !== 0) inner.u8(0);
    return this.u32(inner.length).bytes(inner.done());
  }

  done(): Uint8Array {
    const out = new Uint8Array(this.length);
    let at = 0;
    for (const p of this.parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  }
}

/** A row in PackBits: runs of one byte repeated, and stretches of bytes as they are, each at most 128. */
export function packBits(row: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < row.length) {
    let run = 1;
    while (i + run < row.length && run < 128 && row[i + run] === row[i]) run++;
    if (run >= 2) {
      out.push(257 - run, row[i]!);
      i += run;
      continue;
    }
    const start = i;
    while (i < row.length && i - start < 128 && !(i + 1 < row.length && row[i + 1] === row[i])) i++;
    out.push(i - start - 1, ...row.subarray(start, i));
  }
  return new Uint8Array(out);
}

/** One channel of `pixels` (`bytes` a pixel, the channel at `offset`), compressed: the compression (1, RLE), each row's length, the rows. */
function channel(pixels: Uint8Array, width: number, height: number, bytes: number, offset: number): { counts: number[]; rows: Uint8Array[] } {
  const counts: number[] = [];
  const rows: Uint8Array[] = [];
  const row = new Uint8Array(width);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) row[x] = pixels[(y * width + x) * bytes + offset]!;
    const packed = packBits(row);
    counts.push(packed.length);
    rows.push(packed);
  }
  return { counts, rows };
}

/** A layer record as the file lists them, bottom first: pixels, or one end of a group. */
type Record =
  | { kind: "pixels"; layer: PsdLayer }
  | { kind: "group-end" }
  | { kind: "group"; group: PsdGroup };

/** A name in the layer record: a Pascal string, made longer to a multiple of four; non-ASCII characters as "?" (the Unicode name is in its own block). */
function pascalName(w: Writer, name: string): void {
  const ascii = [...name].map((c) => (c.charCodeAt(0) < 128 ? c : "?")).join("").slice(0, 255);
  const n = 1 + ascii.length;
  w.u8(ascii.length).ascii(ascii);
  for (let i = n; i % 4 !== 0; i++) w.u8(0);
}

/** An additional block of a layer: its signature, key and data. */
function extra(w: Writer, key: string, write: (w: Writer) => void): void {
  w.ascii("8BIM").ascii(key).block(write, 2);
}

/** The document as a PSD. */
export function psd(doc: PsdDocument): Uint8Array {
  const { width, height } = doc;
  const records: Record[] = [];
  for (const item of [...doc.layers].reverse()) {
    if (item.kind === "pixels") records.push({ kind: "pixels", layer: item });
    else {
      records.push({ kind: "group-end" });
      for (const layer of [...item.layers].reverse()) records.push({ kind: "pixels", layer });
      records.push({ kind: "group", group: item });
    }
  }
  const empty = new Uint8Array(width * height * 4);
  const out = new Writer();

  // The header: RGB, eight bits a channel, three channels in the flattened image.
  out.ascii("8BPS").u16(1).bytes(new Uint8Array(6)).u16(3).u32(height).u32(width).u16(8).u16(3);
  // No colour mode data.
  out.u32(0);
  // The resources: the resolution (1005), so the tool shows the size the card is printed at.
  out.block((w) => {
    w.ascii("8BIM").u16(1005).u16(0);
    w.block((r) => {
      for (let i = 0; i < 2; i++) r.u32(doc.dpi * 65536).u16(1).u16(1);
    }, 2);
  });
  // The layers.
  out.block((section) => {
    section.block((info) => {
      info.i16(records.length);
      const data: { counts: number[]; rows: Uint8Array[] }[][] = [];
      for (const r of records) {
        const pixels = r.kind === "pixels" ? r.layer.rgba : empty;
        const name = r.kind === "pixels" ? r.layer.name : r.kind === "group" ? r.group.name : "</Layer group>";
        const visible = r.kind === "pixels" ? r.layer.visible : r.kind === "group" ? r.group.visible : true;
        // The pixels of every layer cover the whole document; a group's two ends have none.
        const channels = r.kind === "pixels" ? [3, 0, 1, 2].map((offset) => channel(pixels, width, height, 4, offset)) : [];
        data.push(channels);
        if (r.kind === "pixels") info.i32(0).i32(0).i32(height).i32(width);
        else info.i32(0).i32(0).i32(0).i32(0);
        const ids = [-1, 0, 1, 2];
        info.u16(4);
        for (let c = 0; c < 4; c++) {
          const ch = channels[c];
          info.i16(ids[c]!).u32(ch === undefined ? 2 : 2 + 2 * height + ch.rows.reduce((n, row) => n + row.length, 0));
        }
        info.ascii("8BIM").ascii(r.kind === "group" ? "pass" : "norm").u8(255).u8(0);
        // Flags: bit 1 is a hidden layer; bit 3 says bit 4 means something; bit 4, a group's end has no pixels that matter.
        info.u8((visible ? 0 : 2) | (r.kind === "pixels" ? 0 : 8 | 16)).u8(0);
        info.block((x) => {
          x.u32(0); // no mask
          x.u32(0); // no blending ranges
          pascalName(x, name);
          extra(x, "luni", (u) => {
            u.u32(name.length);
            for (let i = 0; i < name.length; i++) u.u16(name.charCodeAt(i));
          });
          // An open folder (1): the group's layers are listed when the file is opened. Whether it is shown is its flags'.
          if (r.kind === "group") extra(x, "lsct", (g) => g.u32(1));
          if (r.kind === "group-end") extra(x, "lsct", (g) => g.u32(3));
        });
      }
      for (const channels of data) {
        if (channels.length === 0) {
          for (let c = 0; c < 4; c++) info.u16(0);
          continue;
        }
        for (const ch of channels) {
          info.u16(1);
          for (const n of ch.counts) info.u16(n);
          for (const row of ch.rows) info.bytes(row);
        }
      }
    }, 2);
    section.u32(0); // no global mask
  });
  // The flattened image: every row's length for the three channels, then the rows.
  const flat = [0, 1, 2].map((offset) => channel(doc.composite, width, height, 3, offset));
  out.u16(1);
  for (const ch of flat) for (const n of ch.counts) out.u16(n);
  for (const ch of flat) for (const row of ch.rows) out.bytes(row);
  return out.done();
}
