// The list of faces (#687, 定了的, 6 to 9; README.md, "卡面的清單"): the
// faces a card can have, each a picture a maintainer listed. One object for
// the environment keeps it in SQLite, apart from the proof log's object:
// the list is not computed from the proof log, and neither a rebuild from
// the proof log nor clearing the test log (which gives that object a new
// name) changes it.
//
// - Listing a face (`listFace`) is one action, whoever asks for it: the
//   admin's page of faces now (admin/), the designers' back end later
//   (#764). It checks the fields and the picture (face-check.ts), stores
//   the picture in the data bucket under its SHA-256, and only then adds the
//   face to the list. What does not pass is not listed, and the answer says
//   which check it was.
// - A face's code is a face ID (spec/scope.md, "Face ID"): it is in the
//   face's like scope string. A code that a face of the list has, listed or
//   unlisted, is never another face's; a face listed with no code gets one
//   the server makes.
// - A listed face is never changed: no method here writes its picture, name
//   or credit again. To change one, a maintainer lists a new face and
//   unlists the old one.
// - A picture's key is its SHA-256 (`faceKey`), and it is written only if
//   nothing is there: what is at a key never changes. A file that is there
//   already is the same picture, by its name.
// - Every listing and unlisting adds a line to a public file of the data
//   bucket, FACES_KEY, first (append-line.ts): the list is what the lines,
//   read from the first, come to (face-list.ts, `facesOfLines`).
// - Unlisting keeps the row, and which card chose the face is not this
//   object's but the proof log's (proof-log.ts, `card_faces`): a card that
//   chose an unlisted face shows the default one (`shown`), and the face it
//   chose again once that is listed again.
// - The categories, the row under "你的島民證明" and which face is the
//   default are settings beside the list: a maintainer changes them at any
//   time, and they are in no public file.
//
// What a face is and what its fields may be is face-list.ts.
import { DurableObject } from "cloudflare:workers";
import { now } from "#target";
import { appendLine, inTime } from "./append-line.ts";
import { faceContrast, tooFaint } from "./face-check.ts";
import { pageCopyOf } from "./face-copies.ts";
import { CATEGORY_NAME_MOST, FACES_CACHE, FACES_KEY, FACES_TYPE, FACE_CACHE, FACE_HEIGHT, FACE_MOST_BYTES, FACE_WIDTH, type Face, type FaceFields, type FaceLine, type FacesNow, type Ink, type Licence, type ListRefusal, type Listing, type Relisting, SERIES_NAME_MOST, type Series, type SeriesMade, type Setting, type TypedFields, faceKey, facePageCopyKey, facesOfLines, generatedSeriesCode, isCode, isSeriesCode, isServerCategory, isWords, listLine, sameFace, seriesOfLines, unusedCode, wrongField } from "./face-list.ts";
import { isDesigner } from "./generated-id.ts";
import { type PictureFace, pictureFaceOf } from "./pages/proof-card.ts";
import { PngRefused, readPng } from "./png-read.ts";
import type { Pixels } from "./raster.ts";

/** The name of the one object (`idFromName`). */
export const FACES_OBJECT = "faces";

/** Now, as the lines of the public file and the list write a time: UTC, to the second. */
const thisSecond = (): string => `${now().toISOString().slice(0, 19)}Z`;

interface FaceRow extends Record<string, SqlStorageValue> {
  code: string;
  name: string;
  credit: string;
  credit_url: string;
  ink: string;
  shade: number;
  sha256: string;
  licence: string;
  political: number;
  designer: string | null;
  series: string | null;
  listed_at: string;
  unlisted_at: string | null;
}

type SeriesRow = Series & Record<string, SqlStorageValue>;
const seriesOfRow = (r: SeriesRow): Series => ({ code: r.code, designer: r.designer, name: r.name });
const faceOfRow = (r: FaceRow): Face => ({ code: r.code, name: r.name, credit: r.credit, creditUrl: r.credit_url, ink: r.ink as Ink, shade: r.shade === 1, licence: r.licence as Licence, political: r.political === 1, designer: r.designer, series: r.series, sha256: r.sha256, listedAt: r.listed_at, unlistedAt: r.unlisted_at });

/** A setting that is not taken: thrown inside the transaction that would have made it, which is then undone. */
class NotSet extends Error {
  readonly why: Exclude<Setting, "done">;
  constructor(why: Exclude<Setting, "done">) {
    super(why);
    this.why = why;
  }
}

const TABLES = [
  // The list. No statement of this file changes a row's picture, name or credit once it is there.
  `CREATE TABLE IF NOT EXISTS faces (
     code        TEXT PRIMARY KEY,
     name        TEXT NOT NULL,
     credit      TEXT NOT NULL,
     credit_url  TEXT NOT NULL,
     ink         TEXT NOT NULL,
     shade       INTEGER NOT NULL,
     sha256      TEXT NOT NULL,
     licence     TEXT NOT NULL,
     political   INTEGER NOT NULL,
     listed_at   TEXT NOT NULL,
     unlisted_at TEXT
   ) WITHOUT ROWID`,
  // The series (#919): a row's designer never changes; its name may.
  `CREATE TABLE IF NOT EXISTS series (code TEXT PRIMARY KEY, designer TEXT NOT NULL, name TEXT NOT NULL) WITHOUT ROWID`,
  // The settings beside it.
  `CREATE TABLE IF NOT EXISTS categories (code TEXT PRIMARY KEY, name TEXT NOT NULL, position INTEGER NOT NULL) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS category_faces (category TEXT NOT NULL, face TEXT NOT NULL, position INTEGER NOT NULL, PRIMARY KEY (category, face)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS row_faces (face TEXT PRIMARY KEY, position INTEGER NOT NULL) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS default_face (id INTEGER PRIMARY KEY CHECK (id = 1), face TEXT NOT NULL)`,
] as const;

export class Faces extends DurableObject<Env> {
  /** The change that runs now, which the next waits for: a change waits for the bucket, and another must not come in between its line and its row. */
  #changing: Promise<unknown> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    for (const table of TABLES) ctx.storage.sql.exec(table);
    this.addColumns();
  }

  /** An object made before designers were written down (#919) has faces without the two columns: those faces have neither. Protected for the test build's door to it. */
  protected addColumns(): void {
    for (const column of ["designer", "series"]) {
      if (this.ctx.storage.sql.exec("SELECT 1 FROM pragma_table_info('faces') WHERE name = ?", column).toArray().length === 0) this.ctx.storage.sql.exec(`ALTER TABLE faces ADD COLUMN ${column} TEXT`);
    }
  }

  /** The data bucket the public file is in: the test build's is one whose writes it can make fail. */
  protected get bucket(): R2Bucket {
    return this.env.DATA;
  }

  #one<T>(change: () => Promise<T>): Promise<T> {
    const done = this.#changing.then(change);
    this.#changing = done.catch(() => {});
    return done;
  }

  get #sql(): SqlStorage {
    return this.ctx.storage.sql;
  }

  #face(code: string): Face | null {
    const rows = this.#sql.exec<FaceRow>("SELECT * FROM faces WHERE code = ?", code).toArray();
    return rows.length === 0 ? null : faceOfRow(rows[0]!);
  }

  /** Everything the object keeps. */
  now(): FacesNow {
    const sql = this.#sql;
    const faces = sql.exec<FaceRow>("SELECT * FROM faces ORDER BY code").toArray().map(faceOfRow);
    const members = sql.exec<{ category: string; face: string }>("SELECT category, face FROM category_faces ORDER BY category, position, face").toArray();
    const categories = sql
      .exec<{ code: string; name: string; position: number }>("SELECT code, name, position FROM categories ORDER BY position, code")
      .toArray()
      .map((c) => ({ code: c.code, name: c.name, position: c.position, faces: members.filter((m) => m.category === c.code).map((m) => m.face) }));
    const row = sql.exec<{ face: string }>("SELECT face FROM row_faces ORDER BY position, face").toArray().map((r) => r.face);
    const set = sql.exec<{ face: string }>("SELECT face FROM default_face WHERE id = 1").toArray();
    const series = sql.exec<SeriesRow>("SELECT code, designer, name FROM series ORDER BY code").toArray().map(seriesOfRow);
    return { faces, categories, row, defaultFace: set[0]?.face ?? null, series };
  }

  /**
   * The face a card is drawn with: the one it chose (`chosen`, a code, or
   * null for none) if that is listed now, or else the default one if that
   * is; null for the one the Worker draws itself.
   */
  shown(chosen: string | null): PictureFace | null {
    for (const code of [chosen, this.now().defaultFace]) {
      if (code === null) continue;
      const face = this.#face(code);
      if (face !== null && face.unlistedAt === null) return pictureFaceOf(face);
    }
    return null;
  }

  /** The face of this code as a card is drawn with it, if it is listed now; null if it is not (never listed, or unlisted). A card may choose only a face this gives (api.ts, `postCardFace`), and a like is taken only of such a face (`postLike`). */
  listed(code: string): PictureFace | null {
    const face = this.#face(code);
    return face === null || face.unlistedAt !== null ? null : pictureFaceOf(face);
  }

  /** Whether the face of this code is a political one, if it is listed now; null if it is not listed. What choosing a face asks of the list (api.ts, `postCardFace`): a political face is chosen only with a permit just issued (proof-log.ts, `chooseFace`). */
  inList(code: string): { political: boolean } | null {
    const face = this.#face(code);
    return face === null || face.unlistedAt !== null ? null : { political: face.political };
  }

  /** A code no face of the list has, for a face that is listed with none (face-list.ts, `generatedCode`). */
  freshCode(): string {
    return unusedCode((code) => this.#face(code) !== null);
  }

  #series(code: string): Series | null {
    const rows = this.#sql.exec<SeriesRow>("SELECT code, designer, name FROM series WHERE code = ?", code).toArray();
    return rows.length === 0 ? null : seriesOfRow(rows[0]!);
  }

  /** What keeps a face of this code, by `designer`, from being listed in `series` and `categories` before its picture is looked at, or null: the answer `add` would give for them now. A face goes into a series of its own designer only. */
  mayAdd(code: string, designer: string, series: string | null, categories: readonly string[]): ListRefusal | null {
    if (this.#face(code) !== null) return "code_taken";
    if (series !== null && this.#series(series)?.designer !== designer) return "series";
    if (categories.length === 0 || new Set(categories).size !== categories.length) return "categories";
    const there = new Set(this.now().categories.map((c) => c.code));
    return categories.every((c) => there.has(c)) ? null : "categories";
  }

  /**
   * Lists a face whose fields and picture `listFace` checked, at the end of
   * each of `categories`: the line first, then the row. Only `listFace`
   * calls it.
   */
  add(fields: FaceFields, sha256: string, categories: readonly string[]): Promise<Listing> {
    return this.#one(async () => {
      const wrong = wrongField(fields) ?? (/^[0-9a-f]{64}$/.test(sha256) ? null : "damaged") ?? this.mayAdd(fields.code, fields.designer, fields.series, categories);
      if (wrong !== null) return { listed: false, why: wrong };
      const time = thisSecond();
      const { code, name, credit, creditUrl, ink, shade, licence, political, designer, series } = fields;
      const face: Face = { code, name, credit, creditUrl, ink, shade, licence, political, designer, series, sha256, listedAt: time, unlistedAt: null };
      // A line of this code that is in the file although its face is not in the list (written while the object could not
      // tell, append-line.ts) holds the code to that line's face: the same fields list it, any other is refused, so that
      // the file never lists one code with two faces.
      const inFile = await this.#inFile(code);
      if (inFile === "not_read") return { listed: false, why: "not_written" };
      if (inFile !== null && !sameFace(inFile, face)) return { listed: false, why: "code_taken" };
      if (!(await this.#line(listLine(time, face)))) return { listed: false, why: "not_written" };
      this.ctx.storage.transactionSync(() => {
        this.#sql.exec("INSERT INTO faces (code, name, credit, credit_url, ink, shade, sha256, licence, political, designer, series, listed_at, unlisted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)", code, name, credit, creditUrl, ink, shade ? 1 : 0, sha256, licence, political ? 1 : 0, designer, series, time);
        for (const category of categories) this.#sql.exec("INSERT INTO category_faces (category, face, position) VALUES (?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM category_faces WHERE category = ?))", category, code, category);
      });
      console.log(JSON.stringify({ event: "face_listed", code }));
      return { listed: true, face };
    });
  }

  /** Unlists a face: its line, then its row. The cards that chose it show the default one from then on. */
  unlist(code: string): Promise<Relisting> {
    return this.#one(async () => {
      const face = this.#face(code);
      if (face === null) return "unknown";
      if (face.unlistedAt !== null) return "unchanged";
      const time = thisSecond();
      if (!(await this.#line({ time, action: "unlist", code }))) return "not_written";
      this.#sql.exec("UPDATE faces SET unlisted_at = ? WHERE code = ?", time, code);
      console.log(JSON.stringify({ event: "face_unlisted", code }));
      return "done";
    });
  }

  /** Lists again a face that was unlisted, as it was: its line, with the same fields, then its row. */
  relist(code: string): Promise<Relisting> {
    return this.#one(async () => {
      const face = this.#face(code);
      if (face === null) return "unknown";
      if (face.unlistedAt === null) return "unchanged";
      const time = thisSecond();
      if (!(await this.#line(listLine(time, face)))) return "not_written";
      this.#sql.exec("UPDATE faces SET listed_at = ?, unlisted_at = NULL WHERE code = ?", time, code);
      console.log(JSON.stringify({ event: "face_listed", code, again: true }));
      return "done";
    });
  }

  /**
   * Makes a series of `designer`'s with this name, under a code the server
   * makes: its line, then its row. A designer has one series of a name:
   * making it again gives the one that is there, and writes nothing. So
   * does a line of it that is in the file although its series is not here
   * (written while the object could not tell, append-line.ts): trying
   * again makes that line's series, and the file has no second one.
   * Naming one that is there again (`nameSeries`) is the same line with
   * the new name.
   */
  makeSeries(designer: string, name: string): Promise<SeriesMade> {
    return this.#one(async () => {
      if (!isDesigner(designer)) return { made: false, why: "designer" };
      if (!isWords(name, SERIES_NAME_MOST)) return { made: false, why: "name" };
      const here = this.#sql.exec<SeriesRow>("SELECT code, designer, name FROM series WHERE designer = ? AND name = ?", designer, name).toArray()[0];
      if (here !== undefined) return { made: true, series: seriesOfRow(here) };
      const inFile = await this.#seriesInFile();
      if (inFile === "not_read") return { made: false, why: "not_written" };
      const written = inFile.find((s) => s.designer === designer && s.name === name && this.#series(s.code) === null);
      // A code that is in the file holds it, whether its series is here or not.
      const code = written?.code ?? unusedCode((c) => this.#series(c) !== null || inFile.some((s) => s.code === c), generatedSeriesCode);
      if (written === undefined && !(await this.#line({ time: thisSecond(), action: "series", code, designer, name }))) return { made: false, why: "not_written" };
      this.#sql.exec("INSERT INTO series (code, designer, name) VALUES (?, ?, ?)", code, designer, name);
      console.log(JSON.stringify({ event: "series_made", code }));
      return { made: true, series: { code, designer, name } };
    });
  }

  /** Gives the series `code` another name: its line, then its row. Whose it is does not change, nor any face. */
  nameSeries(code: string, name: string): Promise<SeriesMade> {
    return this.#one(async () => {
      const series = this.#series(code);
      if (series === null) return { made: false, why: "unknown" };
      if (!isWords(name, SERIES_NAME_MOST)) return { made: false, why: "name" };
      if (series.name === name) return { made: true, series };
      if (!(await this.#line({ time: thisSecond(), action: "series", code, designer: series.designer, name }))) return { made: false, why: "not_written" };
      this.#sql.exec("UPDATE series SET name = ? WHERE code = ?", name, code);
      console.log(JSON.stringify({ event: "series_named", code }));
      return { made: true, series: { ...series, name } };
    });
  }

  async #seriesInFile(): Promise<Series[] | "not_read"> {
    try {
      const file = await inTime(this.bucket.get(FACES_KEY));
      return file === null ? [] : seriesOfLines(await inTime(file.text()));
    } catch (e) {
      console.error(JSON.stringify({ event: "face_file_not_read", error: e instanceof Error ? e.name : "unknown" }));
      return "not_read";
    }
  }

  /** The face the public file's lines come to for `code`, null for none, or `not_read` when the file cannot be read. */
  async #inFile(code: string): Promise<Face | null | "not_read"> {
    try {
      const file = await inTime(this.bucket.get(FACES_KEY));
      return file === null ? null : (facesOfLines(await inTime(file.text())).find((f) => f.code === code) ?? null);
    } catch (e) {
      console.error(JSON.stringify({ event: "face_file_not_read", error: e instanceof Error ? e.name : "unknown" }));
      return "not_read";
    }
  }

  async #line(line: FaceLine): Promise<boolean> {
    const failed = await appendLine(this.bucket, FACES_KEY, `${JSON.stringify(line)}\n`, { cacheControl: FACES_CACHE, contentType: FACES_TYPE });
    if (failed !== null) console.error(JSON.stringify({ event: "face_line_not_written", action: line.action, error: failed.name }));
    return failed === null;
  }

  /** A setting, made whole or not at all; afterwards every face of the list is in a category still. */
  #set(change: () => void): Promise<Setting> {
    return this.#one(async () => {
      try {
        this.ctx.storage.transactionSync(() => {
          change();
          const left = this.#sql.exec("SELECT code FROM faces WHERE code NOT IN (SELECT face FROM category_faces) LIMIT 1").toArray();
          if (left.length > 0) throw new NotSet("face_without_category");
        });
        return "done";
      } catch (e) {
        if (e instanceof NotSet) return e.why;
        throw e;
      }
    });
  }

  #known(faces: readonly string[]): void {
    if (new Set(faces).size !== faces.length) throw new NotSet("unknown_face");
    for (const face of faces) if (this.#face(face) === null) throw new NotSet("unknown_face");
  }

  /** Makes the category `code`, or changes it: its name, its place among the categories (they are shown by `position`, then by code), and its faces in order. */
  setCategory(code: string, name: string, position: number, faces: readonly string[]): Promise<Setting> {
    return this.#set(() => {
      // "熱門" is the server's (face-list.ts): no category of the maintainer's has its code.
      if (!isCode(code) || isServerCategory(code)) throw new NotSet("code");
      if (!isWords(name, CATEGORY_NAME_MOST) || !Number.isSafeInteger(position)) throw new NotSet("name");
      this.#known(faces);
      this.#sql.exec("INSERT INTO categories (code, name, position) VALUES (?, ?, ?) ON CONFLICT (code) DO UPDATE SET name = excluded.name, position = excluded.position", code, name, position);
      this.#sql.exec("DELETE FROM category_faces WHERE category = ?", code);
      for (const [i, face] of faces.entries()) this.#sql.exec("INSERT INTO category_faces (category, face, position) VALUES (?, ?, ?)", code, face, i + 1);
    });
  }

  /** Takes the category `code` away. */
  removeCategory(code: string): Promise<Setting> {
    return this.#set(() => {
      if (this.#sql.exec("SELECT 1 FROM categories WHERE code = ?", code).toArray().length === 0) throw new NotSet("unknown_category");
      this.#sql.exec("DELETE FROM categories WHERE code = ?", code);
      this.#sql.exec("DELETE FROM category_faces WHERE category = ?", code);
    });
  }

  /** Sets the row under "你的島民證明": these faces, in this order. */
  setRow(faces: readonly string[]): Promise<Setting> {
    return this.#set(() => {
      this.#known(faces);
      this.#sql.exec("DELETE FROM row_faces");
      for (const [i, face] of faces.entries()) this.#sql.exec("INSERT INTO row_faces (face, position) VALUES (?, ?)", face, i + 1);
    });
  }

  /** Sets the default face, or with null goes back to the one the Worker draws. While the face set is unlisted, the default is that one too (`shown`). */
  setDefault(code: string | null): Promise<Setting> {
    return this.#set(() => {
      if (code === null) this.#sql.exec("DELETE FROM default_face");
      else {
        this.#known([code]);
        this.#sql.exec("INSERT INTO default_face (id, face) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET face = excluded.face", code);
      }
    });
  }
}

/** The one object of the environment. */
export const facesOf = (env: Env): DurableObjectStub<Faces> => env.FACES.get(env.FACES.idFromName(FACES_OBJECT));

const hex = (bytes: ArrayBuffer): string => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Writes `body` at `key` of the bucket only if nothing is there; true once something is. */
async function putOnce(bucket: R2Bucket, key: string, body: Uint8Array): Promise<boolean> {
  try {
    await inTime(bucket.put(key, body, { httpMetadata: { cacheControl: FACE_CACHE, contentType: "image/png" }, onlyIf: new Headers({ "If-None-Match": "*" }) }));
    // Written now, or not written because something was there: either way, is it there?
    return (await inTime(bucket.head(key))) !== null;
  } catch {
    return false;
  }
}

/**
 * Lists a face: the one action that does (see the top of this file). The
 * fields are a maintainer's, as they were typed; `file` is the picture as
 * it was uploaded, which is stored byte for byte. A face with no code gets
 * one no face of the list has, and the answer gives it. In order: the fields, the
 * code and the categories, the file's size and what it is, the words'
 * contrast on it, the two files in the bucket, the line and the row.
 */
export async function listFace(env: Env, fields: TypedFields, categories: readonly string[], file: Uint8Array): Promise<Listing> {
  const faces = facesOf(env);
  const bucket = env.DATA;
  // No code, or an empty one: the server makes one, which the answer gives with the face.
  const typed = fields.code === undefined || fields.code === "" ? { ...fields, code: await faces.freshCode() } : fields;
  const wrong = wrongField(typed);
  if (wrong !== null) return { listed: false, why: wrong };
  const face = typed as FaceFields;
  const early = await faces.mayAdd(face.code, face.designer, face.series, categories);
  if (early !== null) return { listed: false, why: early };
  if (file.length > FACE_MOST_BYTES) return { listed: false, why: "too_large" };
  let picture: Pixels;
  try {
    picture = await readPng(file, FACE_WIDTH, FACE_HEIGHT);
  } catch (e) {
    if (e instanceof PngRefused) return { listed: false, why: e.why };
    throw e;
  }
  const sha256 = hex(await crypto.subtle.digest("SHA-256", file));
  const contrasts = faceContrast(pictureFaceOf({ ...face, sha256 }), picture);
  if (tooFaint(contrasts).length > 0) return { listed: false, why: "contrast", contrasts };
  if (!(await putOnce(bucket, faceKey(sha256), file)) || !(await putOnce(bucket, facePageCopyKey(sha256), await pageCopyOf(picture)))) {
    console.error(JSON.stringify({ event: "face_picture_not_written", code: face.code }));
    return { listed: false, why: "not_written" };
  }
  return faces.add(face, sha256, categories);
}
