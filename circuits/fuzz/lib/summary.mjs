// Which record of a case counts, and what it says: summarize.mjs and its
// test (tests/fuzz-summary.test.mjs) use these.
import { classifyCircomError } from "../../tests/lib/circom.mjs";

// The ACVM's messages for a failed assertion or constraint. Records written
// before rows carried `layer` are judged by these; noir_js's own errors were
// already recorded as "error" then.
const NOIR_CONSTRAINT = /^(Cannot satisfy constraint|Circuit execution failed: |Failed to solve )/;

/**
 * "judged" (an accept, or a reject by a constraint), "error" (an executor
 * error), "unsure" (a reject the fuzzer has no reason to cause: one at the
 * ABI, which no generated case aims at, or one whose message is not a
 * constraint's), or "n/a".
 */
export function rowStatus(row) {
  if (row.verdict === "accept") return "judged";
  if (row.verdict === "error") return "error";
  if (row.verdict !== "reject") return "n/a";
  const layer = row.layer ?? (row.circuit.startsWith("circom")
    ? classifyCircomError(row.error ?? "").layer
    : NOIR_CONSTRAINT.test(row.error ?? "") ? "constraint" : undefined);
  return layer === "constraint" ? "judged" : "unsure";
}

const outcome = (l) => JSON.stringify(l.rows.map((r) => [r.circuit, r.verdict]));

/**
 * The record that counts for each case (seed and index): the one with the
 * latest `at`; a record without one (written before `at` was) is older
 * than any with one. When the latest are several and say different things,
 * the case is pending. Returns { latest: Map(key, record), pending: [key] }.
 */
export function resolve(lines) {
  const groups = new Map();
  for (const l of lines) {
    const key = `${l.seed}:${l.index}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(l);
  }
  const latest = new Map();
  const pending = [];
  for (const [key, group] of groups) {
    const top = Math.max(...group.map((l) => l.at ?? -1));
    const candidates = group.filter((l) => (l.at ?? -1) === top);
    if (new Set(candidates.map(outcome)).size > 1) pending.push(key);
    else latest.set(key, candidates[candidates.length - 1]);
  }
  return { latest, pending };
}

/**
 * Counts over the records that count, all on the same footing: `compared`,
 * cases where both circuits judged the same inputs and every other run of
 * the case was judged too; `unresolved`, cases with a row in error or
 * unsure (a fresh run decides them); `disagree`, cases where both judged
 * and differ.
 */
export function tally({ latest, pending }) {
  const compared = [], unresolved = [], disagree = [];
  for (const [key, l] of latest) {
    const status = l.rows.map(rowStatus);
    const main = l.rows.map((r, i) => [r, status[i]]).filter(([r]) => /^(circom )?card_proof_rs\d+$/.test(r.circuit));
    const pair = main.length === 2 && main.every(([, s]) => s === "judged");
    if (status.some((s) => s === "error" || s === "unsure")) unresolved.push(key);
    else if (pair) compared.push(key);
    if (pair && main[0][0].verdict !== main[1][0].verdict) disagree.push(key);
  }
  return { distinct: latest.size + pending.length, compared, unresolved, disagree, pending };
}
