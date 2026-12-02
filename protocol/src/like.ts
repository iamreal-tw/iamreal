// The like (spec/like.md, ADR-0042): the like code a card signs as its
// second message, the like's one line, the checks that make a like valid,
// the like log file and its order, the two numbers of a card face, and the
// like counts file. Like a record, everything written has exactly one
// spelling.
import { asciiBytes, byBytes, sha256, sha256Hex } from "./bytes.ts";
import { encodeBase32 } from "./base32.ts";
import { parseChallenge } from "./challenge.ts";
import { type Day, formatDay, parseDay } from "./date.ts";
import { P } from "./field.ts";
import { type LikeLog, likeScopeFace } from "./like-scope.ts";
import { LINES_PER_FILE, MAX_SEQ, decodeProof, proofLogFileName } from "./record.ts";
import { MAX_DAYS_AHEAD, ROOT_DAYS_BEFORE } from "./record-rules.ts";
import { parseScopedId } from "./scoped-id.ts";

/** The version tag of the like code. */
export const LIKE_VERSION = "iamreal-like-v1";
/** How many dates, ending with the date of the count, "recent" covers. */
export const RECENT_DAYS = 30;
/** The name of the like counts file in the directory of the published like logs. */
export const LIKE_COUNTS_FILE_NAME = "likes.json";

/** The text a like code is the hash of: three lines, no trailing LF. */
export function likePreimage(scopeString: string, challenge: string): Uint8Array {
  for (const part of [scopeString, challenge]) if (part.includes("\n")) throw new Error("a line of the preimage contains LF");
  return new TextEncoder().encode([LIKE_VERSION, scopeString, challenge].join("\n"));
}

/** "L" followed by the first 30 base32 characters of SHA-256(preimage): 31 ASCII bytes. */
export async function likeCode(scopeString: string, challenge: string): Promise<Uint8Array> {
  const digest = await sha256(likePreimage(scopeString, challenge));
  return asciiBytes("L" + encodeBase32(digest).slice(0, 30));
}

/** The fields of a like, each value written exactly as in the line. */
export interface Like {
  readonly scopeString: string;
  readonly scopedId: string;
  readonly challenge: string;
  readonly issuer: string;
  readonly smtRoot: string;
  readonly circuit: string;
  readonly proof: string;
}

const LOWER_HEX_64 = /^[0-9a-f]{64}$/;

/**
 * The first field of `like` that is not in its format for the like log of
 * `scopeString` (spec/like.md, "Fields"), by its name in the line, or null
 * if every one is. `scopeString` is the like log's like scope string; a like
 * with any other is not one of its likes, and nothing is a like of a log
 * whose scope string is not a like scope string. `circuit` is only checked to be 64
 * lowercase hex digits: whether it is an accepted circuit is part of
 * verifying the like.
 */
export function likeFieldsProblem(scopeString: string, like: Like): string | null {
  if (like.scopeString !== scopeString || (likeScopeFace("production", scopeString) === null && likeScopeFace("test", scopeString) === null)) return "scope_string";
  if (parseScopedId(like.scopedId) === null) return "scoped_id";
  if (parseChallenge(like.challenge) === null) return "challenge";
  if (like.issuer !== "G2" && like.issuer !== "G3") return "issuer";
  if (!LOWER_HEX_64.test(like.smtRoot) || BigInt(`0x${like.smtRoot}`) >= P) return "smt_root";
  if (!LOWER_HEX_64.test(like.circuit)) return "circuit";
  if (decodeProof(like.proof) === null) return "proof";
  return null;
}

/** The like's line, written from the template and followed by LF. It does not check the values. */
export function likeLine(l: Like): string {
  return `{"scope_string":"${l.scopeString}","scoped_id":"${l.scopedId}","challenge":"${l.challenge}","issuer":"${l.issuer}","smt_root":"${l.smtRoot}","circuit":"${l.circuit}","proof":"${l.proof}"}\n`;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The like a line of the like log of `scopeString` is, or null if the line
 * is malformed (spec/like.md, "The line"): `line` is the line's bytes up to
 * and including its LF. The line is parsed, every value checked against its
 * format, and the line written again from the template; if the bytes
 * differ, it is malformed.
 */
export function readLikeLine(scopeString: string, line: string): Like | null {
  if (!line.endsWith("\n") || line.indexOf("\n") !== line.length - 1) return null;
  let v: unknown;
  try {
    v = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isObject(v)) return null;
  const { scope_string, scoped_id, challenge, issuer, smt_root, circuit, proof } = v;
  for (const s of [scope_string, scoped_id, challenge, issuer, smt_root, circuit, proof]) if (typeof s !== "string") return null;
  const like: Like = {
    scopeString: scope_string as string,
    scopedId: scoped_id as string,
    challenge: challenge as string,
    issuer: issuer as string,
    smtRoot: smt_root as string,
    circuit: circuit as string,
    proof: proof as string,
  };
  if (likeFieldsProblem(scopeString, like) !== null) return null;
  return likeLine(like) === line ? like : null;
}

/** The reason code of an invalid like (spec/like.md, "Verifying a like"). */
export type LikeReason = "proof" | "root";

/** What the checks of a like read besides the like itself. */
export interface LikeFacts {
  /** Whether the like passes check 1: its proof verifies with the public inputs rebuilt from it, the like code among them. */
  readonly verifies: boolean;
  /** The CRL dates of the usable CRLs of the like's issuer whose tree has its root; empty if there is none. */
  readonly crlDates: readonly Day[];
}

/**
 * The reason a well-formed like of `likeLog` is invalid, or null if it is
 * valid: the two checks in their order, the first that fails. Throws for a
 * like whose scope string is not a like scope string of `likeLog` or whose
 * challenge is not one: such a like is not well formed.
 */
export function likeProblem(likeLog: LikeLog, like: Like, facts: LikeFacts): LikeReason | null {
  const date = parseChallenge(like.challenge);
  if (likeScopeFace(likeLog, like.scopeString) === null || date === null) throw new Error("not a well-formed like of this like log");
  if (!facts.verifies) return "proof";
  if (!facts.crlDates.some((crl) => crl - ROOT_DAYS_BEFORE <= date && date <= crl + MAX_DAYS_AHEAD)) return "root";
  return null;
}

/**
 * Likes in the order of the like log file (spec/like.md, "The like log"),
 * from `received`, the likes in the order the server received them:
 * ascending by scoped ID, the likes of one scoped ID in the order they were
 * received. `received` is not changed.
 */
export function inLikeLogOrder<T extends { readonly scopedId: string }>(received: readonly T[]): T[] {
  return received
    .map((like, i) => ({ like, i }))
    .sort((a, b) => byBytes(a.like.scopedId, b.like.scopedId) || a.i - b.i)
    .map(({ like }) => like);
}

/** Why a like log file is broken: a line that is malformed, or a line whose scoped ID is less than the one before it. */
export type LikeLogFileCode = "line" | "order";

/** A like log file as read: its likes in the order of the file, or the first line that fails (counting from 1) and its code. */
export type LikeLogFileRead = { valid: true; likes: Like[] } | { valid: false; line: number; code: LikeLogFileCode };

/**
 * Reads the like log file of `scopeString` (spec/like.md, "Check a file"):
 * `bytes` are the file's bytes as downloaded (the published files
 * concatenated in name order), not decoded first, so that a byte order mark
 * and bytes that are not UTF-8 are seen.
 */
export function readLikeLogFile(scopeString: string, bytes: Uint8Array): LikeLogFileRead {
  const likes: Like[] = [];
  let start = 0;
  let last: string | null = null;
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  while (start < bytes.length) {
    const lf = bytes.indexOf(0x0a, start);
    const number = likes.length + 1;
    if (lf < 0) return { valid: false, line: number, code: "line" };
    let text: string;
    try {
      text = decoder.decode(bytes.subarray(start, lf + 1));
    } catch {
      return { valid: false, line: number, code: "line" };
    }
    const like = readLikeLine(scopeString, text);
    if (like === null) return { valid: false, line: number, code: "line" };
    if (last !== null && byBytes(like.scopedId, last) < 0) return { valid: false, line: number, code: "order" };
    last = like.scopedId;
    likes.push(like);
    start = lf + 1;
  }
  return { valid: true, likes };
}

/** The two numbers of a like log on a date (spec/like.md, "Counting"). */
export interface LikeCount {
  /** The number of scoped IDs that have a valid like. */
  readonly cards: number;
  /** The number of scoped IDs that have a valid like dated in the last RECENT_DAYS dates, or later. */
  readonly recent: number;
}

/**
 * Counts a like log on the date `on`: `likes` are its likes, each with its
 * date (the date in its challenge) and whether it is valid (likeProblem
 * gave null). A scoped ID counts once in each number however many likes it
 * has; the order of `likes` does not matter.
 */
export function countLikes(likes: readonly { readonly scopedId: string; readonly date: Day; readonly valid: boolean }[], on: Day): LikeCount {
  const cards = new Set<string>();
  const recent = new Set<string>();
  for (const l of likes) {
    if (!l.valid) continue;
    cards.add(l.scopedId);
    if (l.date > on - RECENT_DAYS) recent.add(l.scopedId);
  }
  return { cards: cards.size, recent: recent.size };
}

/** A file of a published like log, as the like counts file lists it. */
export interface LikeLogFile {
  readonly name: string;
  /** SHA-256 of the file's bytes: 64 lowercase hex digits. */
  readonly sha256: string;
}

/** The name, in the directory of a published like log, of the file that follows the first `before` likes. */
export function likeLogFileName(before: number): string {
  return proofLogFileName(before);
}

/**
 * The files of the published like log whose lines are `lines` (each with
 * its LF, in the order of the file): cut every 1,000 lines, each with its
 * name, its content and the SHA-256 of its bytes. No lines, no file.
 */
export async function likeLogFiles(lines: readonly string[]): Promise<(LikeLogFile & { readonly content: string })[]> {
  const files: (LikeLogFile & { content: string })[] = [];
  for (let before = 0; before < lines.length; before += LINES_PER_FILE) {
    const content = lines.slice(before, before + LINES_PER_FILE).join("");
    files.push({ name: likeLogFileName(before), content, sha256: await sha256Hex(new TextEncoder().encode(content)) });
  }
  return files;
}

/**
 * Whether `files`, the `.jsonl` files of the directory of a published like
 * log in name order, each with its number of lines, are the files of a like
 * log (spec/like.md, "The published like logs"): each named by the number of
 * likes before it, each of exactly 1,000 lines but the last, which has 1 to
 * 1,000. A like log with no likes has no directory, so no files is false.
 */
export function isLikeLogDirectory(files: readonly { readonly name: string; readonly lines: number }[]): boolean {
  if (files.length === 0) return false;
  return files.every((f, i) => f.name === likeLogFileName(i * LINES_PER_FILE) && (i < files.length - 1 ? f.lines === LINES_PER_FILE : f.lines >= 1 && f.lines <= LINES_PER_FILE));
}

/** What the like counts file says of one like log. */
export interface FaceLikes {
  /** The like scope string of the like log. */
  readonly scopeString: string;
  /** The number of lines of the like log, valid and invalid. */
  readonly likes: number;
  readonly count: LikeCount;
  /** The files of the published like log, in name order. */
  readonly files: readonly LikeLogFile[];
}

/** What the like counts file says. */
export interface LikeCounts {
  /** The date of the count. */
  readonly date: Day;
  /** Every like log with at least one line, in ascending order of the like scope string. */
  readonly faces: readonly FaceLikes[];
}

const isCount = (n: number, least: number): boolean => Number.isSafeInteger(n) && n >= least && n <= MAX_SEQ;

/**
 * The like counts file (spec/like.md, "The like counts file"), written from
 * its template and followed by LF. Throws for a value outside its format,
 * for a like log without lines, for like logs that are not in order, and
 * for numbers that cannot be those of one like log.
 */
export function likeCountsFile(likeLog: LikeLog, counts: LikeCounts): string {
  const date = formatDay(counts.date);
  if (!Number.isSafeInteger(counts.date) || parseDay(date) === null) throw new Error("not a date");
  const faces: string[] = [];
  for (const [i, f] of counts.faces.entries()) {
    if (likeScopeFace(likeLog, f.scopeString) === null) throw new Error("not a like scope string of this like log");
    if (i > 0 && byBytes(counts.faces[i - 1]!.scopeString, f.scopeString) >= 0) throw new Error("the like logs are not in ascending order");
    const { cards, recent } = f.count;
    if (!isCount(f.likes, 1) || !isCount(cards, 0) || !isCount(recent, 0) || cards > f.likes || recent > cards) throw new Error("not the numbers of a like log");
    if (f.files.length !== Math.ceil(f.likes / LINES_PER_FILE)) throw new Error("not the files of this many likes");
    for (const [k, file] of f.files.entries()) {
      if (file.name !== likeLogFileName(k * LINES_PER_FILE)) throw new Error("not the name of this file");
      if (!LOWER_HEX_64.test(file.sha256)) throw new Error("not 64 lowercase hex digits");
    }
    const files = f.files.map((file) => `{"name":"${file.name}","sha256":"${file.sha256}"}`).join(",");
    faces.push(`{"scope_string":"${f.scopeString}","likes":${f.likes},"cards":${cards},"recent":${recent},"files":[${files}]}`);
  }
  return `{"date":"${date}","days":${RECENT_DAYS},"faces":[${faces.join(",")}]}\n`;
}
