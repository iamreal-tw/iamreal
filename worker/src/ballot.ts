// Retired: the monthly vote on card faces was replaced by likes (ADR-0042,
// rewritten 2026-12-02; spec/like.md). spec/ballot.md is gone, and this file
// was moved here from protocol/ only so that the back end keeps building
// until it takes likes instead (#798), which removes it.
//
// The ballot (the former spec/ballot.md): the face ID, the ballot code a card
// signs as its second message, the ballot's one line, the checks that make
// a ballot valid, the ballot log file and its order, the count, and the
// result file. Like a record, everything written has exactly one spelling.
import { asciiBytes, byBytes, sha256, sha256Hex } from "iamreal-protocol/bytes.ts";
import { encodeBase32 } from "iamreal-protocol/base32.ts";
import { parseChallenge } from "iamreal-protocol/challenge.ts";
import { type Day, formatDay } from "iamreal-protocol/date.ts";
import { P } from "iamreal-protocol/field.ts";
import { LINES_PER_FILE, MAX_SEQ, decodeProof, proofLogFileName } from "iamreal-protocol/record.ts";
import { MAX_DAYS_AHEAD, ROOT_DAYS_BEFORE } from "iamreal-protocol/record-rules.ts";
import { parseScopedId } from "iamreal-protocol/scoped-id.ts";
import { type BallotLog, voteScopeMonth } from "./vote-scope.ts";

/** The version tag of the ballot code. */
export const BALLOT_VERSION = "iamreal-ballot-v1";
/** The longest face ID. */
export const MAX_FACE_ID_LENGTH = 32;
/** The name of the result file in the directory of a published ballot log. */
export const RESULT_FILE_NAME = "result.json";

/** True if `face` is a face ID: 1 to 32 characters of a-z, 0-9, "-". */
export function isFaceId(face: string): boolean {
  if (face.length < 1 || face.length > MAX_FACE_ID_LENGTH) return false;
  for (let i = 0; i < face.length; i++) {
    const c = face.charCodeAt(i);
    if (!((c >= 0x61 && c <= 0x7a) || (c >= 0x30 && c <= 0x39) || c === 0x2d)) return false;
  }
  return true;
}

/** The text a ballot code is the hash of: four lines, no trailing LF. */
export function ballotPreimage(scopeString: string, face: string, challenge: string): Uint8Array {
  for (const part of [scopeString, face, challenge]) if (part.includes("\n")) throw new Error("a line of the preimage contains LF");
  return new TextEncoder().encode([BALLOT_VERSION, scopeString, face, challenge].join("\n"));
}

/** "V" followed by the first 30 base32 characters of SHA-256(preimage): 31 ASCII bytes. */
export async function ballotCode(scopeString: string, face: string, challenge: string): Promise<Uint8Array> {
  const digest = await sha256(ballotPreimage(scopeString, face, challenge));
  return asciiBytes("V" + encodeBase32(digest).slice(0, 30));
}

/** The fields of a ballot, each value written exactly as in the line. */
export interface Ballot {
  readonly scopeString: string;
  readonly scopedId: string;
  readonly face: string;
  readonly challenge: string;
  readonly issuer: string;
  readonly smtRoot: string;
  readonly circuit: string;
  readonly proof: string;
}

const LOWER_HEX_64 = /^[0-9a-f]{64}$/;

/**
 * The first field of `ballot` that is not in its format for the ballot log
 * of `scopeString` (spec/ballot.md, "Fields"), by its name in the line, or
 * null if every one is. `scopeString` is the ballot log's vote scope string;
 * a ballot with any other is not one of its ballots. `circuit` is only
 * checked to be 64 lowercase hex digits: whether it is an accepted circuit
 * is part of verifying the ballot.
 */
export function ballotFieldsProblem(scopeString: string, ballot: Ballot): string | null {
  if (ballot.scopeString !== scopeString) return "scope_string";
  if (parseScopedId(ballot.scopedId) === null) return "scoped_id";
  if (!isFaceId(ballot.face)) return "face";
  if (parseChallenge(ballot.challenge) === null) return "challenge";
  if (ballot.issuer !== "G2" && ballot.issuer !== "G3") return "issuer";
  if (!LOWER_HEX_64.test(ballot.smtRoot) || BigInt(`0x${ballot.smtRoot}`) >= P) return "smt_root";
  if (!LOWER_HEX_64.test(ballot.circuit)) return "circuit";
  if (decodeProof(ballot.proof) === null) return "proof";
  return null;
}

/** The ballot's line, written from the template and followed by LF. It does not check the values. */
export function ballotLine(b: Ballot): string {
  return `{"scope_string":"${b.scopeString}","scoped_id":"${b.scopedId}","face":"${b.face}","challenge":"${b.challenge}","issuer":"${b.issuer}","smt_root":"${b.smtRoot}","circuit":"${b.circuit}","proof":"${b.proof}"}\n`;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The ballot a line of the ballot log of `scopeString` is, or null if the
 * line is malformed (spec/ballot.md, "The line"): `line` is the line's bytes
 * up to and including its LF. The line is parsed, every value checked
 * against its format, and the line written again from the template; if the
 * bytes differ, it is malformed.
 */
export function readBallotLine(scopeString: string, line: string): Ballot | null {
  if (!line.endsWith("\n") || line.indexOf("\n") !== line.length - 1) return null;
  let v: unknown;
  try {
    v = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isObject(v)) return null;
  const { scope_string, scoped_id, face, challenge, issuer, smt_root, circuit, proof } = v;
  for (const s of [scope_string, scoped_id, face, challenge, issuer, smt_root, circuit, proof]) if (typeof s !== "string") return null;
  const ballot: Ballot = {
    scopeString: scope_string as string,
    scopedId: scoped_id as string,
    face: face as string,
    challenge: challenge as string,
    issuer: issuer as string,
    smtRoot: smt_root as string,
    circuit: circuit as string,
    proof: proof as string,
  };
  if (ballotFieldsProblem(scopeString, ballot) !== null) return null;
  return ballotLine(ballot) === line ? ballot : null;
}

/** The reason code of an invalid ballot (spec/ballot.md, "Verifying a ballot"). */
export type BallotReason = "proof" | "root" | "month";

/** What the checks of a ballot read besides the ballot itself. */
export interface BallotFacts {
  /** Whether the ballot passes check 1: its proof verifies with the public inputs rebuilt from it, the ballot code among them. */
  readonly verifies: boolean;
  /** The CRL dates of the usable CRLs of the ballot's issuer whose tree has its root; empty if there is none. */
  readonly crlDates: readonly Day[];
}

/**
 * The reason a well-formed ballot of `ballotLog` is invalid, or null if it
 * is valid: the three checks in their order, the first that fails. Throws
 * for a ballot whose scope string is not a vote scope string of `ballotLog`
 * or whose challenge is not one: such a ballot is not well formed.
 */
export function ballotProblem(ballotLog: BallotLog, ballot: Ballot, facts: BallotFacts): BallotReason | null {
  const month = voteScopeMonth(ballotLog, ballot.scopeString);
  const date = parseChallenge(ballot.challenge);
  if (month === null || date === null) throw new Error("not a well-formed ballot of this ballot log");
  if (!facts.verifies) return "proof";
  if (!facts.crlDates.some((crl) => crl - ROOT_DAYS_BEFORE <= date && date <= crl + MAX_DAYS_AHEAD)) return "root";
  if (formatDay(date).slice(0, 7) !== month) return "month";
  return null;
}

/**
 * Ballots in the order of the ballot log file (spec/ballot.md, "The ballot
 * log"), from `received`, the ballots in the order the server received
 * them: ascending by scoped ID, the ballots of one scoped ID in the order
 * they were received. `received` is not changed.
 */
export function inBallotLogOrder<T extends { readonly scopedId: string }>(received: readonly T[]): T[] {
  return received
    .map((ballot, i) => ({ ballot, i }))
    .sort((a, b) => byBytes(a.ballot.scopedId, b.ballot.scopedId) || a.i - b.i)
    .map(({ ballot }) => ballot);
}

/** Why a ballot log file is broken: a line that is malformed, or a line whose scoped ID is less than the one before it. */
export type BallotLogFileCode = "line" | "order";

/** A ballot log file as read: its ballots in the order of the file, or the first line that fails (counting from 1) and its code. */
export type BallotLogFileRead = { valid: true; ballots: Ballot[] } | { valid: false; line: number; code: BallotLogFileCode };

/**
 * Reads the ballot log file of `scopeString` (spec/ballot.md, "Check a
 * file"): `bytes` are the file's bytes as downloaded (the published files
 * concatenated in name order), not decoded first, so that a byte order mark
 * and bytes that are not UTF-8 are seen.
 */
export function readBallotLogFile(scopeString: string, bytes: Uint8Array): BallotLogFileRead {
  const ballots: Ballot[] = [];
  let start = 0;
  let last: string | null = null;
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  while (start < bytes.length) {
    const lf = bytes.indexOf(0x0a, start);
    const number = ballots.length + 1;
    if (lf < 0) return { valid: false, line: number, code: "line" };
    let text: string;
    try {
      text = decoder.decode(bytes.subarray(start, lf + 1));
    } catch {
      return { valid: false, line: number, code: "line" };
    }
    const ballot = readBallotLine(scopeString, text);
    if (ballot === null) return { valid: false, line: number, code: "line" };
    if (last !== null && byBytes(ballot.scopedId, last) < 0) return { valid: false, line: number, code: "order" };
    last = ballot.scopedId;
    ballots.push(ballot);
    start = lf + 1;
  }
  return { valid: true, ballots };
}

/** The votes of one face. */
export interface FaceVotes {
  readonly face: string;
  readonly votes: number;
}

/** The count of a ballot log (spec/ballot.md, "Counting"). */
export interface BallotCount {
  /** The number of scoped IDs that have a valid ballot. */
  readonly cards: number;
  /** Every face with at least one vote, in ascending order of the face ID. */
  readonly faces: readonly FaceVotes[];
}

/**
 * Counts a ballot log: `ballots` are its ballots in the order of the file,
 * each with whether it is valid (ballotProblem gave null). Each scoped ID
 * counts once, for the face of its last valid ballot.
 */
export function countBallots(ballots: readonly { readonly scopedId: string; readonly face: string; readonly valid: boolean }[]): BallotCount {
  const lastValid = new Map<string, string>();
  for (const b of ballots) if (b.valid) lastValid.set(b.scopedId, b.face);
  const votes = new Map<string, number>();
  for (const face of lastValid.values()) votes.set(face, (votes.get(face) ?? 0) + 1);
  const faces = [...votes].map(([face, n]) => ({ face, votes: n })).sort((a, b) => byBytes(a.face, b.face));
  return { cards: lastValid.size, faces };
}

/** A file of a published ballot log, as the result file lists it. */
export interface BallotLogFile {
  readonly name: string;
  /** SHA-256 of the file's bytes: 64 lowercase hex digits. */
  readonly sha256: string;
}

/** The name, in the directory of a published ballot log, of the file that follows the first `before` ballots. */
export function ballotLogFileName(before: number): string {
  return proofLogFileName(before);
}

/**
 * The files of the published ballot log whose lines are `lines` (each with
 * its LF, in the order of the file): cut every 1,000 lines, each with its
 * name, its content and the SHA-256 of its bytes. No lines, no file.
 */
export async function ballotLogFiles(lines: readonly string[]): Promise<(BallotLogFile & { readonly content: string })[]> {
  const files: (BallotLogFile & { content: string })[] = [];
  for (let before = 0; before < lines.length; before += LINES_PER_FILE) {
    const content = lines.slice(before, before + LINES_PER_FILE).join("");
    files.push({ name: ballotLogFileName(before), content, sha256: await sha256Hex(new TextEncoder().encode(content)) });
  }
  return files;
}

/** What the result file says. */
export interface BallotResult {
  /** The vote scope string of the ballot log. */
  readonly scopeString: string;
  /** The number of lines of the ballot log, valid and invalid. */
  readonly ballots: number;
  readonly count: BallotCount;
  /** The files of the published ballot log, in name order. */
  readonly files: readonly BallotLogFile[];
}

const isCount = (n: number, least: number): boolean => Number.isSafeInteger(n) && n >= least && n <= MAX_SEQ;

/**
 * The result file (spec/ballot.md, "The result file"), written from its
 * template and followed by LF. Throws for a value outside its format, for
 * faces or files that are not in order, and for votes that do not add up
 * to the cards.
 */
export function ballotResult(ballotLog: BallotLog, result: BallotResult): string {
  if (voteScopeMonth(ballotLog, result.scopeString) === null) throw new Error("not a vote scope string of this ballot log");
  const { cards, faces } = result.count;
  if (!isCount(result.ballots, 0) || !isCount(cards, 0) || cards > result.ballots) throw new Error("not a number of ballots or of cards");
  let sum = 0;
  for (const [i, f] of faces.entries()) {
    if (!isFaceId(f.face) || !isCount(f.votes, 1)) throw new Error("not a face and its votes");
    if (i > 0 && byBytes(faces[i - 1]!.face, f.face) >= 0) throw new Error("the faces are not in ascending order");
    sum += f.votes;
  }
  if (sum !== cards) throw new Error("the votes do not add up to the cards");
  if (result.files.length !== Math.ceil(result.ballots / LINES_PER_FILE)) throw new Error("not the files of this many ballots");
  for (const [i, f] of result.files.entries()) {
    if (f.name !== ballotLogFileName(i * LINES_PER_FILE)) throw new Error("not the name of this file");
    if (!LOWER_HEX_64.test(f.sha256)) throw new Error("not 64 lowercase hex digits");
  }
  const facesText = faces.map((f) => `{"face":"${f.face}","votes":${f.votes}}`).join(",");
  const filesText = result.files.map((f) => `{"name":"${f.name}","sha256":"${f.sha256}"}`).join(",");
  return `{"scope_string":"${result.scopeString}","ballots":${result.ballots},"cards":${cards},"faces":[${facesText}],"files":[${filesText}]}\n`;
}
