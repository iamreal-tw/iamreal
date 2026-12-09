// The index of the CRL archive (spec/revocation-tree.md, "Archive index"):
// one line per file, in one spelling and one order, and what the proof log's
// object is told of it. The Go crl/ (index.go) writes the same bytes from
// the same files.
import { hexOf } from "iamreal-protocol/bytes.ts";
import type { CrlReading } from "./crl.ts";
import { ISSUER_NAMES, type IssuerName } from "./issuers.ts";

/** Marks archive and proof log roots built with the current tree algorithm. */
export const CRL_TREE_ID = "poseidon7-tom256";
export const CRL_INDEX_KEY = "crl/index.jsonl";

export type CrlOrder = Pick<IndexLine, "crlNumber" | "sha256">;

/** One line of the index. Every field is the text of the line; `-` stands for a missing value. */
export interface IndexLine {
  readonly issuer: IssuerName | "-";
  readonly crlNumber: string;
  readonly thisUpdate: string;
  readonly nextUpdate: string;
  readonly crlDate: string;
  readonly sha256: string;
  /** The root, 64 hex digits; for a file that is not usable, `-` and the reason code. */
  readonly root: string;
}

/**
 * The line of the file with this SHA-256, from what was read of it
 * (src/crl.ts) and, if it is usable, the root of its tree as 32 big-endian
 * bytes.
 */
export function lineOf(sha256: string, reading: CrlReading, root: Uint8Array | undefined): IndexLine {
  return {
    issuer: reading.issuer,
    crlNumber: reading.crlNumber,
    thisUpdate: reading.thisUpdate,
    nextUpdate: reading.nextUpdate,
    crlDate: reading.crlDate,
    sha256,
    root: root === undefined ? `-${reading.reason}` : hexOf(root),
  };
}

/** Whether the line is of a usable CRL: its root is a root. */
export const usable = (line: IndexLine): boolean => !line.root.startsWith("-");

function formatLine(l: IndexLine): string {
  return `{"issuer":"${l.issuer}","crl_number":"${l.crlNumber}","this_update":"${l.thisUpdate}","next_update":"${l.nextUpdate}","crl_date":"${l.crlDate}","sha256":"${l.sha256}","root":"${l.root}"}\n`;
}

/** Compares decimal numbers without leading zeros, `-` before every number. */
export function compareNumbers(a: string, b: string): number {
  if (a === b) return 0;
  if (a === "-") return -1;
  if (b === "-") return 1;
  if (a.length !== b.length) return a.length - b.length;
  return a < b ? -1 : 1;
}

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The order of two CRLs of the same issuer, oldest first. */
export const compareCrls = (a: CrlOrder, b: CrlOrder): number => compareNumbers(a.crlNumber, b.crlNumber) || compareText(a.sha256, b.sha256);

const compareLines = (a: IndexLine, b: IndexLine): number => compareText(a.issuer, b.issuer) || compareCrls(a, b);

/** The lines as an index file: sorted by issuer, then CRL number as a number, then SHA-256. */
export function formatIndex(lines: readonly IndexLine[]): string {
  return [...lines].sort(compareLines).map(formatLine).join("");
}

/** Two usable CRLs of one issuer key, `from` just before `to` (spec/revocation-tree.md, "CRL patches"). */
export interface PatchPair {
  readonly from: IndexLine;
  readonly to: IndexLine;
}

/** Every pair of the lines that has a CRL patch, in the order of the index. */
export function patchPairs(lines: readonly IndexLine[]): PatchPair[] {
  const sorted = lines.filter(usable).sort(compareLines);
  return sorted.flatMap((to, i) => (i > 0 && sorted[i - 1]!.issuer === to.issuer ? [{ from: sorted[i - 1]!, to }] : []));
}

const TIME = String.raw`-|-?\d{4,}-\d\d-\d\dT\d\d:\d\d:\d\dZ`;
const LINE = new RegExp(
  String.raw`^\{"issuer":"(G2|G3|-)","crl_number":"(-|0|[1-9]\d*)","this_update":"(${TIME})","next_update":"(${TIME})","crl_date":"(-|-?\d{4,}-\d\d-\d\d)","sha256":"([0-9a-f]{64})","root":"([0-9a-f]{64}|-[a-z0-9_]+)"\}$`,
);

/**
 * The lines of an index file that are written as the spec writes them, one
 * per SHA-256. A line that is not, a second line of the same file, and
 * anything after the last LF are left out: the mirror reads the file again
 * and writes its line anew.
 */
export function readIndex(text: string): IndexLine[] {
  const lines = new Map<string, IndexLine>();
  for (const raw of text.split("\n").slice(0, -1)) {
    const m = LINE.exec(raw);
    if (m === null || lines.has(m[6]!)) continue;
    const line: IndexLine = { issuer: m[1] as IndexLine["issuer"], crlNumber: m[2]!, thisUpdate: m[3]!, nextUpdate: m[4]!, crlDate: m[5]!, sha256: m[6]!, root: m[7]! };
    // A root comes with the key that signed it and the CRL's number and date.
    if (usable(line) && (line.issuer === "-" || line.crlNumber === "-" || line.crlDate === "-")) continue;
    lines.set(line.sha256, line);
  }
  return [...lines.values()];
}

/** A usable CRL as the proof log's object keeps it. */
export interface KnownCrl {
  /** The root of its tree: 64 lowercase hex digits, as a record's `smt_root`. */
  readonly root: string;
  /** `cRLNumber`, in decimal. */
  readonly crlNumber: string;
  /** The CRL date: `thisUpdate` as a date in Taiwan, `YYYY-MM-DD`. */
  readonly crlDate: string;
}

/**
 * For each issuer key, its newest usable CRLs in the archive: at most two,
 * the newest first, using the same order as the archive index
 * (spec/revocation-tree.md, "Who checks what").
 */
export type NewestCrls = Readonly<Record<IssuerName, readonly KnownCrl[]>>;

/** How many CRLs of each issuer key count as its newest. */
const NEWEST = 2;

/** A `NewestCrls` from what `of` gives for each issuer key. */
export function newestOfEach(of: (issuer: IssuerName) => readonly KnownCrl[]): NewestCrls {
  return Object.fromEntries(ISSUER_NAMES.map((issuer) => [issuer, of(issuer)])) as NewestCrls;
}

/** The newest two usable index lines for an issuer, in intake order. */
export function newestCrlLines(lines: readonly IndexLine[], issuer: IssuerName): IndexLine[] {
  return lines.filter((l) => l.issuer === issuer && usable(l)).sort((a, b) => compareCrls(b, a)).slice(0, NEWEST);
}

/** The newest usable CRLs of each issuer key among the lines. */
export function newestCrls(lines: readonly IndexLine[]): NewestCrls {
  return newestOfEach((issuer) => newestCrlLines(lines, issuer).map(({ root, crlNumber, crlDate }) => ({ root, crlNumber, crlDate })));
}
