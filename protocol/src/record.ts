// The record (spec/record.md): its fields and their formats, its one line,
// its hash, and the proof log fingerprint. A record has exactly one spelling:
// the line is written from a template, and a line is read by writing it
// again and comparing bytes.
import { byBytes, sha256Hex } from "./bytes.ts";
import { parseChallenge } from "./challenge.ts";
import { type Day, formatDay } from "./date.ts";
import { accountCommitment, type PublishedAccount, validCommitment, validSalt } from "./declaration-code.ts";
import { P, TOM_P } from "./field.ts";
import { platformsOf } from "./platforms.ts";
import { type ProofLog, lookupScope } from "./scope.ts";
import { parseScopedId } from "./noir-scoped-id.ts";
import { parseScopedId as parseCircomScopedId } from "./scoped-id.ts";

/** The version tag of the record hash. */
export const RECORD_VERSION = "iamreal-record-v1";
/** The version tag of the proof log fingerprint. */
export const FINGERPRINT_VERSION = "iamreal-fingerprint-v1";
/** The proof log fingerprint of the proof log without a record: 64 zeros. */
export const EMPTY_FINGERPRINT = "0".repeat(64);
/** The redaction log is empty until redactions are supported. */
export const EMPTY_REDACTIONS = { redactions: 0, redactions_hash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855" } as const;
/** The largest `seq`: 2^53 − 1. */
export const MAX_SEQ = Number.MAX_SAFE_INTEGER;
/** The frozen Noir format's proof length, retained for its reference vectors. */
export const PROOF_LENGTH = 14656;
/** A proof in a Noir record: standard base64 with padding of PROOF_LENGTH bytes. */
export const PROOF_TEXT_LENGTH = 19544;
/** Decoded proof sizes ever registered for proof logs. Append new registrations; never remove a historical size. */
export const HISTORICAL_PROOF_LENGTHS = [PROOF_LENGTH, 112459, 113003] as const;
/** The explicit parsing context for frozen Noir reference records. */
export const NOIR_REFERENCE_FORMAT = "noir-reference" as const;
export type RecordFormat = "v2" | typeof NOIR_REFERENCE_FORMAT;

/** An account of a record's list. */
export type RecordAccount = PublishedAccount;

/** The fields of a record except `seq`, each value written exactly as in the line: what a card proof submits. */
export interface RecordFields {
  readonly scopeString: string;
  readonly scopedId: string;
  /** The whole list, in the order of the line. */
  readonly accounts: readonly RecordAccount[];
  readonly challenge: string;
  readonly issuer: string;
  readonly smtRoot: string;
  readonly circuit: string;
  readonly proof: string;
}

/** A record of a proof log. */
export interface ProofLogRecord extends RecordFields {
  readonly seq: number;
}

const LOWER_HEX_64 = /^[0-9a-f]{64}$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/**
 * The bytes of a proof written as in a record, or null if `text` is not the
 * canonical base64 spelling of proof bytes, optionally of `expectedLength`.
 * Exact lengths belong to the selected circuit, not to base64 itself.
 */
export function decodeProof(text: string, expectedLength?: number): Uint8Array | null {
  if (!BASE64.test(text) || text.length === 0) return null;
  let binary: string;
  try {
    binary = atob(text);
  } catch {
    return null;
  }
  if (binary.length === 0 || (expectedLength !== undefined && binary.length !== expectedLength) || btoa(binary) !== text) return null;
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/**
 * What is wrong with an account list of `proofLog` (spec/record.md, "The
 * account list"), or null: every platform is an ID of the proof log's table,
 * the platforms are in strictly ascending order by byte value, and every
 * username is in the format of its own platform. Account by account: its
 * platform, then its place after the account before, then its username.
 */
export function accountsProblem(proofLog: ProofLog, accounts: readonly RecordAccount[]): "platform" | "order" | "username" | "salt" | "commitment" | null {
  const table = platformsOf(proofLog);
  let last: string | null = null;
  for (const a of accounts) {
    const row = table.find((p) => p.platform === a.platform);
    if (row === undefined) return "platform";
    if (last !== null && byBytes(last, a.platform) >= 0) return "order";
    if ("commitment" in a) {
      if (!validCommitment(a.commitment)) return "commitment";
    } else {
      if (!row.format.accepts(a.username)) return "username";
      if (!validSalt(a.salt)) return "salt";
    }
    last = a.platform;
  }
  return null;
}

/**
 * The first field of `fields` that is not in its format for `proofLog`
 * (spec/record.md, "Fields"), by its name in the line, or null if every one
 * is. `circuit` is only checked to be 64 lowercase hex digits: whether it is
 * an accepted circuit, and the one of `issuer`, is part of verifying the
 * record.
 */
export function fieldsProblem(
  proofLog: ProofLog,
  fields: RecordFields,
  format: RecordFormat = "v2",
  historicalProofLengths: readonly number[] = HISTORICAL_PROOF_LENGTHS,
): string | null {
  if (!lookupScope(proofLog, fields.scopeString)) return "scope_string";
  if (format === NOIR_REFERENCE_FORMAT) {
    if (parseScopedId(fields.scopedId) === null) return "scoped_id";
  } else if (parseCircomScopedId(fields.scopedId) === null) return "scoped_id";
  if (accountsProblem(proofLog, fields.accounts) !== null) return "accounts";
  if (parseChallenge(fields.challenge) === null) return "challenge";
  if (fields.issuer !== "G2" && fields.issuer !== "G3") return "issuer";
  if (!LOWER_HEX_64.test(fields.smtRoot) || BigInt(`0x${fields.smtRoot}`) >= (format === NOIR_REFERENCE_FORMAT ? P : TOM_P)) return "smt_root";
  if (!LOWER_HEX_64.test(fields.circuit)) return "circuit";
  // The frozen reference has its own exact encoding. Current v2 records use
  // the proof log's append-only historical length set, independent of circuit.
  if (format === NOIR_REFERENCE_FORMAT) return decodeProof(fields.proof, PROOF_LENGTH) === null ? "proof" : null;
  const proof = decodeProof(fields.proof);
  if (proof === null || !historicalProofLengths.includes(proof.length)) return "proof";
  return null;
}

/** Whether one well-formed record matches a registered circuit row. A null
 * result means the row accepts this digest, issuer and exact proof length. */
export function proofCircuitProblem(fields: RecordFields, rows: readonly { readonly verificationKeySha256: string; readonly issuer: string; readonly proofLength: number }[]): "proof" | null {
  const row = rows.find((candidate) => candidate.verificationKeySha256 === fields.circuit);
  if (row === undefined || row.issuer !== fields.issuer) return "proof";
  return decodeProof(fields.proof, row.proofLength) === null ? "proof" : null;
}

/** The account list written from its template, as it is in the line. It does not check the values. */
export function accountsText(accounts: readonly RecordAccount[]): string {
  return JSON.stringify(accounts.map((a) => "commitment" in a
    ? { platform: a.platform, commitment: a.commitment }
    : { platform: a.platform, username: a.username, salt: a.salt }));
}

/** The record's line, written from the template and followed by LF. It does not check the values. */
export function recordLine(r: ProofLogRecord): string {
  return `{"seq":${r.seq},"scope_string":"${r.scopeString}","scoped_id":"${r.scopedId}","accounts":${accountsText(r.accounts)},"challenge":"${r.challenge}","issuer":"${r.issuer}","smt_root":"${r.smtRoot}","circuit":"${r.circuit}","proof":"${r.proof}"}\n`;
}

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

/** The record hash: SHA-256 of the version tag and the nine fields as written in the line, separated by LF; 64 lowercase hex digits. */
export async function recordHash(r: ProofLogRecord): Promise<string> {
  const commitments = await Promise.all(r.accounts.map(async (a) => ({ platform: a.platform, commitment: await accountCommitment(a) })));
  return sha256Hex(utf8([RECORD_VERSION, String(r.seq), r.scopeString, r.scopedId, JSON.stringify(commitments), r.challenge, r.issuer, r.smtRoot, r.circuit, r.proof].join("\n")));
}

/** `fingerprint(n)` from `fingerprint(n − 1)` and `record_hash(n)`, each 64 lowercase hex digits. */
export function nextFingerprint(fingerprint: string, recordHashOfNext: string): Promise<string> {
  if (!LOWER_HEX_64.test(fingerprint) || !LOWER_HEX_64.test(recordHashOfNext)) throw new Error("not 64 lowercase hex digits");
  return sha256Hex(utf8(`${FINGERPRINT_VERSION}\n${fingerprint}\n${recordHashOfNext}`));
}

/** A full file of the log directory has this many lines (spec/record.md, "The published proof log"). */
export const LINES_PER_FILE = 1000;

/** `before`, the number of records before a log file, as the 16 digits of its name. */
function fileNumber(before: number): string {
  if (!Number.isSafeInteger(before) || before < 0 || before % LINES_PER_FILE !== 0) throw new Error("not a number of records a log file follows");
  return String(before).padStart(16, "0");
}

/** The name, in the log directory, of the log file that follows the first `before` records: `before` in 16 digits, then `.jsonl`. */
export function proofLogFileName(before: number): string {
  return `${fileNumber(before)}.jsonl`;
}

/** The path, in the log directory, of the record hash list of the log file `proofLogFileName(before)`. */
export function hashListName(before: number): string {
  return `hashes/${fileNumber(before)}.txt`;
}

/**
 * The record hash list of a log file (spec/record.md, "Record hash
 * lists"): `fingerprintBefore` is the proof log fingerprint at the end of the
 * file before it (EMPTY_FINGERPRINT for the first file), `recordHashes` the
 * record hash of each of its lines, in order. Each value is followed by LF.
 */
export function hashList(fingerprintBefore: string, recordHashes: readonly string[]): string {
  for (const value of [fingerprintBefore, ...recordHashes]) if (!LOWER_HEX_64.test(value)) throw new Error("not 64 lowercase hex digits");
  return [fingerprintBefore, ...recordHashes].map((value) => `${value}\n`).join("");
}

/** The name of the fingerprint file in the log directory (spec/record.md, "The published proof log"). */
export const FINGERPRINT_FILE_NAME = "fingerprints.jsonl";

/** A line of the fingerprint file: the proof log as it was published on one date in Taiwan. */
export interface FingerprintLine {
  /** The date in Taiwan on which the line was written. */
  readonly date: Day;
  /** The number of records at that moment. */
  readonly count: number;
  /** `fingerprint(count)`: 64 lowercase hex digits, EMPTY_FINGERPRINT for a count of 0. */
  readonly fingerprint: string;
  readonly redactions?: number;
  readonly redactions_hash?: string;
}

/**
 * A line of the fingerprint file written from its template and followed by
 * LF. Throws for a count that is not 0 to MAX_SEQ or a fingerprint that is
 * not 64 lowercase hex digits; whether the fingerprint is the proof log's is
 * for whoever holds the proof log.
 */
export function fingerprintLine(line: FingerprintLine): string {
  if (!Number.isSafeInteger(line.count) || line.count < 0) throw new Error("not a number of records");
  if (!LOWER_HEX_64.test(line.fingerprint)) throw new Error("not 64 lowercase hex digits");
  const count = line.redactions ?? 0;
  const hash = line.redactions_hash ?? EMPTY_REDACTIONS.redactions_hash;
  if (!Number.isSafeInteger(count) || count < 0 || !validCommitment(hash) ||
      (count === 0 ? hash !== EMPTY_REDACTIONS.redactions_hash : line.redactions_hash === undefined)) throw new Error("redactions");
  return `{"date":"${formatDay(line.date)}","count":${line.count},"fingerprint":"${line.fingerprint}","redactions":${count},"redactions_hash":"${hash}"}\n`;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The record a line of a log file of `proofLog` is, or null if the line is
 * malformed (spec/record.md, "Check a line"): `line` is the line's bytes up
 * to and including its LF. The line is parsed, every value checked against
 * its format, and the line written again from the template; if the bytes
 * differ, it is malformed. That one comparison refuses whatever JSON allows
 * beyond the template.
 */
export function readRecordLine(
  proofLog: ProofLog,
  line: string,
  format: RecordFormat = "v2",
  historicalProofLengths: readonly number[] = HISTORICAL_PROOF_LENGTHS,
): ProofLogRecord | null {
  if (!line.endsWith("\n") || line.indexOf("\n") !== line.length - 1) return null;
  let v: unknown;
  try {
    v = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isObject(v)) return null;
  const { seq, scope_string, scoped_id, accounts, challenge, issuer, smt_root, circuit, proof } = v;
  if (typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 1) return null;
  for (const s of [scope_string, scoped_id, challenge, issuer, smt_root, circuit, proof]) if (typeof s !== "string") return null;
  if (!Array.isArray(accounts)) return null;
  const list: RecordAccount[] = [];
  for (const a of accounts as unknown[]) {
    if (!isObject(a) || typeof a.platform !== "string") return null;
    if ("commitment" in a) {
      if (!validCommitment(a.commitment)) return null;
      list.push({ platform: a.platform, commitment: a.commitment });
      continue;
    }
    if (typeof a.username !== "string" || !validSalt(a.salt)) return null;
    list.push({ platform: a.platform, username: a.username, salt: a.salt });
  }
  const record: ProofLogRecord = {
    seq,
    scopeString: scope_string as string,
    scopedId: scoped_id as string,
    accounts: list,
    challenge: challenge as string,
    issuer: issuer as string,
    smtRoot: smt_root as string,
    circuit: circuit as string,
    proof: proof as string,
  };
  if (fieldsProblem(proofLog, record, format, historicalProofLengths) !== null) return null;
  return recordLine(record) === line ? record : null;
}
