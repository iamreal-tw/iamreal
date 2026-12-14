// The list of faces (#687, 定了的, 6 to 9; README.md, "卡面的清單"): the
// faces a card can have, each a picture a maintainer listed. One object for
// the environment keeps it in SQLite, apart from the proof log's object:
// the list is not computed from the proof log, and neither a rebuild from
// the proof log nor clearing the test log (which gives that object a new
// name) changes it.
//
// - Listing a face (`listFace`) is one action, whoever asks for it: the
//   admin's page of faces (admin/), or the designers' studio when a
//   maintainer approved a work there (for-studio.ts; `listStudioWork`, #771). It checks the fields and the picture (face-check.ts), stores
//   the picture in the data bucket under its SHA-256, and only then adds the
//   face to the list. What does not pass is not listed, and the answer says
//   which check it was.
// - A face's code is a face ID (spec/scope.md, "Face ID"). A code that a face of the list has, listed or
//   unlisted, is never another face's; a face listed with no code gets one
//   the server makes.
// - A listed face is never changed: no method here writes its picture, name
//   or credit again. To change one, a maintainer lists a new face and
//   unlists the old one.
// - A picture's key is its SHA-256 (`faceKey`). The original keeps its
//   exact bytes. Its page copy keeps the same pixels across PNG encoders.
//   From the last unlisting to the next listing, the files are
//   held in the private bucket.
// - Every listing and unlisting adds a line to a public file of the data
//   bucket, FACES_KEY, first (append-line.ts): the list is what the lines,
//   read from the first, come to (face-list.ts, `facesOfLines`).
// - Unlisting keeps the row, and which card chose the face is not this
//   object's but the proof log's (proof-log.ts, `card_faces`): a card that
//   chose an unlisted face shows the default one (`shown`), and the face it
//   chose again once that is listed again.
// - The categories, the row under "你的島民證明" and which face is the
//   default are settings beside the list: a maintainer changes them at any
//   time, including the whole arrangement at once, and they are in no
//   public file. A step that was made already, by a button pressed twice or
//   in another window, is done and changes nothing.
// - Every listed face is in a category (ADR-0043). An unlisted one holds no
//   category: one with no listed face can be taken away, and a face that is
//   in none then is listed again into one (`relist`).
//
// What a face is and what its fields may be is face-list.ts.
import { equalBytes } from "iamreal-protocol/bytes.ts";
import { type Arrangement, type Order, type SavedArrangement, mergeArrangement, orders, sameOrder } from "./arrangement.ts";
import { visibleText } from "./visible-text.ts";
import { DurableObject } from "cloudflare:workers";
import { BASIS_LIMIT, type Decision, type DecisionForm, type FaceHistory, type RemovalActor, held, isSubmission, isViolation, restrictionOf } from "./face-hold.ts";
import { now } from "#target";
import { type AdminFaces, mayOpenTopic } from "./studio-topics.ts";
import { appendLine, inTime } from "./append-line.ts";
import { type BlockContrast, faceContrast, tooFaint } from "./face-check.ts";
import { pageCopyOf } from "./face-copies.ts";
import { CATEGORY_NAME_MOST, OFFICIAL_CATEGORY, FACES_CACHE, FACES_KEY, FACES_TYPE, FACE_CACHE, FACE_HEIGHT, FACE_MOST_BYTES, FACE_WIDTH, PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH, type ContrastRefusal, type DesignerWorks, type Face, type FaceAvailability, type FaceFields, type FaceLine, type FacesNow, type Ink, type Licence, type ListRefusal, type Listing, type Relisting, SERIES_NAME_MOST, type Series, type SeriesMade, type Setting, type Step, type TypedFields, type UnlistReason, archivedFaceKey, faceKey, facePageCopyKey, designersOfLines, facesOfLines, generatedSeriesCode, STARTING_DESCRIPTIONS, isCode, isDescription, isSeriesCode, isServerCategory, isThreadsUsername, isUnlistReason, isWords, listLine, mayBeIn, moved, sameFace, seriesOfLines, threadsProfileUrl, unusedCode, withDesignerCredit, wrongField } from "./face-list.ts";
import { type Shade, SHADE_LEVELS, isShade, readShade, storedShade } from "./face-shade.ts";
import { OFFICIAL, isDesigner } from "./generated-id.ts";
import { proofLogOf } from "./proof-log.ts";
import { type PictureFace, pictureFaceOf } from "./pages/proof-card.ts";
import { PngRefused, readPng } from "./png-read.ts";
import type { Pixels } from "./raster.ts";
import { offeringOperation, type Offering, type OfferingChange, type OfferingChanged, type OfferingNow, type OfferingStatus, seriesOperation, type Organize, type SeriesOffer, type SeriesResult, publicationEdition, renameOperation, topicOperation, type Rename, type RenameStatus, type RelistGrant, type RelistRequest, type RelistQuery, type RelistStatus, unlistOperation, type Unlisting, type UnlistStatus } from "./studio-listing.ts";
import type { CurrentListing, DesignerThreadsChange, ListingQuery, ListingStatus, Publication, PublicationQuery, PublicationStatus, StudioListing, StudioRefusal, StudioWork, Topic, ListedTopics, TopicChange, TopicResult } from "./studio-listing.ts";
import type { CopyPicture, CopyPictureQuery } from "./studio-listing.ts";

// A null setting belongs to a category from before #1497. Match by stable
// code, even if renamed. New categories (including reused codes) start closed.
const LEGACY_TOPICS = new Set(["taiwan", "plants", "animals", "food", "nature", "culture", "other"]);

// The catalogue revision shares the table with faces. No face has an empty code.
const TOPIC_CATALOGUE = "";

/** The name of the one object (`idFromName`). */
export const FACES_OBJECT = "faces";

/** Now, as the lines of the public file and the list write a time: UTC, to the second. */
const thisSecond = (): string => `${now().toISOString().slice(0, 19)}Z`;

/** facesOfLines verifies the current face but does not retain its history.
 * Count only this code's changes in the same snapshot. A lost append can
 * leave duplicate list lines before the SQL commit: use the last one
 * before the first unlisting as the original receipt. */
function listingHistory(text: string, code: string, expected?: number) {
  let renameVersion = 0;
  let nextUpdate: Extract<FaceLine, { action: "update" }> | undefined;
  let at: string | null = null;
  let version = 0;
  let original: Extract<FaceLine, { action: "list" }> | undefined;
  let removed = false;
  for (const raw of text.split("\n")) {
    if (raw === "") continue;
    const line = JSON.parse(raw) as FaceLine;
    if ((line.action !== "list" && line.action !== "unlist" && line.action !== "update") || line.code !== code) continue;
    if (line.action === "update" && renameVersion === expected) nextUpdate = line;
    renameVersion++;
    if (line.action === "update") continue;
    version++;
    if (line.action === "unlist") removed = true;
    else if (!removed) {
      original ??= line;
      at = line.time;
    }
  }
  return { at, version, original, renameVersion, nextUpdate };
}

function seriesOffer(text: string, face: Face): SeriesOffer {
  const codes = new Set<string>();
  let version = 0;
  for (const raw of text.split("\n")) {
    if (!raw) continue;
    const line = JSON.parse(raw) as FaceLine;
    if (line.action === "list" && line.designer === face.designer) codes.add(line.code);
    if (line.action === "series" ? line.designer === face.designer :
        (line.action === "list" || line.action === "update" || line.action === "unlist") && codes.has(line.code)) version++;
  }
  return { version, current: face.series };
}

interface FaceRow extends Record<string, SqlStorageValue> {
  code: string;
  name: string;
  credit: string;
  credit_url: string;
  ink: string;
  shade: number;
  sha256: string;
  licence: string;
  designer: string | null;
  series: string | null;
  listed_at: string;
  unlisted_at: string | null;
}

interface CheckedFile {
  readonly key: string;
  readonly bytes: Uint8Array;
  readonly expected: string;
  readonly existing: R2Object | null;
  readonly current: boolean;
  readonly archived: boolean;
}

interface ListingPicture {
  readonly sha256: string;
  readonly original: Uint8Array;
  readonly pageCopy: Uint8Array;
}

type FaceChange = {
  readonly time: string;
  readonly code: string;
} & (
  | { readonly reason: UnlistReason; readonly basis?: string; readonly actor?: "maintainer" }
  | { readonly reason: "designer_request"; readonly actor: "designer"; readonly operation: string; readonly version: number }
  | { readonly categories: readonly string[]; readonly grant?: RelistGrant }
);

type DesignerRemoval = Extract<FaceChange, { actor: "designer" }>;

function sameListing(stored: Face | undefined, face: Face): boolean {
  return !!stored && sameFace(stored, face) && stored.listedAt === face.listedAt && stored.unlistedAt === face.unlistedAt;
}

type SeriesRow = Series & Record<string, SqlStorageValue>;
const seriesOfRow = (r: SeriesRow): Series => ({ code: r.code, designer: r.designer, name: r.name });
const faceOfRow = (r: FaceRow): Face => ({ code: r.code, name: r.name, credit: r.credit, creditUrl: r.credit_url, ink: r.ink as Ink, shade: storedShade(r.shade)!, licence: r.licence as Licence, designer: r.designer, series: r.series, sha256: r.sha256, listedAt: r.listed_at, unlistedAt: r.unlisted_at });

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
  `CREATE TABLE IF NOT EXISTS designers (designer TEXT PRIMARY KEY, threads TEXT NOT NULL) WITHOUT ROWID`,
  // The series (#919): a row's designer never changes; its name may.
  `CREATE TABLE IF NOT EXISTS series (code TEXT PRIMARY KEY, designer TEXT NOT NULL, name TEXT NOT NULL) WITHOUT ROWID`,
  // The settings beside it.
  `CREATE TABLE IF NOT EXISTS categories (code TEXT PRIMARY KEY, name TEXT NOT NULL, position INTEGER NOT NULL) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS category_faces (category TEXT NOT NULL, face TEXT NOT NULL, position INTEGER NOT NULL, PRIMARY KEY (category, face)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS row_faces (face TEXT PRIMARY KEY, position INTEGER NOT NULL) WITHOUT ROWID`,
  `CREATE INDEX IF NOT EXISTS faces_by_picture ON faces (sha256) WHERE unlisted_at IS NULL`,
  `CREATE TABLE IF NOT EXISTS face_unlistings (id INTEGER PRIMARY KEY, code TEXT NOT NULL, time TEXT NOT NULL, reason TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS face_decisions (id INTEGER PRIMARY KEY, code TEXT NOT NULL, time TEXT NOT NULL, reason TEXT, basis TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS face_decisions_by_code ON face_decisions (code, id DESC)`,
  `CREATE INDEX IF NOT EXISTS face_unlistings_by_code ON face_unlistings (code, id DESC)`,
  `CREATE TABLE IF NOT EXISTS pending_face_change (id INTEGER PRIMARY KEY CHECK (id = 1), change TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS pending_designer_unlistings (code TEXT NOT NULL, time TEXT NOT NULL, change TEXT NOT NULL, PRIMARY KEY (code, time)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS face_picture_jobs (sha256 TEXT UNIQUE NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS face_relistings (
    operation TEXT PRIMARY KEY, code TEXT NOT NULL, designer TEXT NOT NULL, version INTEGER NOT NULL,
    restore_version TEXT NOT NULL, fingerprint TEXT NOT NULL, listed_at TEXT
  ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS topic_versions (code TEXT PRIMARY KEY, revision INTEGER NOT NULL, operation TEXT) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS pending_series_edits (designer TEXT PRIMARY KEY, request TEXT NOT NULL, etag TEXT NOT NULL, offset INTEGER NOT NULL, lines TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS series_receipts (operation TEXT PRIMARY KEY)`,
  `CREATE TABLE IF NOT EXISTS pending_face_rename (code TEXT PRIMARY KEY, request TEXT NOT NULL, line TEXT NOT NULL, etag TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS refused_publications (
    operation TEXT PRIMARY KEY, work TEXT NOT NULL, designer TEXT NOT NULL, revision INTEGER NOT NULL
  ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS face_publications (
    work TEXT PRIMARY KEY, designer TEXT NOT NULL, operation TEXT NOT NULL UNIQUE, revision INTEGER NOT NULL,
    fingerprint TEXT NOT NULL, code TEXT NOT NULL UNIQUE, sha256 TEXT NOT NULL, ink TEXT NOT NULL,
    shade TEXT NOT NULL, licence TEXT NOT NULL, first_at TEXT, appending INTEGER NOT NULL DEFAULT 0
  ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS default_face (id INTEGER PRIMARY KEY CHECK (id = 1), face TEXT NOT NULL)`,
  // The terms a designer's face is licensed under: the SHA-256 of their text, written with its first listing and never changed.
  // A face listed before this table, or not by the studio, has no row: nothing here says it accepted these terms.
  `CREATE TABLE IF NOT EXISTS face_terms (code TEXT PRIMARY KEY, terms TEXT NOT NULL) WITHOUT ROWID`,
  // Whether other card holders may choose a face (ADR-0043, 停止提供), in no public line. No row: offered, version 1.
  // `stopped_by` is who stopped it, null while it is offered. A designer's change leaves its operation as the receipt.
  `CREATE TABLE IF NOT EXISTS face_offering (code TEXT PRIMARY KEY, version INTEGER NOT NULL, stopped_by TEXT) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS offering_receipts (operation TEXT PRIMARY KEY, code TEXT NOT NULL) WITHOUT ROWID`,
] as const;

export class Faces extends DurableObject<Env> {
  /** The change that runs now, which the next waits for: a change waits for the bucket, and another must not come in between its line and its row. */
  #changing: Promise<unknown> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    for (const table of TABLES) ctx.storage.sql.exec(table);
    this.addColumns();
  }

  /**
   * An object made before designers were written down (#919) has faces without the two columns: those faces have neither.
   * `work` is the studio's own ID of the work a face was listed for (#771), random digits that say nothing by themselves; null for a
   * face of the admin's. It is in no answer and no line. Protected for the test build's door to it.
   */
  protected addColumns(): void {
    if (!this.#sql.exec("SELECT 1 FROM pragma_table_info('categories') WHERE name = 'submissions'").toArray().length) {
      this.#sql.exec("ALTER TABLE categories ADD COLUMN submissions INTEGER");
    }
    if (!this.#sql.exec("SELECT 1 FROM pragma_table_info('categories') WHERE name = 'description'").toArray().length) {
      this.#sql.exec("ALTER TABLE categories ADD COLUMN description TEXT NOT NULL DEFAULT ''");
      // Only when the column is new: a description the maintainer cleared stays cleared.
      for (const [code, description] of Object.entries(STARTING_DESCRIPTIONS)) {
        this.#sql.exec("UPDATE categories SET description = ? WHERE code = ?", description, code);
      }
    }
    if (!this.#sql.exec("SELECT 1 FROM pragma_table_info('face_unlistings') WHERE name = 'actor'").toArray().length) {
      this.#sql.exec("ALTER TABLE face_unlistings ADD COLUMN actor TEXT");
    }
    if (!this.#sql.exec("SELECT 1 FROM pragma_table_info('face_unlistings') WHERE name = 'operation'").toArray().length) {
      this.#sql.exec("ALTER TABLE face_unlistings ADD COLUMN operation TEXT");
    }
    for (const column of ["designer", "series", "work"]) {
      if (this.ctx.storage.sql.exec("SELECT 1 FROM pragma_table_info('faces') WHERE name = ?", column).toArray().length === 0) this.ctx.storage.sql.exec(`ALTER TABLE faces ADD COLUMN ${column} TEXT`);
    }
  }

  /** The data bucket the public file is in: the test build's is one whose writes it can make fail. */
  protected get bucket(): R2Bucket {
    return this.env.DATA;
  }

  #one<T>(change: () => Promise<T>): Promise<T> {
    const done = this.#changing.then(async () => {
      await this.#recoverSeries();
      await this.#recoverRename();
      await this.#recoverFaceChange();
      return change();
    });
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

  #credited(face: Face): Face {
    const threads = this.#sql.exec<{ threads: string }>("SELECT threads FROM designers WHERE designer = ?", face.designer).toArray()[0]?.threads;
    return withDesignerCredit(face, threads);
  }

  /** The terms each face of a designer was listed under, by code: what it stays licensed under (studio/src/terms.ts). */
  licensedTerms(): Record<string, string> {
    return Object.fromEntries(this.#sql.exec<{ code: string; terms: string }>("SELECT code, terms FROM face_terms ORDER BY code").toArray().map((row) => [row.code, row.terms]));
  }

  /** Everything the object keeps. */
  now(): FacesNow {
    const sql = this.#sql;
    const designers = new Map(sql.exec<{ designer: string; threads: string }>("SELECT designer, threads FROM designers").toArray().map((row) => [row.designer, row.threads]));
    const faces = sql.exec<FaceRow>("SELECT * FROM faces ORDER BY code").toArray().map((row) => withDesignerCredit(faceOfRow(row), designers.get(row.designer ?? "")));
    const members = sql.exec<{ category: string; face: string }>("SELECT category, face FROM category_faces ORDER BY category, position, face").toArray();
    const categories = sql
      .exec<{ code: string; name: string; description: string; position: number }>("SELECT code, name, description, position FROM categories ORDER BY position, code")
      .toArray()
      .map((c) => ({ code: c.code, name: c.name, description: c.description, position: c.position, faces: members.filter((m) => m.category === c.code).map((m) => m.face) }));
    const row = sql.exec<{ face: string }>("SELECT face FROM row_faces ORDER BY position, face").toArray().map((r) => r.face);
    const set = sql.exec<{ face: string }>("SELECT face FROM default_face WHERE id = 1").toArray();
    const series = sql.exec<SeriesRow>("SELECT code, designer, name FROM series ORDER BY code").toArray().map(seriesOfRow);
    return { faces, categories, row, defaultFace: set[0]?.face ?? null, series, stopped: [...this.#stopped()].sort() };
  }

  topics(): Topic[] {
    return this.#sql.exec<{ code: string; name: string; description: string; position: number; submissions: number | null }>(
      "SELECT code, name, description, position, submissions FROM categories ORDER BY position, code",
    ).toArray().filter(({ code, submissions }) =>
      mayOpenTopic(code) && (submissions === null ? LEGACY_TOPICS.has(code) : submissions === 1)
    ).map(({ code, name, description, position }) => ({ code, name, description, position }));
  }

  #openTopics(): Set<string> {
    return new Set(this.topics().map(topic => topic.code));
  }

  /** Reversing an edit must not make an old form valid again. */
  #advanceTopics(code: string, operation: string | null = null): void {
    this.#sql.exec(`INSERT INTO topic_versions VALUES (?, 1, ?)
      ON CONFLICT(code) DO UPDATE SET revision = revision + 1, operation = excluded.operation`, code, operation);
  }

  async #listedTopics(id: string, face: Face, listing: number): Promise<ListedTopics> {
    const choices = this.topics();
    const memberships = new Set(this.#sql.exec<{ category: string }>(
      "SELECT category FROM category_faces WHERE face = ?", face.code).toArray().map(r => r.category));
    const selected = choices.map(t => t.code).filter(code => memberships.has(code));
    const revisions = this.#sql.exec<{ code: string; revision: number; operation: string | null }>(
      "SELECT code, revision, operation FROM topic_versions WHERE code IN (?, ?) ORDER BY code", TOPIC_CATALOGUE, face.code).toArray();
    const snapshot = [id, face.designer, face.code, listing, this.decision(face.code)?.id, revisions, choices, selected];
    const version = await digest(new TextEncoder().encode(JSON.stringify(snapshot)));
    return { choices, selected, version };
  }

  /** Keep closed categories and the position of every retained membership. */
  #replaceTopics(code: string, subjects: readonly string[]): void {
    for (const topic of this.#openTopics()) {
      if (!subjects.includes(topic)) this.#sql.exec("DELETE FROM category_faces WHERE face = ? AND category = ?", code, topic);
    }
    for (const topic of subjects) this.#append(topic, code);
  }

  changeTopics(query: TopicChange): Promise<TopicResult> {
    return this.#one(async () => {
      const { code, designer, subjects } = query;
      const face = this.#face(code);
      const id = await this.#operationOwner(query);
      if (!id || !face || face.designer !== designer || face.unlistedAt !== null || held(this.decision(code)) ||
          this.#pendingChange()?.code === code || this.#pendingRemoval(code) || this.#pendingRename(code)) return "refused";
      const file = await inTime(this.bucket.get(FACES_KEY));
      if (!file) return "unavailable";
      const text = await inTime(file.text());
      const { at, renameVersion } = listingHistory(text, code);
      if (!await this.#verifiedOriginal(id, face, at, text)) return "refused";
      const current = await this.#listedTopics(id, face, renameVersion);
      if (query.version !== current.version) return "stale";
      if (!subjects.length || !subjects.every(c => current.choices.some(t => t.code === c))) return "refused";
      this.ctx.storage.transactionSync(() => {
        this.#replaceTopics(code, subjects);
        this.#advanceTopics(code, query.operation);
      });
      return "saved";
    });
  }

  forAdmin(): AdminFaces & { pending: string[] } {
    const now = this.now();
    const pending = this.#sql.exec<{ code: string }>("SELECT DISTINCT code FROM pending_designer_unlistings").toArray().map(row => row.code);
    const change = this.#pendingChange();
    if (change) pending.push(change.code);
    return { ...now, openTopics: [...this.#openTopics()], pending };
  }

  /** Kept apart from reports and expiring patrol results. The ID protects
   * against a stale release, even when two decisions share a timestamp. */
  decision(code: string): Decision | undefined {
    return this.#sql.exec<Decision>("SELECT id, reason, basis FROM face_decisions WHERE code = ? ORDER BY id DESC LIMIT 1", code).toArray()[0];
  }

  #recordDecision(code: string, time: string, reason: UnlistReason | null, basis: string): void {
    this.#sql.exec("INSERT INTO face_decisions (code, time, reason, basis) VALUES (?, ?, ?, ?)", code, time, reason, basis);
  }

  /** Read status and restrictions together so a concurrent change cannot mix two versions. */
  adminGrid() {
    return { ...this.forAdmin(), reasons: this.unlistReasons() };
  }

  /** Read both copies without finishing an interrupted write. */
  async officialListingStatus(code: string): Promise<"recorded" | "absent" | "public_only" | "unavailable"> {
    const change = this.#changing;
    await change;
    const file = await this.#inFile();
    if (change !== this.#changing || file === "not_read") return "unavailable";
    const recorded = file.find(face => face.code === code);
    const stored = this.#face(code);
    if (stored === null) return recorded ? "public_only" : "absent";
    return sameListing(recorded, stored) ? "recorded" : "unavailable";
  }

  /** Only already recorded actions. The public file keeps earlier listings
   * that the current row no longer has. Private decisions never go into it. */
  async adminHistory(code: string): Promise<FaceHistory | null> {
    if (!this.#sql.exec("SELECT 1 FROM faces WHERE code = ?", code).toArray().length) return null;
    const file = await inTime(this.bucket.get(FACES_KEY));
    if (!file) throw new Error("Missing listing file");
    const text = await inTime(file.text());
    const listings: FaceHistory["listings"] = [];
    for (const raw of text.split("\n")) {
      if (!raw) continue;
      const line = JSON.parse(raw) as FaceLine;
      if ((line.action === "list" || line.action === "unlist") && line.code === code) {
        // A retry can append the same action twice. As in facesOfLines,
        // only the last time of that run is the time of the change.
        if (listings.at(-1)?.action === line.action) listings.pop();
        listings.push({ time: line.time, action: line.action });
      }
    }
    // An append can succeed before the local change is confirmed. Keep
    // the earlier history while the outcome of that last write is unknown.
    if (this.#pendingChange()?.code === code || this.#pendingRemoval(code)) {
      const confirmed = this.#face(code)?.unlistedAt === null ? "list" : "unlist";
      if (listings.at(-1)?.action !== confirmed) listings.pop();
    }
    // Work backwards to match removals even within the same second.
    // Older lines without a private record keep just their public time.
    const removals = this.#sql.exec<{ time: string; reason: UnlistReason | null; actor: RemovalActor }>(
      "SELECT time, reason, actor FROM face_unlistings WHERE code = ? ORDER BY id", code,
    ).toArray();
    for (let i = listings.length - 1; i >= 0; i--) {
      const event = listings[i]!;
      if (event.action === "unlist" && event.time === removals.at(-1)?.time) event.removal = removals.pop();
    }
    const decisions = this.#sql.exec<FaceHistory["decisions"][number]>(
      "SELECT time, reason, basis FROM face_decisions WHERE code = ? ORDER BY id", code,
    ).toArray();
    return { listings, decisions };
  }

  /** The most recent private reason for each face, for the admin page only. */
  unlistReasons() {
    const rows = this.#sql.exec<{ code: string; reason: UnlistReason | null; actor: RemovalActor; id: number | null; decision: UnlistReason | null; basis: string }>(
      `SELECT f.code, u.reason, u.actor, d.id, d.reason AS decision, d.basis
       FROM faces f
       LEFT JOIN face_unlistings u ON u.id = (SELECT MAX(id) FROM face_unlistings WHERE code = f.code) AND u.time = f.unlisted_at
       LEFT JOIN face_decisions d ON d.id = (SELECT MAX(id) FROM face_decisions WHERE code = f.code)
       WHERE f.unlisted_at IS NOT NULL`,
    );
    return Object.fromEntries(rows.toArray().map(({ code, reason, actor, id, decision, basis }) =>
      [code, { reason, actor, decision: id === null ? undefined : { id, reason: decision, basis } }]));
  }

  /** Whether any listed face uses this picture. Several codes may share a hash. */
  hasListedPicture(sha256: string, except = ""): boolean {
    return this.#sql.exec("SELECT 1 FROM faces WHERE sha256 = ? AND unlisted_at IS NULL AND code != ? LIMIT 1", sha256, except).toArray().length !== 0;
  }

  /** Public works and current attribution, read together from the list. */
  designerWorks(designer: string): DesignerWorks | null {
    const sql = this.#sql;
    const threads = sql.exec<{ threads: string }>("SELECT threads FROM designers WHERE designer = ?", designer).toArray()[0]?.threads ?? null;
    if (designer !== OFFICIAL && threads === null) return null;
    // A face whose offering is stopped is no longer shown to choose from (#1690).
    const faces = sql.exec<FaceRow>(
      "SELECT * FROM faces WHERE unlisted_at IS NULL AND designer = ? AND code NOT IN (SELECT code FROM face_offering WHERE stopped_by IS NOT NULL) ORDER BY code",
      designer,
    ).toArray().map(faceOfRow);
    if (faces.length === 0) return null;
    const series = sql.exec<SeriesRow>("SELECT code, designer, name FROM series WHERE designer = ? ORDER BY name, code", designer).toArray().map(seriesOfRow);
    return { threads, faces, series };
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
      if (face !== null && face.unlistedAt === null) return pictureFaceOf(this.#credited(face));
    }
    return null;
  }

  /** The face of this code as a card is drawn with it, if it is listed now; null if it is not (never listed, or unlisted). A card may choose only a face this gives (api.ts, `postCardFace`). */
  listed(code: string): PictureFace | null {
    const face = this.#face(code);
    return face === null || face.unlistedAt !== null ? null : pictureFaceOf(this.#credited(face));
  }

  /**
   * Whether a card can choose the face with this code now: any card, if it is
   * listed and offered; only the card that has it already, if it is listed
   * and its offering is stopped (`kept`); none, if it is not listed.
   */
  choosable(code: string): FaceAvailability {
    const face = this.#face(code);
    if (face === null || face.unlistedAt !== null) return "none";
    return this.offering(code).current.state === "offered" ? "offered" : "kept";
  }

  /** Only a designer's currently listed face has a usage list in the studio. */
  listedDesignerFaceAt(code: string): string | null {
    const face = this.#face(code);
    return face !== null && face.unlistedAt === null && face.designer !== null && face.designer !== OFFICIAL ? face.listedAt : null;
  }

  /** A code no face of the list has, for a face that is listed with none (face-list.ts, `generatedCode`). */
  freshCode(): string {
    return unusedCode((code) => this.#face(code) !== null || this.#reserved(code));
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
    if (!categories.every((c) => this.#isCategory(c))) return "categories";
    return categories.every((c) => mayBeIn(c, designer)) ? null : "official_only";
  }

  #isCategory(code: string): boolean {
    return this.#sql.exec("SELECT 1 FROM categories WHERE code = ?", code).toArray().length > 0;
  }

  /** Puts a face at the end of a category, if it is not in it. */
  #append(category: string, face: string): void {
    this.#sql.exec("INSERT OR IGNORE INTO category_faces (category, face, position) VALUES (?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM category_faces WHERE category = ?))", category, face, category);
  }

  /**
   * Lists a face whose fields and picture `listFace` checked, at the end of
   * each of `categories`: the line first, then the row. Only `listFace`
   * calls it.
   */
  add(fields: FaceFields, picture: ListingPicture, categories: readonly string[]): Promise<Listing> {
    return this.#one(() => this.#add(fields, picture, categories, null));
  }

  async #add(fields: FaceFields, picture: ListingPicture, categories: readonly string[], work: string | null, terms: string | null = null): Promise<Listing> {
    if (this.#reserved(fields.code) && (!work || this.#publication(work)?.code !== fields.code)) return { listed: false, why: "code_taken" };
    const { sha256 } = picture;
    const wrong = wrongField(fields) ?? (/^[0-9a-f]{64}$/.test(sha256) ? null : "damaged") ?? this.mayAdd(fields.code, fields.designer, fields.series, categories);
    if (wrong !== null) return { listed: false, why: wrong };
    const time = thisSecond();
    const { code, name, ink, shade, licence, designer, series } = fields;
    const { credit, creditUrl } = work === null ? fields : withoutCredit(fields);
    const face: Face = { code, name, credit, creditUrl, ink, shade, licence, designer, series, sha256, listedAt: time, unlistedAt: null };
    // A line of this code that is in the file although its face is not in the list (written while the object could not
    // tell, append-line.ts) holds the code to that line's face: the same fields list it, any other is refused, so that
    // the file never lists one code with two faces.
    const inFile = await this.#inFile();
    if (inFile === "not_read") return { listed: false, why: "not_written" };
    const there = inFile.find((f) => f.code === code);
    if (there !== undefined && (there.unlistedAt !== null || !sameFace(there, face))) return { listed: false, why: "code_taken" };
    // An official retry uses the same code and fields. A submission also
    // needs its durable reservation to identify the work that wrote the line.
    const recover = there && (work === null && designer === OFFICIAL || work !== null && this.#publication(work));
    const commit = () => this.#commitListing(recover ? there : face, work, categories, !!recover, terms);
    // A studio listing already published the picture before the attribution.
    return work === null ? this.#withListingPicture(picture, commit) : commit();
  }

  async #commitListing(face: Face, work: string | null, categories: readonly string[], alreadyWritten: boolean, terms: string | null): Promise<Listing> {
    const { code, name, credit, creditUrl, ink, shade, sha256, licence, designer, series, listedAt: time } = face;
    if (!alreadyWritten) {
      if (work) this.#sql.exec("UPDATE face_publications SET appending = 1 WHERE work = ? AND code = ?", work, code);
      if (!await this.#line(listLine(time, face))) return { listed: false, why: "not_written" };
    }
    this.ctx.storage.transactionSync(() => {
      // Existing databases require a value for the retired column.
      this.#sql.exec("INSERT INTO faces (code, name, credit, credit_url, ink, shade, sha256, licence, political, designer, series, work, listed_at, unlisted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, NULL)", code, name, credit, creditUrl, ink, SHADE_LEVELS[shade].storedCode, sha256, licence, designer, series, work, time);
      if (work) this.#sql.exec("UPDATE face_publications SET first_at = ?, appending = 0 WHERE work = ? AND code = ? AND first_at IS NULL", time, work, code);
      if (terms !== null) this.#sql.exec("INSERT OR IGNORE INTO face_terms (code, terms) VALUES (?, ?)", code, terms);
      for (const category of categories) this.#append(category, code);
    });
    console.log(JSON.stringify({ event: "face_listed", code }));
    return { listed: true, face };
  }

  // The picture is checked in the calling Worker, before addWork enters
  // the write queue. Keep the call open on the same object that answers
  // queries, even if another isolate handles the read. No durable marker.
  readonly #listing = new Map<string, number>();

  async whileListing(designer: string, id: string, list: () => Promise<StudioListing>): Promise<StudioListing> {
    const key = `${designer}/${id}`;
    this.#listing.set(key, (this.#listing.get(key) ?? 0) + 1);
    try {
      return await list();
    } finally {
      const left = this.#listing.get(key)! - 1;
      if (left === 0) this.#listing.delete(key);
      else this.#listing.set(key, left);
    }
  }

  /** Do not enter #one: it recovers pending writes. An in-flight change can
   * leave the file ahead of SQL, so only compare a stable snapshot. */
  async listingStatus(query: ListingQuery): Promise<ListingStatus> {
    const change = this.#changing;
    const busy = Symbol();
    if (await Promise.race([change, busy]) === busy) return { result: "processing" };
    const file = await inTime(this.bucket.get(FACES_KEY));
    const text = file === null ? "" : await inTime(file.text());
    if (change !== this.#changing || this.#listing.has(`${query.designer}/${query.id}`)) return { result: "processing" };

    const faces = facesOfLines(text, false);
    const face = this.#ofWork(query.id);
    if (!face) {
      if (query.at !== null || (query.code !== null && this.#face(query.code))) return { result: "unknown" };
      // The public file has no work IDs. Even a matching orphan line is
      // insufficient to claim a face, particularly when works share a PNG.
      for (const f of faces) {
        if (query.code !== null && query.code !== f.code) continue;
        if (f.designer === query.designer && f.sha256 === query.sha256) {
          const row = this.#sql.exec<{ work: string | null }>("SELECT work FROM faces WHERE code = ?", f.code).toArray()[0];
          if (!row) return { result: "partial" };
          if (row.work === null) return { result: "unknown" };
        }
        if (f.code === query.code) return { result: "unknown" };
      }
      return { result: "not_written" };
    }
    if (face.designer !== query.designer || face.sha256 !== query.sha256 || (query.code !== null && face.code !== query.code)) return { result: "unknown" };
    if (this.#pendingChange()?.code === face.code) return { result: "processing" };
    const pending = this.#pendingRemoval(face.code);
    if (pending) return { result: "processing", unlistVersion: pending.version };
    const stored = faces.find((f) => f.code === face.code);
    if (!sameListing(stored, face)) return { result: "partial" };

    const { at, version, original, renameVersion } = listingHistory(text, face.code);
    if (at === null) return { result: "partial" };
    if (query.at !== null && query.at !== at) return { result: "unknown" };
    const first = { code: face.code, series: original?.series ?? null, picture: faceKey(face.sha256), at };
    const current = await this.#restorable(face, query.id, version, at);
    if (change !== this.#changing) return { result: "processing" };
    const active = publicationEdition(this.env) && current.state === "listed" && !held(this.decision(face.code));
    const editable = active && this.#hasOriginal(query.id, face, at);
    const topics = editable ? await this.#listedTopics(query.id, face, renameVersion) : undefined;
    if (change !== this.#changing) return { result: "processing" };
    const canCopy = active && !this.#pendingRename(face.code);
    return { result: "written", first, version, current: canCopy ? { ...current, canCopy: true } : current, offering: this.offering(face.code),
      ...(editable && { organize: seriesOffer(text, face), topics, rename: { version: renameVersion, name: face.name } }) };
  }

  /** No repair or archive access. Discard the read if a writer starts while it is in flight. */
  async copyPublicPicture({ code, designer }: CopyPictureQuery): Promise<CopyPicture> {
    const change = this.#changing;
    await change;
    const face = this.#face(code);
    if (face?.designer !== designer || face.unlistedAt !== null || held(this.decision(code))) return { result: "refused" };
    if (change !== this.#changing || this.#pendingChange()?.code === code || this.#pendingRemoval(code) || this.#pendingRename(code)) {
      return { result: "unavailable" };
    }

    const list = await inTime(this.bucket.get(FACES_KEY));
    const text = list && await inTime(list.text());
    if (!text) return { result: "unavailable" };
    const { at, original } = listingHistory(text, code);
    const first = this.#sql.exec<FirstPublication>("SELECT * FROM face_publications WHERE code = ?", code).toArray()[0];
    if (!original || original.designer !== designer || original.ink !== face.ink || readShade(original.shade) !== face.shade ||
        original.sha256 !== face.sha256 || original.licence !== face.licence ||
        (first && (!matchesFirst(first, face) || first.first_at !== at)) ||
        !sameListing(facesOfLines(text, false).find(entry => entry.code === code), face)) return { result: "unavailable" };

    const file = await inTime(this.bucket.get(faceKey(original.sha256)));
    if (!file || file.size > FACE_MOST_BYTES) return { result: "unavailable" };
    const picture = new Uint8Array(await inTime(file.arrayBuffer()));
    const sha256 = await digest(picture);
    if (sha256 !== original.sha256 || change !== this.#changing) return { result: "unavailable" };
    return { result: "ready", picture, sha256 };
  }

  #lastRemoval(code: string) {
    return this.#sql.exec<{ time: string; reason: string; actor: RemovalActor; operation: string | null }>(
      "SELECT time, reason, actor, operation FROM face_unlistings WHERE code = ? ORDER BY id DESC LIMIT 1", code,
    ).toArray()[0];
  }

  #currentListing(face: Face): CurrentListing {
    if (face.unlistedAt === null) return { state: "listed", at: face.listedAt, canRestore: false };
    const row = this.#lastRemoval(face.code);
    const restriction = restrictionOf(this.decision(face.code));
    const unlisted = { state: "unlisted", at: face.unlistedAt, canRestore: false, ...(restriction && { restriction }) } as const;
    // No actor, no inference from the reason. A hold never replaces the
    // actor of a previous removal, including the designer's own.
    if (row?.time === face.unlistedAt && row.actor === "designer") return { ...unlisted, by: "designer", reason: "requested" };
    if (row?.time !== face.unlistedAt || row.actor !== "maintainer" || !isUnlistReason(row.reason)) return { ...unlisted, by: "unknown", reason: "unknown" };
    const reason = row.reason === "designer_request" ? "requested" :
      row.reason === "curation" || row.reason === "technical" ? row.reason : "review";
    return { ...unlisted, by: "maintainer", reason };
  }

  /** The face that was listed for this work of the studio's, listed now or not; null for none. */
  #ofWork(id: string): Face | null {
    const rows = this.#sql.exec<FaceRow>("SELECT * FROM faces WHERE work = ?", id).toArray();
    return rows.length === 0 ? null : faceOfRow(rows[0]!);
  }

  /**
   * What a work of the studio's comes to as the list and the file are: the face it was listed
   * as before; what keeps it from being listed (the answer `mayAdd` gives,
   * and a code the public file holds); or the code it is listed under. With
   * none given the server makes one, or takes that of a line of this same face that is in
   * the file although its face is not in the list, so that the file has no second one.
   */
  async #place(work: WorkFields, sha256: string, categories: readonly string[]): Promise<{ readonly there: Face } | { readonly why: ListRefusal } | { readonly code: string }> {
    if (this.#publication(work.id) || (work.code && this.#reserved(work.code))) return { why: "code_taken" };
    const there = this.#ofWork(work.id);
    if (there !== null) {
      if (there.designer !== work.designer || (work.code !== null && work.code !== there.code) ||
          there.sha256 !== sha256 || there.ink !== work.ink || there.shade !== work.shade) return { why: "code_taken" };
      return await this.#matchesHistory(there) ? { there } : { why: "not_written" };
    }
    if (!Array.isArray(categories) || !categories.every(isCode)) return { why: "categories" };
    const inFile = await this.#inFile();
    if (inFile === "not_read") return { why: "not_written" };
    // A series that is not there yet has no face, in the list or in the file.
    const named = work.series !== null && "name" in work.series ? this.#seriesNamed(work.designer, work.series.name) : null;
    const series = work.series === null ? null : "code" in work.series ? work.series.code : (named?.code ?? null);
    const isNew = work.series !== null && series === null;
    const written = isNew ? undefined : inFile.find((f) => this.#face(f.code) === null && !this.#reserved(f.code) && (work.code === null || work.code === f.code) && sameFace(f, { ...f, ...withoutCredit(fieldsOf(work, f.code, series)), sha256 }));
    // An orphan can recover an interrupted first append, never a removal.
    if (written && written.unlistedAt !== null) return { why: "code_taken" };
    const code = written?.code ?? work.code ?? this.#availableCode(inFile);
    if (written === undefined && inFile.some((f) => f.code === code)) return { why: "code_taken" };
    const why = this.mayAdd(code, work.designer, series, categories);
    if (why !== null) return { why };
    const open = this.#openTopics();
    return categories.every(c => open.has(c)) ? { code } : { why: "categories" };
  }

  /** What a work of the studio's comes to before its picture is stored: the face it was listed as, what keeps it from being listed, or null. */
  async before(work: WorkFields, sha256: string, categories: readonly string[]): Promise<Face | ListRefusal | null> {
    const place = await this.#place(work, sha256, categories);
    return "there" in place ? place.there : "why" in place ? place.why : null;
  }

  /**
   * Lists a work of the studio's whose fields and picture `listStudioWork`
   * checked, in the series it names, which is made first if its designer has
   * none of that name. Asked for more than once, at the same time or again because
   * the answer was lost, it is one face: the one that is there is given back.
   * Only `listStudioWork` calls it.
   */
  addWork(work: WorkFields, picture: ListingPicture, categories: readonly string[]): Promise<Listing> {
    return this.#one(async () => {
      const place = await this.#place(work, picture.sha256, categories);
      if ("there" in place) return { listed: true, face: place.there };
      if ("why" in place) return { listed: false, why: place.why };
      return this.#writeWork(work, picture, categories, place.code);
    });
  }

  #writeWork(work: WorkFields, picture: ListingPicture, categories: readonly string[], code: string): Promise<Listing> {
    return this.#withListingPicture(picture, async () => {
      let series = work.series !== null && "code" in work.series ? work.series.code : null;
      if (work.series !== null && "name" in work.series) {
        const made = await this.#makeSeries(work.designer, work.series.name);
        if (!made.made) return { listed: false, why: made.why === "not_written" ? "not_written" : "series" };
        series = made.series.code;
      }
      if (!(await this.#ensureDesigner(work.designer, work.threads))) return { listed: false, why: "not_written" };
      return this.#add(fieldsOf(work, code, series), picture, categories, work.id, work.terms);
    });
  }

  /** Publish both files before adding any public attribution or listing. */
  async #withListingPicture(picture: ListingPicture, list: () => Promise<Listing>): Promise<Listing> {
    const { sha256 } = picture;
    let queued = false;
    try {
      const published = await this.#tryPictureChange(sha256, async () => {
        const files = [
          await this.#checkedFile(sha256, { original: picture.original }),
          await this.#checkedFile(sha256, { pageCopy: picture.pageCopy }),
        ];
        if (!this.hasListedPicture(sha256)) {
          this.#queuePictureJob(sha256);
          queued = true;
        }
        await this.#publishPictures(files);
      });
      if (!published) return { listed: false, why: "not_written" };
      const listing = await list();
      if (listing.listed) this.#sql.exec("DELETE FROM face_picture_jobs WHERE sha256 = ?", sha256);
      return listing;
    } finally {
      if (queued && !this.hasListedPicture(sha256)) await this.#finishPictureJob(sha256);
    }
  }

  #publication(id: string): FirstPublication | undefined {
    return this.#sql.exec<FirstPublication>("SELECT * FROM face_publications WHERE work = ?", id).toArray()[0];
  }

  #reserved(code: string): boolean {
    return this.#sql.exec("SELECT 1 FROM face_publications WHERE code = ?", code).toArray().length > 0;
  }

  #ownsOperation(operation: string): boolean {
    return this.#sql.exec("SELECT 1 FROM face_publications WHERE operation = ?", operation).toArray().length > 0;
  }

  /** A read of an empty queue cannot cancel a retry that has yet to arrive.
   * Close a refused operation under the very lock that reserves new codes. */
  finishRefusal({ id, designer, operation, revision }: PublicationQuery): Promise<void> {
    return this.#one(async () => {
      if (this.#publication(id) || this.#ofWork(id) || this.#ownsOperation(operation)) return;
      this.#sql.exec("INSERT OR IGNORE INTO refused_publications VALUES (?, ?, ?, ?)", operation, id, designer, revision);
    });
  }

  /** Check the designer and the open topics both before decoding and in the write queue. */
  async publicationProblem(work: WorkFields, code: string, categories: readonly string[]): Promise<ListRefusal | null> {
    const { designer, series } = work;
    if (series && "name" in series && this.#sql.exec(
      "SELECT 1 FROM series WHERE designer = ? AND name = ? LIMIT 2", designer, series.name,
    ).toArray().length > 1) return "series";
    const why = this.mayAdd(code, designer, series && "code" in series ? series.code : null, categories);
    if (why) return why;
    const open = this.#openTopics();
    if (!categories.every(c => open.has(c))) return "categories";
    const author = this.#sql.exec<{ threads: string }>("SELECT threads FROM designers WHERE designer = ?", designer).toArray()[0];
    const file = await inTime(this.bucket.get(FACES_KEY));
    const written = file && designersOfLines(await inTime(file.text())).get(designer);
    if (author && author.threads !== written) return "not_written";
    return written && written !== work.threads ? "credit" : null;
  }

  #availableCode(file: readonly Face[]): string {
    return unusedCode(c => this.#reserved(c) || this.#face(c) !== null || file.some(f => f.code === c));
  }

  /** A query never enters the recovery queue. A reservation is private
   * evidence of intent, not proof that the public append completed. */
  async publicationStatus(query: PublicationQuery): Promise<PublicationStatus> {
    const { id, designer, operation, revision } = query;
    if (this.#listing.has(`${designer}/${id}`)) return { result: "processing" };
    const saved = this.#publication(id);
    const face = this.#ofWork(id);
    if (!saved) {
      if (face || this.#ownsOperation(operation)) return { result: "unknown" };
      const refused = this.#sql.exec("SELECT 1 FROM refused_publications WHERE work = ? AND operation = ? AND designer = ? AND revision = ?", id, operation, designer, revision);
      return { result: refused.toArray().length ? "refused" : "not_written" };
    }
    if (saved.designer !== designer || saved.operation !== operation || saved.revision !== revision) return { result: "unknown" };
    if (!face) {
      if (saved.first_at || this.#face(saved.code)) return { result: "partial" };
      const file = await this.#inFile();
      if (file === "not_read") return { result: "unavailable" };
      const line = file.find(f => f.code === saved.code);
      if (line && (!matchesFirst(saved, line) || line.unlistedAt !== null || !await this.#intact(line))) return { result: "partial" };
      return { result: "reserved" };
    }
    if (!saved.first_at || !matchesFirst(saved, face) || !await this.#intact(face)) return { result: "partial" };
    return this.listingStatus({ id, designer, sha256: saved.sha256, code: saved.code, at: saved.first_at });
  }

  /** A receipt cannot be recovered by re-uploading a missing file. */
  async #intact(face: Face): Promise<boolean> {
    try {
      const { files } = await this.#storedPictures(face.sha256);
      const missing = files.find(file => !file.existing && (face.unlistedAt === null || !file.archived));
      if (missing) throw new PictureFailure("missing_file", missing.key);
      return true;
    } catch (e) {
      pictureError(face.sha256, e);
      return false;
    }
  }

  /** Reserve before the first public write. Only this operation may use
   * its code, including across eviction or a lost bucket response. */
  publish(work: WorkFields, picture: ListingPicture, categories: readonly string[], grant: PublicationGrant): Promise<Listing> {
    return this.#one(async () => {
      const { designer, id, ink, shade } = work;
      const { operation, revision, fingerprint } = grant;
      const saved = this.#publication(id);
      const face = this.#ofWork(id);
      const conflict = { listed: false, why: "code_taken" } as const;
      const pending = { listed: false, why: "not_written" } as const;
      if (this.#sql.exec("SELECT 1 FROM refused_publications WHERE operation = ?", operation).toArray().length) return conflict;
      if (saved) {
        if (operation !== saved.operation || revision !== saved.revision || fingerprint !== saved.fingerprint ||
            designer !== saved.designer || picture.sha256 !== saved.sha256 || ink !== saved.ink || shade !== saved.shade ||
            saved.licence !== "face-terms") return conflict;
      } else if (face || this.#ownsOperation(operation)) {
        return conflict;
      }
      if (saved && (face || saved.first_at)) {
        if (!face || !saved.first_at || !matchesFirst(saved, face) ||
            !await this.#matchesHistory(face) || !await this.#intact(face)) return pending;
        return { listed: true, face: { ...face, listedAt: saved.first_at } };
      }
      const file = await this.#inFile();
      if (file === "not_read") return pending;

      const code = saved?.code ?? this.#availableCode(file);
      const existing = file.find(f => f.code === code);
      const series = work.series === null ? null : "code" in work.series ? work.series.code : this.#seriesNamed(designer, work.series.name)?.code ?? null;
      if (existing && (!saved || !matchesFirst(saved, existing) || existing.unlistedAt !== null ||
          existing.name !== work.name || existing.series !== series || (work.series && !series))) return conflict;
      const why = await this.publicationProblem(work, code, categories);
      if (why) return saved ? pending : { listed: false, why };
      if (existing) {
        if (!await this.#intact(existing)) return pending;
        return this.#add(fieldsOf(work, code, series), picture, categories, id, work.terms);
      }
      if (!saved) {
        this.#sql.exec(`INSERT INTO face_publications (work, designer, operation, revision, fingerprint, code, sha256, ink, shade, licence)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'face-terms')`, id, designer, operation, revision, fingerprint, code, picture.sha256, ink, shade);
      }
      return this.#writeWork(work, picture, categories, code);
    });
  }

  /** Write the public attribution once. Recover the line if a previous attempt lost its reply. */
  async #ensureDesigner(designer: string, threads: string): Promise<boolean> {
    if (this.#sql.exec("SELECT 1 FROM designers WHERE designer = ?", designer).toArray().length !== 0) return true;
    return (await this.#writeDesigner(designer, threads, false)) === "saved";
  }

  /** Append a new attribution, keeping the public history and every face’s designer number. */
  changeDesignerThreads(designer: string, threads: string): Promise<DesignerThreadsChange> {
    return this.#one(() => this.#writeDesigner(designer, threads, true));
  }

  async #writeDesigner(designer: string, threads: string, replace: boolean): Promise<DesignerThreadsChange> {
    let written: string | undefined;
    try {
      const file = await inTime(this.bucket.get(FACES_KEY));
      written = file === null ? undefined : designersOfLines(await inTime(file.text())).get(designer);
    } catch (e) {
      console.error(JSON.stringify({ event: "face_file_not_read", error: e instanceof Error ? e.name : "unknown" }));
      return "not_written";
    }
    // An already public line can be recovered even if the proof was withdrawn after it was written.
    const latest = replace ? threads : written ?? threads;
    if (written !== latest) {
      if (replace && !(await proofLogOf(this.env).hasCurrentAccount("threads", threads))) return "no_proof";
      if (!(await this.#line({ time: thisSecond(), action: "designer", designer, threads: latest }))) return "not_written";
    }
    this.#sql.exec("INSERT INTO designers (designer, threads) VALUES (?, ?) ON CONFLICT(designer) DO UPDATE SET threads = excluded.threads", designer, latest);
    return "saved";
  }

  #hasOriginal(id: string, face: Face, at: string | null): boolean {
    const first = this.#publication(id);
    return !!first && !!at && matchesFirst(first, face) && first.first_at === at && first.licence === "face-terms";
  }

  async #verifiedOriginal(id: string, face: Face, at: string | null, text: string): Promise<boolean> {
    return this.#hasOriginal(id, face, at) && sameListing(facesOfLines(text, false).find(f => f.code === face.code), face)
      && await this.#intact(face);
  }

  /** Check every requested public name against the same history used for edits. */
  async seriesNames(designer: string, codes: string[]) {
    const file = await inTime(this.bucket.get(FACES_KEY));
    if (!file) return null;
    const groups = new Map(seriesOfLines(await inTime(file.text())).map(s => [s.code, s]));
    const names = [];
    for (const code of codes) {
      const group = groups.get(code);
      const stored = this.#series(code);
      if (!group || group.designer !== designer || stored?.designer !== designer || group.name !== stored.name) return null;
      names.push({ code, name: group.name });
    }
    return names;
  }

  #seriesReceipt(query: Organize): SeriesResult | null {
    if (!this.#sql.exec("SELECT 1 FROM series_receipts WHERE operation = ?", query.operation).toArray().length) return null;
    const code = this.#face(query.code)?.series;
    const group = code && this.#series(code);
    if (code && (!group || group.designer !== query.designer)) return { result: "unavailable" };
    return { result: "written", series: group ? { code: group.code, name: group.name } : null };
  }

  #pendingSeries(designer: string) {
    return this.#sql.exec<{ request: string; etag: string; offset: number; lines: string }>(
      "SELECT request, etag, offset, lines FROM pending_series_edits WHERE designer = ?", designer).toArray()[0];
  }

  /** Verify each original publication, even when the same bytes have several appearances. */
  async #checkMembers(text: string, query: Organize, recovering = false): Promise<boolean> {
    const { code, designer, change } = query;
    const faces = facesOfLines(text, false);
    const members = faces.filter(f => f.code === code || (change.kind === "rename" && f.series === change.series));
    if (!members.some(f => f.code === code)) return false;
    const checked = new Set<string>();
    for (const stored of members) {
      const face = this.#face(stored.code);
      const first = this.#sql.exec<FirstPublication & { work: string }>("SELECT * FROM face_publications WHERE code = ?", stored.code).toArray()[0];
      if (!face || !first || face.designer !== designer || !sameListing(stored, face) ||
          this.#ofWork(first.work)?.code !== stored.code || !this.#hasOriginal(first.work, face, listingHistory(text, face.code).at)) return false;
      if (!recovering && (this.#pendingChange()?.code === face.code || this.#pendingRemoval(face.code) ||
          this.#pendingRename(face.code) || held(this.decision(face.code)))) return false;
      // Shared PNGs need one read per storage state, but each face needs its own receipt.
      const key = face.sha256 + (face.unlistedAt === null ? "/listed" : "/unlisted");
      if (!checked.has(key) && !await this.#intact(face)) return false;
      checked.add(key);
    }
    return true;
  }

  #applySeries(query: Organize, lines: string): void {
    this.ctx.storage.transactionSync(() => {
      for (const raw of lines.trimEnd().split("\n")) {
        const line = JSON.parse(raw) as FaceLine;
        if (line.action === "series") {
          this.#sql.exec(`INSERT INTO series (code, designer, name) VALUES (?, ?, ?)
            ON CONFLICT(code) DO UPDATE SET name = excluded.name WHERE designer = excluded.designer`, line.code, line.designer, line.name);
        } else if (line.action === "update") {
          this.#sql.exec("UPDATE faces SET series = ? WHERE code = ? AND designer = ?", line.series, line.code, query.designer);
        }
      }
      this.#sql.exec("INSERT INTO series_receipts VALUES (?)", query.operation);
      this.#sql.exec("DELETE FROM pending_series_edits WHERE designer = ?", query.designer);
    });
  }

  /** Keep the exact append until it lands or a different conditional write wins. */
  async #recoverSeries(): Promise<void> {
    const pending = this.#sql.exec<{ request: string; etag: string; offset: number; lines: string }>(
      "SELECT request, etag, offset, lines FROM pending_series_edits").toArray();
    if (!pending.length) return;
    const file = await inTime(this.bucket.get(FACES_KEY));
    if (!file) throw new Error("cannot reconcile series without the list");
    const text = await inTime(file.text());
    for (const { request, etag, offset, lines } of pending) {
      if (etag === file.etag) continue;
      const query = JSON.parse(request) as Organize;
      if (!text.startsWith(lines, offset)) {
        this.#sql.exec("DELETE FROM pending_series_edits WHERE designer = ?", query.designer);
        continue;
      }
      // The SQL projection still corresponds to the prefix before this append.
      if (await this.#checkMembers(text.slice(0, offset), query, true)) this.#applySeries(query, lines);
    }
  }

  async organizeStatus(query: Organize): Promise<SeriesResult> {
    if (!await this.#operationOwner(query)) return { result: "refused" };
    await this.#changing;
    const saved = this.#seriesReceipt(query);
    if (saved) return saved;
    const pending = this.#pendingSeries(query.designer);
    if (!pending) return { result: "not_written" };
    return { result: JSON.parse(pending.request).operation === query.operation ? "recover" : "unavailable" };
  }

  async organize(query: Organize): Promise<SeriesResult> {
    const refused = { result: "refused" } as const;
    const unavailable = { result: "unavailable" } as const;
    const id = await this.#operationOwner(query);
    if (!id) return refused;
    return this.#one(async () => {
      const saved = this.#seriesReceipt(query);
      if (saved) return saved;
      const { change, code, designer, version } = query;
      const pending = this.#pendingSeries(designer);
      if (pending && JSON.parse(pending.request).operation !== query.operation) return unavailable;
      const face = this.#ofWork(id);
      if (!face || face.unlistedAt !== null) return refused;
      const file = await inTime(this.bucket.get(FACES_KEY));
      if (!file || (pending && pending.etag !== file.etag)) return unavailable;
      const text = await inTime(file.text());
      const offer = seriesOffer(text, face);
      if (offer.version !== version || !await this.#checkMembers(text, query)) return pending ? unavailable : refused;
      const choices = seriesOfLines(text).filter(s => s.designer === designer);
      const sameName = choices.filter(s => "name" in change && s.name === change.name);
      const target = change.kind === "create" ? sameName[0]?.code : change.series;
      if (change.kind === "create" && sameName.length > 1) return { result: "duplicate" };
      if (target && !choices.some(s => s.code === target)) return refused;
      for (const group of choices) {
        const stored = this.#series(group.code);
        if (!stored || stored.designer !== designer || stored.name !== group.name) return unavailable;
      }
      const time = thisSecond();
      const append: FaceLine[] = [];
      if (change.kind === "rename") {
        if (face.series !== change.series) return refused;
        if (sameName.some(s => s.code !== change.series)) return { result: "duplicate" };
        if (!sameName.length) append.push({ time, action: "series", code: change.series, designer, name: change.name });
      } else {
        let series = target ?? null;
        if (change.kind === "create" && !series) {
          const all = seriesOfLines(text);
          series = unusedCode(c => !!this.#series(c) || all.some(s => s.code === c), generatedSeriesCode);
          append.push({ time, action: "series", code: series, designer, name: change.name });
        }
        if (face.series !== series) append.push({ time, action: "update", code, name: face.name, series });
      }
      const lines = pending?.lines ?? append.map(line => JSON.stringify(line) + "\n").join("");
      if (!lines) {
        this.#sql.exec("INSERT INTO series_receipts VALUES (?)", query.operation);
        return this.#seriesReceipt(query)!;
      }
      if (!pending) this.#sql.exec("INSERT INTO pending_series_edits VALUES (?, ?, ?, ?, ?)",
        designer, JSON.stringify(query), file.etag, text.length, lines);
      try {
        const saved = await this.bucket.put(FACES_KEY, text + lines, {
          onlyIf: { etagMatches: file.etag }, httpMetadata: { cacheControl: FACES_CACHE, contentType: FACES_TYPE },
        });
        if (saved) {
          this.#applySeries(query, lines);
          return this.#seriesReceipt(query)!;
        }
      } catch {
        // A lost reply is not evidence that the conditional PUT failed.
      }
      await this.#recoverSeries();
      return this.#seriesReceipt(query) ?? { result: "recover" };
    });
  }

  async #operationOwner(query: Rename | Unlisting | Organize | TopicChange | OfferingChange): Promise<string | null> {
    const { code, designer, version, operation } = query;
    const row = this.#sql.exec<{ work: string | null }>("SELECT work FROM faces WHERE code = ? AND designer = ?", code, designer).toArray()[0];
    if (!row?.work) return null;
    if ("subjects" in query) return operation === await topicOperation(row.work, query) ? row.work : null;
    if (typeof version !== "number") return null;
    const expected = "action" in query ? offeringOperation(row.work, query)
      : "change" in query ? seriesOperation(row.work, query)
      : "name" in query ? renameOperation(row.work, designer, code, version, query.name)
      : unlistOperation(row.work, designer, code, version);
    return operation === await expected ? row.work : null;
  }

  /** The next line of this face, at a position bound into the operation,
   * is the receipt. Never identify a retry by the current name or time. */
  async #renameState(query: Rename, id: string, writing = false) {
    const { code, version, name } = query;
    const face = this.#ofWork(id);
    if (!face || face.code !== code || face.designer !== query.designer) return { result: "refused" } as const;
    if (this.#pendingChange()?.code === code || this.#pendingRemoval(code)) return { result: "unavailable" } as const;
    const pending = this.#pendingRename(code);
    if (pending && pending.request.operation !== query.operation) return { result: "unavailable" } as const;
    if (pending && !writing) return { result: "recover" } as const;
    const file = await inTime(this.bucket.get(FACES_KEY));
    if (!file || (pending && pending.etag !== file.etag)) return { result: "unavailable" } as const;
    const text = await inTime(file.text());
    const { at, renameVersion, nextUpdate } = listingHistory(text, code, version);
    const written = nextUpdate?.name === name;
    if (!await this.#verifiedOriginal(id, face, at, text)) return { result: written || pending ? "unavailable" : "refused" } as const;
    const latest = { name: face.name, version: renameVersion };
    if (written) return { result: "written", ...latest } as const;
    if (face.unlistedAt !== null || held(this.decision(code))) return { result: "refused" } as const;
    if (version !== renameVersion || name === face.name) return { result: "stale", ...latest } as const;
    return { result: "not_written", file, text, face, pending } as const;
  }

  async renameStatus(query: Rename): Promise<RenameStatus> {
    const id = await this.#operationOwner(query);
    if (!id) return { result: "refused" };
    const change = this.#changing;
    await change;
    const status = await this.#renameState(query, id);
    if (change !== this.#changing) return { result: "unavailable" };
    return status.result === "not_written" ? { result: "not_written" } : status;
  }

  async renameByDesigner(query: Rename): Promise<RenameStatus> {
    const id = await this.#operationOwner(query);
    if (!id) return { result: "refused" };
    return this.#one(async () => {
      const state = await this.#renameState(query, id, true);
      if (state.result !== "not_written") return state;
      const { name, code, version } = query;
      const update: FaceLine = { time: thisSecond(), action: "update", code, name, series: state.face.series };
      const line = state.pending?.line ?? JSON.stringify(update);
      if (!state.pending) this.#sql.exec("INSERT INTO pending_face_rename VALUES (?, ?, ?, ?)", code, JSON.stringify(query), line, state.file.etag);
      // Keep the writer queue until the conditional PUT settles. A timer
      // must not let a delayed write overtake a new name.
      try {
        const saved = await this.bucket.put(FACES_KEY, state.text + line + "\n", {
          onlyIf: { etagMatches: state.file.etag }, httpMetadata: { cacheControl: FACES_CACHE, contentType: FACES_TYPE },
        });
        if (saved) {
          this.#finishRename(query);
          return { result: "written", name, version: version + 1 };
        }
      } catch {
        // A lost acknowledgement is indistinguishable from a failed PUT.
      }
      await this.#recoverRename();
      const checked = await this.#renameState(query, id);
      return checked.result === "not_written" ? { result: "not_written" } : checked;
    });
  }

  #pendingRename(code: string) {
    const row = this.#sql.exec<{ request: string; line: string; etag: string }>(
      "SELECT request, line, etag FROM pending_face_rename WHERE code = ?", code).toArray()[0];
    return row && { request: JSON.parse(row.request) as Rename, line: row.line, etag: row.etag };
  }

  #finishRename({ name, code }: Rename): void {
    this.ctx.storage.transactionSync(() => {
      this.#sql.exec("UPDATE faces SET name = ? WHERE code = ?", name, code);
      this.#sql.exec("DELETE FROM pending_face_rename WHERE code = ?", code);
    });
  }

  async #recoverRename(): Promise<void> {
    const pending = this.#sql.exec<{ code: string }>("SELECT code FROM pending_face_rename").toArray();
    if (!pending.length) return;
    const file = await inTime(this.bucket.get(FACES_KEY));
    if (!file) throw new Error("cannot verify pending rename");
    const text = await inTime(file.text());
    const faces = facesOfLines(text, false);
    for (const { code } of pending) {
      const { request, line, etag } = this.#pendingRename(code)!;
      // A delayed PUT can still win while the original ETag matches.
      if (etag === file.etag) continue;
      const { at, renameVersion, nextUpdate } = listingHistory(text, code, request.version);
      if (JSON.stringify(nextUpdate) !== line) {
        // Another conditional write won. The original PUT can no longer land.
        this.#sql.exec("DELETE FROM pending_face_rename WHERE code = ?", code);
        continue;
      }
      const id = await this.#operationOwner(request);
      const face = this.#face(code);
      // Keep this receipt pending without blocking changes to other faces.
      if (!id || !face || renameVersion !== request.version + 1 ||
          !sameListing(faces.find(f => f.code === code), { ...face, name: request.name }) ||
          !this.#hasOriginal(id, face, at) || !await this.#intact(face)) continue;
      this.#finishRename(request);
    }
  }

  /** Whether other card holders may choose this face now, and the version of that (ADR-0043, 停止提供). */
  offering(code: string): OfferingNow {
    const row = this.#sql.exec<{ version: number; stopped_by: string | null }>("SELECT version, stopped_by FROM face_offering WHERE code = ?", code).toArray()[0];
    if (row === undefined) return { version: 1, current: { state: "offered" } };
    const by = row.stopped_by;
    return { version: row.version, current: by === "designer" || by === "maintainer" ? { state: "stopped", by } : { state: "offered" } };
  }

  /** The codes of the faces whose offering is stopped: drawn on the cards that have them, chosen by no other. */
  #stopped(): Set<string> {
    return new Set(this.#sql.exec<{ code: string }>("SELECT code FROM face_offering WHERE stopped_by IS NOT NULL").toArray().map((row) => row.code));
  }

  /** A stop needs an offered face; a resume, a stopped one, and a designer may resume only a designer's stop. */
  static #mayChange(current: Offering, action: "stop" | "resume", actor: "designer" | "maintainer"): boolean {
    return action === "stop" ? current.state === "offered" : current.state === "stopped" && (actor === "maintainer" || current.by === "designer");
  }

  /** One row, written whole: no line, no picture moves, nothing to recover. */
  #setOffering(code: string, version: number, action: "stop" | "resume", actor: "designer" | "maintainer", operation: string | null): void {
    this.ctx.storage.transactionSync(() => {
      this.#sql.exec(`INSERT INTO face_offering (code, version, stopped_by) VALUES (?, ?, ?)
        ON CONFLICT (code) DO UPDATE SET version = excluded.version, stopped_by = excluded.stopped_by`, code, version, action === "stop" ? actor : null);
      if (operation !== null) this.#sql.exec("INSERT INTO offering_receipts (operation, code) VALUES (?, ?)", operation, code);
    });
    console.log(JSON.stringify({ event: action === "stop" ? "face_offering_stopped" : "face_offering_resumed", code, by: actor }));
  }

  /** What the designer's change is now. Synchronous, so that no other change comes between it and the write. */
  #offeringNow(query: OfferingChange): Exclude<OfferingStatus, { result: "unavailable" }> {
    const { version, current } = this.offering(query.code);
    const receipt = this.#sql.exec("SELECT 1 FROM offering_receipts WHERE operation = ? AND code = ?", query.operation, query.code).toArray().length !== 0;
    if (receipt) return { result: "written", version, offering: current };
    if (!Faces.#mayChange(current, query.action, "designer")) return { result: "refused" };
    if (version !== query.version) return { result: "stale", version, offering: current };
    return { result: "not_written", version, offering: current };
  }

  /** Reads only. */
  async offeringStatus(query: OfferingChange): Promise<OfferingStatus> {
    if (!await this.#operationOwner(query)) return { result: "refused" };
    return this.#offeringNow(query);
  }

  /** A designer stops or resumes the offering of their own face. The same change asked again answers what it came to. */
  async offerByDesigner(query: OfferingChange): Promise<OfferingStatus> {
    if (!await this.#operationOwner(query)) return { result: "refused" };
    const state = this.#offeringNow(query);
    if (state.result !== "not_written") return state;
    this.#setOffering(query.code, state.version + 1, query.action, "designer", query.operation);
    return this.#offeringNow(query);
  }

  /** A maintainer stops or resumes the offering of any face, a designer's stop too (#1546). */
  changeOffering(code: string, action: "stop" | "resume"): OfferingChanged {
    if (this.#face(code) === null) return "unknown";
    const { version, current } = this.offering(code);
    if (!Faces.#mayChange(current, action, "maintainer")) return "unchanged";
    this.#setOffering(code, version + 1, action, "maintainer", null);
    return "done";
  }

  /** A status read cannot enter #one: that would finish an interrupted append. */
  async unlistStatus(query: Unlisting): Promise<UnlistStatus> {
    const id = await this.#operationOwner(query);
    if (!id) return { result: "refused" };
    const change = this.#changing;
    await change;
    const status = await this.#removalStatus(query, id);
    return change === this.#changing ? status : { result: "unavailable" };
  }

  async #removalStatus(query: Unlisting, id: string, writing = false): Promise<UnlistStatus> {
    const { code, operation } = query;
    if (this.#pendingChange()?.code === code) return { result: "unavailable" };
    const pending = this.#pendingRemoval(code);
    if (pending && pending.operation !== operation) return { result: "unavailable" };
    if (pending && !writing) return { result: "recover" };
    const file = await inTime(this.bucket.get(FACES_KEY));
    if (!file) return { result: "unavailable" };
    const text = await inTime(file.text());
    const stored = facesOfLines(text, false).find(f => f.code === code);
    const face = this.#ofWork(id);
    const { at, version } = listingHistory(text, code);
    const first = this.#publication(id);
    if (!face || !at || face.designer !== query.designer || !sameListing(stored, face)
      || (first ? !matchesFirst(first, face) || first.first_at !== at : this.#reserved(code))) return { result: "unavailable" };
    const current = this.#currentListing(face);
    const receipt = this.#sql.exec("SELECT 1 FROM face_unlistings WHERE code = ? AND actor = 'designer' AND operation = ?", code, operation);
    if (receipt.toArray().length) {
      if (!writing && version === query.version + 1 && current.state === "unlisted" && this.#pictureJob(face.sha256)) return { result: "cleanup" };
      return { result: "written", version, current };
    }
    if (current.state !== "listed" || version !== query.version || held(this.decision(code))) return { result: "stale", version, current };
    return { result: "not_written", version, current };
  }

  async unlistByDesigner(query: Unlisting): Promise<UnlistStatus> {
    const id = await this.#operationOwner(query);
    if (!id) return { result: "refused" };
    return this.#one(async () => {
      const status = await this.#removalStatus(query, id, true);
      const face = this.#ofWork(id)!;
      if (status.result === "written" && status.version === query.version + 1 && status.current.state === "unlisted") {
        if (await this.#retryPictureJob(face.sha256) === "picture_not_moved") return { result: "cleanup" };
      }
      if (status.result !== "not_written") return status;
      const { code, operation, version } = query;
      const result = await this.#remove(face, { code, time: thisSecond(), reason: "designer_request", actor: "designer", operation, version });
      if (result !== "done") return { result: "unavailable" };
      return { result: "written", version: version + 1, current: this.#currentListing(this.#face(code)!) };
    });
  }

  async #restorable(face: Face, id: string, version: number, at: string): Promise<CurrentListing> {
    const current = this.#currentListing(face);
    if (current.state !== "unlisted" || current.by !== "designer" || held(this.decision(face.code)) ||
        !publicationEdition(this.env)) return current;
    const first = this.#publication(id);
    if (!first || !matchesFirst(first, face) || first.first_at !== at || first.licence !== "face-terms") return current;
    const removal = this.#lastRemoval(face.code);
    if (removal?.reason !== "designer_request" ||
        removal.operation !== await unlistOperation(id, first.designer, face.code, version - 1)) return current;
    // A release after a hold invalidates even a form opened before the hold.
    const seriesName = face.series ? this.#series(face.series)?.name : null;
    if (seriesName === undefined) return current;
    const open = this.#openTopics();
    const categories = this.#sql.exec<{ category: string }>("SELECT category FROM category_faces WHERE face = ? ORDER BY category", face.code)
      .toArray().map(row => row.category).filter(code => open.has(code));
    const credit = this.#credited(face).credit;
    const edition = [id, face.code, version, current.at, this.decision(face.code)?.id, face.name, face.series,
      seriesName, credit, categories, publicationEdition(this.env)];
    const restoreVersion = await digest(new TextEncoder().encode(JSON.stringify(edition)));
    return { ...current, canRestore: true, restoreVersion, credit, name: face.name, seriesName, categories };
  }

  #relistReceipt(query: RelistQuery) {
    return this.#sql.exec<{ code: string; designer: string; version: number; restore_version: string; fingerprint: string; listed_at: string | null }>(
      "SELECT * FROM face_relistings WHERE operation = ?", query.operation).toArray()[0];
  }

  #recordRelist(grant: RelistRequest, at: string | null) {
    this.#sql.exec("INSERT INTO face_relistings VALUES (?, ?, ?, ?, ?, ?, ?)", grant.operation, grant.code,
      grant.designer, grant.version, grant.restoreVersion, "cancel" in grant ? "" : relistFingerprint(grant), at);
  }

  /** Queries never trigger recovery or write a public file. */
  async relistStatus(query: RelistQuery): Promise<RelistStatus> {
    const change = this.#changing;
    await change;
    const status = await this.#checkRelist(query);
    return change === this.#changing ? status : { result: "unavailable" };
  }

  async #checkRelist(query: RelistQuery, grant?: RelistGrant): Promise<RelistStatus> {
    const { code, designer, version, restoreVersion } = query;
    const refused = { result: "refused" } as const;
    const face = this.#face(code);
    if (!face || face.designer !== designer) return refused;
    const pending = this.#pendingChange();
    if (pending?.code === code) return { result: "categories" in pending && pending.grant?.operation === query.operation ? "recover" : "unavailable" };
    if (this.#pendingRemoval(code)) return { result: "unavailable" };
    const receipt = this.#relistReceipt(query);
    if (!receipt) return { result: "not_written" };
    if (receipt.code !== code || receipt.designer !== designer || receipt.version !== version ||
        receipt.restore_version !== restoreVersion || !receipt.listed_at ||
        (grant && receipt.fingerprint !== relistFingerprint(grant))) return refused;
    const file = await inTime(this.bucket.get(FACES_KEY));
    if (!file) return { result: "unavailable" };
    const text = await inTime(file.text());
    const history = listingHistory(text, code);
    const first = this.#sql.exec<FirstPublication>("SELECT * FROM face_publications WHERE code = ?", code).toArray()[0];
    if (!first || !matchesFirst(first, face) || first.first_at !== history.at || history.version <= version ||
        !sameListing(facesOfLines(text, false).find(f => f.code === code), face) || !await this.#intact(face)) return { result: "unavailable" };
    return { result: "written", at: receipt.listed_at, version: history.version, current: this.#currentListing(face) };
  }

  relistByDesigner(grant: RelistRequest): Promise<RelistStatus> {
    return this.#one(async () => {
      if (this.#ownsOperation(grant.operation)) return { result: "refused" };
      if ("cancel" in grant ? grant.cancel !== true : grant.rights !== true || grant.agree !== true ||
          !Array.isArray(grant.categories) || !grant.categories.length || new Set(grant.categories).size !== grant.categories.length) return { result: "refused" };
      // Recovery may have completed a write made under an earlier edition.
      const previous = await this.#checkRelist(grant, "cancel" in grant ? undefined : grant);
      if (previous.result !== "not_written") return previous;
      const refuse = () => {
        this.#recordRelist(grant, null);
        return { result: "refused" } as const;
      };
      const edition = publicationEdition(this.env);
      if ("cancel" in grant || !edition || grant.terms !== edition) return refuse();
      const { code, designer, version, categories } = grant;
      const row = this.#sql.exec<{ work: string }>("SELECT work FROM faces WHERE code = ? AND designer = ?", code, designer).toArray()[0];
      const topics = this.#openTopics();
      if (!row?.work || !categories.every(c => topics.has(c))) return refuse();
      const face = this.#ofWork(row.work)!;
      const file = await inTime(this.bucket.get(FACES_KEY));
      if (!file) return refuse();
      const text = await inTime(file.text());
      const { at, original, version: latest } = listingHistory(text, code);
      if (!at || !original || version !== latest || !sameListing(facesOfLines(text, false).find(f => f.code === code), face)) return refuse();
      const credit = designersOfLines(text).get(designer);
      if (!credit || this.#credited(face).credit !== "@" + credit ||
          (face.series && this.#series(face.series)?.name !== seriesOfLines(text).find(s => s.code === face.series)?.name)) return refuse();
      const current = await this.#restorable(face, row.work, version, at);
      if (!current.canRestore || current.restoreVersion !== grant.restoreVersion) return refuse();
      const time = thisSecond();
      const result = await this.#restorePictures(face, { code, time, categories, grant }, { ...original, time });
      if (result === "done") return { result: "written", at: time, version: version + 1, current: this.#currentListing(this.#face(code)!) };
      if (result === "not_written") return { result: "unavailable" };
      return refuse();
    });
  }

  /** Save the private copies before recording the last unlisting of a picture. */
  unlist(code: string, reason: unknown, form?: DecisionForm): Promise<Relisting | "bad_decision" | "stale"> {
    return this.#one(async () => {
      const face = this.#face(code);
      if (face === null) return "unknown";
      const basis = form?.basis?.trim();
      if (form && isSubmission(face)) {
        const previous = this.decision(code);
        if (!basis || basis.length > BASIS_LIMIT || !form.version) return "bad_decision";
        if (form.version !== String(previous?.id ?? 0)) return "stale";
        if (form.action === "release") {
          if (reason !== null || !held(previous) || face.unlistedAt === null) return "stale";
          this.#recordDecision(code, thisSecond(), null, basis);
          return "done";
        }
        if (form.action !== null || held(previous)) return "stale";
        // A designer may have unlisted while the maintainer had the form open.
        if (face.unlistedAt !== null && isUnlistReason(reason) && isViolation(reason)) {
          this.#recordDecision(code, thisSecond(), reason, basis);
          return "done";
        }
      } else if (form?.action != null) return "bad_decision";
      if (!isUnlistReason(reason)) return "bad_reason";
      const { sha256 } = face;
      if (face.unlistedAt !== null) return this.#retryPictureJob(sha256);
      return this.#remove(face, { code, time: thisSecond(), reason, actor: "maintainer", basis: isSubmission(face) ? basis : undefined });
    });
  }

  #pictureJob(sha256: string): boolean {
    return this.#sql.exec("SELECT 1 FROM face_picture_jobs WHERE sha256 = ?", sha256).toArray().length > 0;
  }

  async #retryPictureJob(sha256: string): Promise<Relisting> {
    if (!this.#pictureJob(sha256)) return "unchanged";
    return await this.#finishPictureJob(sha256) ? "done" : "picture_not_moved";
  }

  async #remove(face: Face, change: Extract<FaceChange, { reason: UnlistReason }>): Promise<Relisting> {
    const { sha256, code } = face;
    const last = !this.hasListedPicture(sha256, code);
    if (!last && change.actor === "designer" && !await this.#intact(face)) return "picture_not_moved";
    if (last && !(await this.#tryPictureChange(sha256, () => this.#archivePicture(sha256, change.actor === "designer")))) return "picture_not_moved";
    if (!(await this.#writeFaceChange(face, change))) return "not_written";
    if (last && !(await this.#finishPictureJob(sha256))) return "picture_not_moved";
    return "done";
  }

  #pendingRemoval(code: string): DesignerRemoval | undefined {
    const row = this.#sql.exec<{ change: string }>("SELECT change FROM pending_designer_unlistings WHERE code = ? LIMIT 1", code).toArray()[0];
    return row && JSON.parse(row.change) as DesignerRemoval;
  }

  async #writeFaceChange(face: Face, change: FaceChange, original?: FaceLine): Promise<boolean> {
    const { code } = change;
    const pending = this.#pendingRemoval(code);
    if ("reason" in change && change.actor === "designer") {
      // Retries keep the operation, but each attempted append has its own
      // time. Only the line that actually wins ends this licence.
      this.#sql.exec("INSERT OR IGNORE INTO pending_designer_unlistings (code, time, change) VALUES (?, ?, ?)", code, change.time, JSON.stringify(change));
    } else {
      // Two different actors must never have indistinguishable outstanding lines.
      if (pending && this.#sql.exec("SELECT 1 FROM pending_designer_unlistings WHERE code = ? AND time = ?", code, change.time).toArray().length) return false;
      this.#sql.exec("INSERT INTO pending_face_change (id, change) VALUES (1, ?)", JSON.stringify(change));
    }
    const line: FaceLine = "reason" in change ? { time: change.time, action: "unlist", code } : original ?? listLine(change.time, face);
    const expected = pending?.version ?? ("categories" in change ? change.grant?.version : undefined);
    const written = expected === undefined && !this.#pendingRename(code) && !(face.designer && this.#pendingSeries(face.designer))
      ? await this.#line(line) : await this.#appendAtVersion(face, expected, line);
    if (!written) return false;
    this.#applyFaceChange(face, change);
    return true;
  }

  /** The original PUT may land even after recovery read the old file.
   * Bind the version check and the next append to the very same snapshot. */
  async #appendAtVersion(face: Face, version: number | undefined, line: FaceLine): Promise<boolean> {
    const file = await inTime(this.bucket.get(FACES_KEY));
    if (!file) return false;
    const text = await inTime(file.text());
    if ((version !== undefined && listingHistory(text, face.code).version !== version) ||
        !sameListing(facesOfLines(text, false).find(f => f.code === face.code), face)) return false;
    const next = text + JSON.stringify(line) + "\n";
    const write = this.bucket.put(FACES_KEY, next, {
      onlyIf: { etagMatches: file.etag }, httpMetadata: { cacheControl: FACES_CACHE, contentType: FACES_TYPE },
    });
    if (line.action !== "list") return !!await inTime(write);
    // Do not release the queue on a timer while a relist PUT could still land.
    try {
      return !!await write;
    } catch {
      const saved = await inTime(this.bucket.get(FACES_KEY));
      return !!saved && await inTime(saved.text()) === next;
    }
  }

  #pendingChange(): FaceChange | undefined {
    const row = this.#sql.exec<{ change: string }>("SELECT change FROM pending_face_change WHERE id = 1").toArray()[0];
    return row && JSON.parse(row.change) as FaceChange;
  }

  /** Recover the private reason and finish a public line if the previous request stopped after its append. */
  async #recoverFaceChange(): Promise<void> {
    const admin = this.#pendingChange();
    if (!admin && !this.#sql.exec("SELECT 1 FROM pending_designer_unlistings LIMIT 1").toArray().length) return;
    const file = await inTime(this.bucket.get(FACES_KEY));
    if (!file) throw new Error("cannot recover the pending face change yet");
    const text = await inTime(file.text());
    const inFile = facesOfLines(text, false);
    if (admin) await this.#recoverOne(admin, inFile);
    const pending = this.#sql.exec<{ change: string }>("SELECT change FROM pending_designer_unlistings").toArray();
    for (const row of pending) {
      const change = JSON.parse(row.change) as DesignerRemoval;
      const stored = inFile.find(f => f.code === change.code);
      // A missing line can still arrive. Keep the operation per face so
      // unrelated writers can proceed without losing the original actor.
      if (stored?.unlistedAt !== change.time) continue;
      if (listingHistory(text, change.code).version !== change.version + 1) continue;
      await this.#recoverOne(change, inFile);
    }
  }

  async #recoverOne(change: FaceChange, inFile: readonly Face[]): Promise<void> {
    const stored = inFile.find((face) => face.code === change.code);
    const face = this.#face(change.code);
    if (face === null) throw new Error("pending change without a face");
    const written = "reason" in change
      ? stored?.unlistedAt === change.time
      : stored?.listedAt === change.time && stored.unlistedAt === null;
    if (written) {
      if ("reason" in change && change.actor === "designer" && (!stored || !sameFace(stored, face) || stored.listedAt !== face.listedAt)) {
        throw new Error("cannot recover a mismatched unlisting");
      }
      if ("categories" in change && change.grant) {
        const { work } = this.#sql.exec<{ work: string }>("SELECT work FROM faces WHERE code = ?", face.code).one();
        const first = this.#publication(work);
        if (!first || !matchesFirst(first, face) || !stored || !sameFace(stored, face) || !await this.#intact(stored)) {
          throw new Error("cannot recover a mismatched relisting");
        }
      }
      this.#applyFaceChange(face, change);
    } else {
      this.#sql.exec("DELETE FROM pending_face_change WHERE id = 1");
    }
    // A recovered unlist or an unpublished relist may have left public files.
    if (!this.hasListedPicture(face.sha256)) await this.#finishPictureJob(face.sha256);
  }

  #applyFaceChange(face: Face, change: FaceChange): void {
    const { code, time } = change;
    this.ctx.storage.transactionSync(() => {
      if ("reason" in change) {
        // This removal won the conditional write against any delayed rename.
        this.#sql.exec("DELETE FROM pending_face_rename WHERE code = ?", code);
        this.#sql.exec("UPDATE faces SET unlisted_at = ? WHERE code = ?", time, code);
        this.#sql.exec("INSERT INTO face_unlistings (code, time, reason, actor, operation) VALUES (?, ?, ?, ?, ?)", code, time, change.reason, change.actor ?? null, change.actor === "designer" ? change.operation : null);
        if (change.actor === "maintainer" && change.basis) this.#recordDecision(code, time, change.reason, change.basis);
        if (!this.hasListedPicture(face.sha256)) this.#queuePictureJob(face.sha256);
      } else {
        this.#sql.exec("UPDATE faces SET listed_at = ?, unlisted_at = NULL WHERE code = ?", time, code);
        this.#sql.exec("DELETE FROM face_picture_jobs WHERE sha256 = ?", face.sha256);
        if (change.grant) {
          this.#recordRelist(change.grant, time);
          this.#replaceTopics(code, change.categories);
        } else {
          for (const category of change.categories) this.#append(category, code);
        }
      }
      this.#sql.exec("DELETE FROM pending_face_change WHERE id = 1");
      this.#sql.exec("DELETE FROM pending_designer_unlistings WHERE code = ?", code);
    });
    console.log(JSON.stringify("reason" in change ? { event: "face_unlisted", code } : { event: "face_listed", code, again: true }));
  }

  #queuePictureJob(sha256: string): void {
    this.#sql.exec("INSERT OR IGNORE INTO face_picture_jobs (sha256) VALUES (?)", sha256);
  }

  async #tryPictureChange(sha256: string, change: () => Promise<void>): Promise<boolean> {
    try {
      await change();
      return true;
    } catch (e) {
      pictureError(sha256, e);
      return false;
    }
  }

  /** Preflight both sizes before writing either. A cache header or a
   * content-addressed key alone cannot establish the identity of the bytes. */
  async #checkedFile(sha256: string, source: { original?: Uint8Array } | { pageCopy: Uint8Array } = {}): Promise<CheckedFile> {
    const page = "pageCopy" in source ? source.pageCopy : null;
    const key = page ? facePageCopyKey(sha256) : faceKey(sha256);
    const expected = page ? await digest(page) : sha256;
    const archiveKey = archivedFaceKey(key);
    const existing = await inTime(this.bucket.get(key)).catch(failedPicture("read", key));
    const archive = await inTime(this.env.CONNECTION_LOG.get(archiveKey)).catch(failedPicture("read", archiveKey));
    let current = existing?.httpMetadata?.cacheControl === FACE_CACHE;
    let bytes = "pageCopy" in source ? source.pageCopy : source.original;
    for (const object of [existing, archive]) {
      if (!object) continue;
      const stored = new Uint8Array(await inTime(object.arrayBuffer()).catch(failedPicture("read_body", object.key)));
      if (await digest(stored) !== expected) {
        // Different deflate streams can encode identical pixels. Only a derived
        // copy gets this check. Always write the fresh copy, never extra chunks
        // from a stored PNG whose bytes differ.
        if (!page) throw new PictureFailure("hash_mismatch", object.key);
        if (!await samePagePixels(stored, page).catch(failedPicture("decode_page", object.key))) {
          throw new PictureFailure("pixel_mismatch", object.key);
        }
        if (object === existing) current = false;
      }
      if (!page) bytes = stored;
    }
    if (!bytes) throw new PictureFailure("missing_original", key);
    if (!existing && !archive && !page && await digest(bytes) !== expected) throw new PictureFailure("hash_mismatch", key);
    return { key, bytes, expected, existing, current, archived: archive !== null };
  }

  async #storedPictures(sha256: string) {
    const original = await this.#checkedFile(sha256);
    const picture = await readPng(original.bytes, FACE_WIDTH, FACE_HEIGHT).catch(failedPicture("decode_original", original.key));
    const pageCopy = await pageCopyOf(picture).catch(failedPicture("encode_page", facePageCopyKey(sha256)));
    const page = await this.#checkedFile(sha256, { pageCopy });
    return { picture, files: [original, page] };
  }

  async #archivePicture(sha256: string, requirePublic = false): Promise<void> {
    const { files } = await this.#storedPictures(sha256);
    if (requirePublic && !files[0]?.existing) throw new PictureFailure("missing_public_original", faceKey(sha256));
    for (const file of files) {
      if (file.archived) continue;
      const key = archivedFaceKey(file.key);
      await this.env.CONNECTION_LOG.put(key, file.bytes, { httpMetadata: { contentType: "image/png" } }).catch(failedPicture("archive", key));
    }
  }

  async #publishPictures(files: readonly CheckedFile[]): Promise<void> {
    for (const file of files) await this.#publishPicture(file);
  }

  async #publishPicture({ key, expected, existing, current, bytes }: CheckedFile): Promise<void> {
    if (current) return;
    const bucket = this.bucket;
    const onlyIf = existing === null ? new Headers({ "If-None-Match": "*" }) : { etagMatches: existing.etag };
    try {
      await bucket.put(key, bytes, { httpMetadata: PICTURE_METADATA, onlyIf });
    } catch {
      // The write may have succeeded before its reply was lost.
    }
    const saved = await inTime(bucket.get(key)).catch(failedPicture("read", key));
    if (saved?.httpMetadata?.cacheControl !== FACE_CACHE) throw new PictureFailure("publish", key);
    const written = await inTime(saved.arrayBuffer()).catch(failedPicture("read_body", key));
    if (await digest(new Uint8Array(written)) !== expected) throw new PictureFailure("publish", key);
  }

  /** Finish interrupted moves against the current listing state. */
  async #finishPictureJob(sha256: string): Promise<boolean> {
    return this.#tryPictureChange(sha256, async () => {
      if (this.hasListedPicture(sha256)) {
        await this.#publishPictures((await this.#storedPictures(sha256)).files);
      } else {
        // A timed-out append may still succeed after our confirming read.
        // Only the exact operation can settle this hold in #commitListing.
        if (this.#sql.exec("SELECT 1 FROM face_publications WHERE sha256 = ? AND appending = 1 LIMIT 1", sha256).toArray().length) {
          this.#sql.exec("DELETE FROM face_picture_jobs WHERE sha256 = ?", sha256);
          return;
        }
        const everListed = this.#sql.exec("SELECT 1 FROM faces WHERE sha256 = ? LIMIT 1", sha256).toArray().length > 0;
        if (everListed) {
          // A legacy listing can have a public line before its local row.
          // Leave the job queued until the two sources agree it is safe.
          const file = await this.#inFile();
          if (file === "not_read" || file.some(f => f.sha256 === sha256 && f.unlistedAt === null)) {
            throw new PictureFailure("unconfirmed_last_reference", FACES_KEY);
          }
          await this.#archivePicture(sha256);
        }
        await this.bucket.delete(pictureKeys(sha256)).catch(failedPicture("delete_public"));
      }
      this.#sql.exec("DELETE FROM face_picture_jobs WHERE sha256 = ?", sha256);
    });
  }

  /** The existing hourly schedule also brings pre-takedown pictures up to date. */
  maintainPictures(): Promise<void> {
    return this.#one(async () => {
      if (!(await this.ctx.storage.get("face-picture-cache-v1"))) {
        this.#sql.exec("INSERT OR IGNORE INTO face_picture_jobs (sha256) SELECT DISTINCT sha256 FROM faces");
        await this.ctx.storage.put("face-picture-cache-v1", true);
      }
      const jobs = this.#sql.exec<{ sha256: string }>("SELECT sha256 FROM face_picture_jobs ORDER BY rowid LIMIT 8").toArray();
      for (const { sha256 } of jobs) {
        if (!(await this.#finishPictureJob(sha256))) {
          this.ctx.storage.transactionSync(() => {
            this.#sql.exec("DELETE FROM face_picture_jobs WHERE sha256 = ?", sha256);
            this.#queuePictureJob(sha256);
          });
        }
      }
    });
  }

  /** Lists again a face that was unlisted, as it was, and in `categories` too: its line, with the same fields, then its row. One that would be in no category is not. */
  relist(code: string, categories: readonly string[] = []): Promise<Relisting | "authorization_required" | "history_mismatch"> {
    return this.#one(async () => {
      const face = this.#face(code);
      if (face === null) return "unknown";
      if (face.unlistedAt === null) return "unchanged";
      if (!categories.every((c) => this.#isCategory(c))) return "unknown_category";
      if (!categories.every((c) => mayBeIn(c, face.designer))) return "official_only";
      const current = this.#sql.exec<{ category: string }>("SELECT category FROM category_faces WHERE face = ?", code).toArray();
      if (!categories.length && !current.length) return "no_category";
      // The admin has no per-work authorization. Never publish a submission
      // here, even if a hold has been lifted or the studio lost its receipt.
      if (isSubmission(face)) return "authorization_required";
      if (!await this.#matchesHistory(face)) return "history_mismatch";
      return this.#restorePictures(face, { code, time: thisSecond(), categories });
    });
  }

  async #restorePictures(face: Face, change: Extract<FaceChange, { categories: readonly string[] }>, original?: FaceLine): Promise<Relisting> {
    const { sha256 } = face;
    const stored = await this.#storedPictures(sha256).catch(e => {
      pictureError(sha256, e);
      return null;
    });
    if (!stored) return "picture_not_moved";
    if (change.grant && !this.hasListedPicture(sha256) && !stored.files[0]!.archived) {
      pictureError(sha256, new PictureFailure("missing_archive", archivedFaceKey(faceKey(sha256))));
      return "picture_not_moved";
    }
    const problem = contrastProblem(pictureFaceOf(face), stored.picture);
    if (problem) return problem;
    this.#queuePictureJob(sha256);
    if (!(await this.#tryPictureChange(sha256, () => this.#publishPictures(stored.files)))) {
      await this.#finishPictureJob(sha256);
      return "picture_not_moved";
    }
    if (!(await this.#writeFaceChange(face, change, original))) return "not_written";
    return "done";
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
    return this.#one(() => this.#makeSeries(designer, name));
  }

  #seriesNamed(designer: string, name: string): Series | null {
    const here = this.#sql.exec<SeriesRow>("SELECT code, designer, name FROM series WHERE designer = ? AND name = ?", designer, name).toArray()[0];
    return here === undefined ? null : seriesOfRow(here);
  }

  async #makeSeries(designer: string, name: string): Promise<SeriesMade> {
    if (!isDesigner(designer)) return { made: false, why: "designer" };
    if (!isWords(name, SERIES_NAME_MOST)) return { made: false, why: "name" };
    const here = this.#seriesNamed(designer, name);
    if (here !== null) return { made: true, series: here };
    const inFile = await this.#seriesInFile();
    if (inFile === "not_read") return { made: false, why: "not_written" };
    const written = inFile.find((s) => s.designer === designer && s.name === name && this.#series(s.code) === null);
    // A code that is in the file holds it, whether its series is here or not.
    const code = written?.code ?? unusedCode((c) => this.#series(c) !== null || inFile.some((s) => s.code === c), generatedSeriesCode);
    if (written === undefined && !(await this.#line({ time: thisSecond(), action: "series", code, designer, name }))) return { made: false, why: "not_written" };
    this.#sql.exec("INSERT INTO series (code, designer, name) VALUES (?, ?, ?)", code, designer, name);
    console.log(JSON.stringify({ event: "series_made", code }));
    return { made: true, series: { code, designer, name } };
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

  /** Replay verifies all relistings against the first normalized line. */
  async #matchesHistory(face: Face): Promise<boolean> {
    const file = await this.#inFile();
    if (file === "not_read") return false;
    const recorded = file.find(f => f.code === face.code);
    return sameListing(recorded, face);
  }

  /** The faces the public file's lines come to, or `not_read` when the file cannot be read. */
  async #inFile(): Promise<readonly Face[] | "not_read"> {
    try {
      const file = await inTime(this.bucket.get(FACES_KEY));
      return file === null ? [] : facesOfLines(await inTime(file.text()), false);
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

  arrangement(): Arrangement {
    const now = this.forAdmin();
    const frozen = new Set(now.pending);
    return {
      cards: now.faces.map(f => ({
        code: f.code, name: visibleText(f.name), credit: visibleText(f.credit),
        official: mayBeIn(OFFICIAL_CATEGORY, f.designer), listed: f.unlistedAt === null,
        available: f.unlistedAt === null && !frozen.has(f.code),
      })),
      lists: [...now.categories.filter(c => !isServerCategory(c.code)).map(c => ({
        code: c.code, name: visibleText(c.name), description: visibleText(c.description), topic: now.openTopics.includes(c.code), faces: [...c.faces],
      })), { code: "", name: "", description: "", topic: false, faces: [...now.row] }],
    };
  }

  /** Merge after recovery in the same queue as listings. Readers see one
   * synchronous commit across all categories and the recommendation row. */
  saveArrangement(base: Order[], draft: Order[]): Promise<SavedArrangement | null> {
    return this.#one<SavedArrangement | null>(async () => {
      const current = this.arrangement();
      const known = new Set(current.cards.map(f => f.code));
      if ([...base, ...draft].some(list => isServerCategory(list.code) || list.faces.some(f => !known.has(f)))) return null;
      const before = new Map(base.map(c => [c.code, c]));
      const badName = (c: Order) => before.get(c.code)?.name !== c.name && (!isWords(c.name, CATEGORY_NAME_MOST) || visibleText(c.name) !== c.name);
      const badDescription = (c: Order) => before.get(c.code)?.description !== c.description &&
        (!isDescription(c.description) || visibleText(c.description) !== c.description);
      const names = draft.filter(c => c.code && !c.removed && (badName(c) || badDescription(c)));
      if (names.length) return { current, draft, conflicts: [], result: "category_name", invalid: names.map(c => c.code) };
      const merged = mergeArrangement(base, draft, current);
      if (merged.conflicts.length) return { ...merged, result: "conflict", invalid: [] };
      const listed = new Set(current.cards.filter(f => f.listed).map(f => f.code));
      const blocked = merged.draft.filter(c => c.removed && c.faces.some(f => listed.has(f)));
      if (blocked.length) {
        const codes = new Set(blocked.map(c => c.code));
        return { ...merged, draft: merged.draft.map(c => codes.has(c.code) ? { ...c, removed: undefined } : c),
          result: "category_not_empty", invalid: [...codes] };
      }
      const final = merged.draft.filter(c => !c.removed);
      const official = final.find(list => list.code === OFFICIAL_CATEGORY);
      const permitted = new Set(current.cards.filter(f => f.official).map(f => f.code));
      const invalid = official?.faces.filter(f => !permitted.has(f)) ?? [];
      if (invalid.length) return { ...merged, result: "official_only", invalid };
      const covered = new Set(final.flatMap(list => list.code ? list.faces : []));
      const missing = [...listed].filter(f => !covered.has(f));
      if (missing.length) return { ...merged, result: "face_without_category", invalid: missing };
      this.ctx.storage.transactionSync(() => {
        const catalogue = JSON.stringify(this.topics());
        const saved = new Map(current.lists.map(c => [c.code, c]));
        const categories = final.filter(c => c.code);
        const reordered = !sameOrder(current.lists.filter(c => c.code).map(c => c.code), categories.map(c => c.code));
        for (const list of merged.draft.filter(c => c.removed)) {
          this.put(list.code, []);
          this.#sql.exec("DELETE FROM categories WHERE code = ?", list.code);
        }
        for (const [i, { code, name, description }] of categories.entries()) {
          const existing = saved.get(code);
          if (!existing) this.#sql.exec("INSERT INTO categories (code, name, description, submissions, position) VALUES (?, ?, ?, 0, ?)", code, name, description, i + 1);
          else {
            if (name !== existing.name) this.#sql.exec("UPDATE categories SET name = ? WHERE code = ?", name, code);
            if (description !== existing.description) this.#sql.exec("UPDATE categories SET description = ? WHERE code = ?", description, code);
            if (reordered) this.#sql.exec("UPDATE categories SET position = ? WHERE code = ?", i + 1, code);
          }
        }
        for (const list of final) {
          if (!sameOrder(saved.get(list.code)?.faces ?? [], list.faces)) this.put(list.code || null, list.faces);
        }
        if (JSON.stringify(this.topics()) !== catalogue) this.#advanceTopics(TOPIC_CATALOGUE);
      });
      const updated = this.arrangement();
      return { result: "done", current: updated, draft: orders(updated), conflicts: [], invalid: [] };
    });
  }

  /** A setting, made whole or not at all; afterwards every listed face is in a category still. Protected, as the two under it, for the test build, which sets a whole category or row at once. */
  protected set(change: () => void): Promise<Setting> {
    return this.#one(async () => {
      try {
        this.ctx.storage.transactionSync(() => {
          const catalogue = JSON.stringify(this.topics());
          change();
          if (JSON.stringify(this.topics()) !== catalogue) this.#advanceTopics(TOPIC_CATALOGUE);
          const left = this.#sql.exec("SELECT code FROM faces WHERE unlisted_at IS NULL AND code NOT IN (SELECT face FROM category_faces) LIMIT 1").toArray();
          if (left.length > 0) throw new NotSet("face_without_category");
        });
        return "done";
      } catch (e) {
        if (e instanceof NotSet) return e.why;
        throw e;
      }
    });
  }

  /** Checks that these are faces of the list, each once, and, for a category, that it takes them. */
  protected checkFaces(faces: readonly string[], category: string | null): void {
    if (new Set(faces).size !== faces.length) throw new NotSet("unknown_face");
    for (const code of faces) {
      const face = this.#face(code);
      if (face === null) throw new NotSet("unknown_face");
      if (category !== null && !mayBeIn(category, face.designer)) throw new NotSet("official_only");
    }
  }

  /** Makes these the faces of a category (its code), or of the row under "你的島民證明" (null), in this order. */
  protected put(category: string | null, faces: readonly string[]): void {
    if (category === null) this.#sql.exec("DELETE FROM row_faces");
    else {
      if (this.#openTopics().has(category)) {
        const previous = new Set(this.#sql.exec<{ face: string }>("SELECT face FROM category_faces WHERE category = ?", category).toArray().map(r => r.face));
        for (const face of faces) if (!previous.delete(face)) this.#advanceTopics(face);
        for (const face of previous) this.#advanceTopics(face);
      }
      this.#sql.exec("DELETE FROM category_faces WHERE category = ?", category);
    }
    for (const [i, face] of faces.entries()) {
      if (category === null) this.#sql.exec("INSERT INTO row_faces (face, position) VALUES (?, ?)", face, i + 1);
      else this.#sql.exec("INSERT INTO category_faces (category, face, position) VALUES (?, ?, ?)", category, face, i + 1);
    }
  }

  /** The faces of a category, or of the row (null), in order; none for a category that is not there. */
  #in(category: string | null): readonly string[] {
    const now = this.now();
    return category === null ? now.row : (now.categories.find((c) => c.code === category)?.faces ?? []);
  }

  /** Makes a category with no face, after the others. One that is there with the same name is made already. */
  makeCategory(code: string, name: string): Promise<Setting> {
    return this.set(() => {
      // The server's categories reserve their codes.
      if (!isCode(code) || isServerCategory(code)) throw new NotSet("code");
      if (!isWords(name, CATEGORY_NAME_MOST)) throw new NotSet("name");
      const there = this.now().categories.find((c) => c.code === code);
      if (there !== undefined && there.name !== name) throw new NotSet("code_taken");
      if (there === undefined) this.#sql.exec("INSERT INTO categories (code, name, submissions, position) VALUES (?, ?, 0, (SELECT COALESCE(MAX(position), 0) + 1 FROM categories))", code, name);
    });
  }

  setSubmissions(code: string, open: boolean): Promise<Setting> {
    return this.set(() => {
      if (!this.#isCategory(code) || !mayOpenTopic(code)) throw new NotSet("unknown_category");
      this.#sql.exec("UPDATE categories SET submissions = ? WHERE code = ?", open ? 1 : 0, code);
    });
  }

  /** Gives the category `code` another name. */
  nameCategory(code: string, name: string): Promise<Setting> {
    return this.set(() => {
      if (!this.#isCategory(code)) throw new NotSet("unknown_category");
      if (!isWords(name, CATEGORY_NAME_MOST)) throw new NotSet("name");
      this.#sql.exec("UPDATE categories SET name = ? WHERE code = ?", name, code);
    });
  }

  /** Moves a category one step among the categories; nothing, if the one it is to pass is not next to it. */
  moveCategory(code: string, step: Step): Promise<Setting> {
    return this.set(() => {
      const order = moved(this.now().categories.map((c) => c.code), code, step);
      for (const [i, c] of order.entries()) this.#sql.exec("UPDATE categories SET position = ? WHERE code = ?", i + 1, c);
    });
  }

  /** Takes the category `code` away, if every listed face of it is in another, and with it that its unlisted faces were in it. */
  removeCategory(code: string): Promise<Setting> {
    return this.set(() => {
      this.#sql.exec("DELETE FROM categories WHERE code = ?", code);
      this.#sql.exec("DELETE FROM category_faces WHERE category = ?", code);
    });
  }

  /** Puts faces at the end of a category, or of the row (null), in the order given; one that is in it stays where it is. */
  addFaces(category: string | null, faces: readonly string[]): Promise<Setting> {
    return this.set(() => {
      if (category !== null && !this.#isCategory(category)) throw new NotSet("unknown_category");
      this.checkFaces(faces, category);
      this.put(category, [...new Set([...this.#in(category), ...faces])]);
    });
  }

  /**
   * Moves a face one step in a category, or in the row (null): it changes
   * places with the listed face `step` names, if that is the next one, since
   * the unlisted ones between them are shown to nobody. Nothing, if it is not
   * the next one, or either is not in it.
   */
  moveFace(category: string | null, face: string, step: Step): Promise<Setting> {
    return this.set(() => {
      const faces = this.#in(category);
      this.put(category, moved(faces, face, step, (f) => this.#face(f)?.unlistedAt === null));
    });
  }

  /** Takes a face out of a category, or of the row (null); a listed face stays in its last category. */
  dropFace(category: string | null, face: string): Promise<Setting> {
    return this.set(() => this.put(category, this.#in(category).filter((f) => f !== face)));
  }

  /** Sets the default face, one that is listed, or with null goes back to the one the Worker draws. While the face set is unlisted afterwards, the default is that one too (`shown`). */
  setDefault(code: string | null): Promise<Setting> {
    return this.set(() => {
      if (code === null) this.#sql.exec("DELETE FROM default_face");
      else {
        this.checkFaces([code], null);
        if (this.#face(code)?.unlistedAt !== null) throw new NotSet("unlisted_face");
        this.#sql.exec("INSERT INTO default_face (id, face) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET face = excluded.face", code);
      }
    });
  }
}

/** The one object of the environment. */
export const facesOf = (env: Env): DurableObjectStub<Faces> => env.FACES.get(env.FACES.idFromName(FACES_OBJECT));

async function samePagePixels(stored: Uint8Array, fresh: Uint8Array): Promise<boolean> {
  const a = await readPng(stored, PAGE_COPY_WIDTH, PAGE_COPY_HEIGHT);
  const b = await readPng(fresh, PAGE_COPY_WIDTH, PAGE_COPY_HEIGHT);
  return equalBytes(a.rgb, b.rgb);
}

type PictureFailureReason =
  | "read" | "read_body" | "decode_original" | "decode_page" | "encode_page"
  | "missing_file" | "missing_public_original" | "missing_original" | "missing_archive"
  | "hash_mismatch" | "pixel_mismatch" | "unconfirmed_last_reference"
  | "archive" | "publish" | "delete_public";

/** Log only our own reason and object key, never a bucket's error message or file contents. */
class PictureFailure extends Error {
  readonly key?: string;
  constructor(reason: PictureFailureReason, key?: string, cause?: unknown) {
    super(reason, { cause });
    this.key = key;
  }
}

function failedPicture(reason: PictureFailureReason, key?: string) {
  return (cause: unknown): never => { throw new PictureFailure(reason, key, cause); };
}

function pictureError(sha256: string, e: unknown): void {
  const failure = e instanceof PictureFailure ? e : undefined;
  const cause = failure?.cause ?? e;
  const error = cause instanceof PngRefused ? cause.why : cause instanceof Error ? cause.name : "unknown";
  console.error(JSON.stringify({ event: "face_picture_not_moved", sha256, reason: failure?.message, key: failure?.key, error }));
}

const pictureKeys = (sha256: string): string[] => [faceKey(sha256), facePageCopyKey(sha256)];
const PICTURE_METADATA = { cacheControl: FACE_CACHE, contentType: "image/png" };

const digest = async (file: Uint8Array): Promise<string> => hex(await crypto.subtle.digest("SHA-256", file));
const hex = (bytes: ArrayBuffer): string => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

/**
 * Lists a face: the one action that does (see the top of this file). The
 * fields are a maintainer's, as they were typed; `file` is the picture as
 * it was uploaded, which is stored byte for byte. A face with no code gets
 * one no face of the list has, and the answer gives it. In order: the fields, the
 * code and the categories, the file's size and what it is, the words'
 * contrast on it, the two files in the bucket, the line and the row.
 */
export async function listFace(env: Env, fields: TypedFields, categories: readonly string[], file: Uint8Array): Promise<Listing> {
  const checked = await checkFaceListing(env, fields, categories, file);
  if ("why" in checked) return { listed: false, ...checked };
  return publishFaceListing(env, checked, categories, file);
}

export async function checkFaceListing(env: Env, fields: TypedFields, categories: readonly string[], file: Uint8Array) {
  const faces = facesOf(env);
  // No code, or an empty one: the server makes one, which the answer gives with the face.
  const typed = fields.code === undefined || fields.code === "" ? { ...fields, code: await faces.freshCode() } : fields;
  const fieldsWithShade = { ...typed, shade: readShade(typed.shade) };
  const wrong = wrongField(fieldsWithShade);
  if (wrong !== null) return { why: wrong };
  const face = fieldsWithShade as FaceFields;
  const early = await faces.mayAdd(face.code, face.designer, face.series, categories);
  if (early !== null) return { why: early };
  const seen = await lookAt(face, file);
  return "why" in seen ? seen : { face, ...seen };
}

export async function publishFaceListing(env: Env, { face, sha256, picture }: Seen & { face: FaceFields }, categories: readonly string[], file: Uint8Array): Promise<Listing> {
  return facesOf(env).add(face, { sha256, original: file, pageCopy: await pageCopyOf(picture) }, categories);
}

/** A picture that passed, with the SHA-256 of its file. */
interface Seen {
  readonly sha256: string;
  readonly picture: Pixels;
}

/** Looks at a face's picture as it was uploaded: its size, what it is, and the contrast of the words on it. */
async function lookAt(face: FaceFields, file: Uint8Array): Promise<Seen | { readonly why: ListRefusal; readonly contrasts?: readonly BlockContrast[] }> {
  if (file.length > FACE_MOST_BYTES) return { why: "too_large" };
  let picture: Pixels;
  try {
    picture = await readPng(file, FACE_WIDTH, FACE_HEIGHT);
  } catch (e) {
    if (e instanceof PngRefused) return { why: e.why };
    throw e;
  }
  const sha256 = await digest(file);
  return contrastProblem(pictureFaceOf({ ...face, sha256 }), picture) ?? { sha256, picture };
}

/** Missing readings and measurement errors refuse listing without reporting invented ratios. */
function contrastProblem(face: PictureFace, picture: Pixels): ContrastRefusal | null {
  let contrasts: BlockContrast[];
  try {
    contrasts = faceContrast(face, picture);
  } catch {
    return { why: "contrast" };
  }
  return tooFaint(contrasts).length > 0 ? { why: "contrast", contrasts } : null;
}

/** A work of the studio's as it is listed, its categories and its picture apart. */
export type WorkFields = Omit<StudioWork, "categories" | "picture" | "shade"> & { readonly shade: Shade };

/** The public listing and database row get attribution through the designer record. */
const withoutCredit = <T extends FaceFields>(fields: T): T => ({ ...fields, credit: "", creditUrl: "" });

const fieldsOf = ({ name, threads, ink, shade, designer }: WorkFields, code: string, series: string | null): FaceFields =>
  ({ code, name, credit: `@${threads}`, creditUrl: threadsProfileUrl(threads), ink, shade, licence: "face-terms", designer, series });

/**
 * Lists a reviewed work or a separately confirmed publication
 * (for-studio.ts, the only one that calls this): the checks of `listFace`,
 * and what is the studio's. The designer is a designer number, never `official`.
 * The studio asks again when it got no answer, so a work that was listed,
 * told by its ID, is given back as the face it is (`Faces.addWork`); one that was unlisted since is
 * refused: a retry never renews the authorization. Everything is looked at before
 * the picture is stored, and again before the series and the face are
 * written. The picture is published in the same serial queue as the list change.
 */
export async function listStudioWork(env: Env, asked: StudioWork | Publication): Promise<StudioListing> {
  const refused = (why: StudioRefusal, contrasts?: readonly BlockContrast[]): StudioListing => ({ came: "refused", why, ...(contrasts !== undefined && { contrasts }) });
  const { id, name, threads, ink, designer, categories, picture: file } = asked;
  if (typeof id !== "string" || !/^[0-9a-f]{32}$/.test(id)) throw new TypeError("a work's ID is 32 hexadecimal digits");
  if (designer === OFFICIAL) return refused("designer");
  if (!isThreadsUsername(threads)) return refused("credit");
  const publication = "operation" in asked ? asked : null;
  if (publication) {
    const { series, shade } = publication;
    if (!isShade(shade) || (ink === "dark" && shade !== "none")) return refused("shade");
    if (series !== null && (!series || typeof series !== "object" || Object.keys(series).length !== 1 ||
        !("code" in series ? isSeriesCode(series.code) : isWords(series.name, SERIES_NAME_MOST)))) return refused("series");
    if (!Array.isArray(categories) || !categories.every(isCode)) return refused("categories");
    if (!(file instanceof Uint8Array)) return refused("not_png");
  }
  const shade = readShade(asked.shade);
  if (shade === undefined) return refused("shade");
  const work: WorkFields = { id, code: "code" in asked ? asked.code ?? null : null, name, threads, ink, shade, designer, series: asked.series ?? null, terms: asked.terms };
  if (work.series !== null && "name" in work.series && !isWords(work.series.name, SERIES_NAME_MOST)) return refused("series");
  const faces = facesOf(env);
  // The fields as a face's: with a code the list would take, when there is none yet.
  const face = fieldsOf(work, work.code ?? (await faces.freshCode()), work.series !== null && "code" in work.series ? work.series.code : null);
  const wrong = wrongField(face);
  if (wrong !== null) return refused(wrong as StudioRefusal);

  const answer = (there: Face): StudioListing => (there.unlistedAt !== null ? refused("unlisted") : { came: "listed", code: there.code, series: there.series, picture: faceKey(there.sha256), at: there.listedAt });
  const not = (why: ListRefusal, contrasts?: readonly BlockContrast[]): StudioListing => (why === "not_written" ? { came: "not_written" } : refused(why, contrasts));
  if (file.length > FACE_MOST_BYTES) return refused("too_large");
  // Legacy approvals can return a receipt by work ID. A publication must
  // match its own measured bytes and original grant even on a replay.
  if (publication) {
    const problem = await faces.publicationProblem(work, face.code, categories);
    if (problem) return not(problem);
  } else {
    const before = await faces.before(work, await digest(file), categories);
    if (typeof before === "string") return not(before);
    if (before !== null) return answer(before);
  }
  const seen = await lookAt(face, file);
  if ("why" in seen) return not(seen.why, seen.contrasts);
  const picture = { sha256: seen.sha256, original: file, pageCopy: await pageCopyOf(seen.picture) };
  let listing: Listing;
  if (publication) {
    const { operation, revision, terms, series } = publication;
    const content = JSON.stringify([id, designer, threads, name, ink, shade, series, categories, seen.sha256, terms, face.licence]);
    const fingerprint = await digest(new TextEncoder().encode(content));
    listing = await faces.publish(work, picture, categories, { operation, revision, fingerprint });
  } else {
    listing = await faces.addWork(work, picture, categories);
  }
  return listing.listed ? answer(listing.face) : not(listing.why, listing.contrasts);
}

/** The original grant binds all public fields, even those editable later. */
type PublicationGrant = Pick<Publication, "operation" | "revision"> & { fingerprint: string };
type FirstPublication = PublicationGrant & {
  code: string; designer: string; sha256: string; ink: Ink; shade: Shade; licence: Licence; first_at: string | null;
};

function relistFingerprint(grant: RelistGrant): string {
  return JSON.stringify([grant.terms, grant.categories]);
}

function matchesFirst(first: FirstPublication, face: Face): boolean {
  return first.code === face.code && first.designer === face.designer && first.sha256 === face.sha256 &&
    first.ink === face.ink && first.shade === face.shade && first.licence === face.licence;
}
