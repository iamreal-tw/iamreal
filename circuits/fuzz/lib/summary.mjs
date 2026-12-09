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

// Everything in a record that changes what the case counts as: each run's
// verdict and status, and the findings.
const outcome = (l) => JSON.stringify([l.rows.map((r) => [r.circuit, r.verdict, rowStatus(r)]), [...(l.issues ?? [])].sort()]);

/**
 * The record that counts for each case (seed and index): the one with the
 * latest `at`; a record without one (written before `at` was) is older
 * than any with one. When the latest are several and differ in anything
 * that changes how the case counts, the case is pending, and all of them
 * are kept. Returns { latest: Map(key, record), pending: [key],
 * conflicts: Map(key, [record]) }.
 */
export function resolve(lines) {
  const groups = new Map();
  for (const l of lines) {
    const key = `${l.seed}:${l.index}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(l);
  }
  const latest = new Map();
  const conflicts = new Map();
  for (const [key, group] of groups) {
    const top = Math.max(...group.map((l) => l.at ?? -1));
    const candidates = group.filter((l) => (l.at ?? -1) === top);
    if (new Set(candidates.map(outcome)).size > 1) conflicts.set(key, candidates);
    else latest.set(key, candidates[candidates.length - 1]);
  }
  return { latest, pending: [...conflicts.keys()], conflicts };
}

/** Whether a run is one of the compared pair: Noir's or circom's card proof, as generated for both. */
const isMain = (row) => /^(circom )?card_proof_rs\d+$/.test(row.circuit);
const judged = (v) => v === "accept" || v === "reject";

/**
 * How one case counts; the runner (exec.mjs) and the summary both use it.
 * `pairCompared`, both circuits judged the same inputs; `compared`, that and
 * every other run of the case was judged too; `unresolved`, a run is in
 * error or unsure (a fresh run decides it); `disagree`, the pair accepts
 * and rejects, whatever the reject's layer.
 */
export function judgeCase(rows) {
  const status = rows.map(rowStatus);
  const main = rows.filter(isMain);
  const pairCompared = main.length === 2 && main.every((r) => rowStatus(r) === "judged");
  const unresolved = status.some((s) => s === "error" || s === "unsure");
  const disagree = main.length === 2 && main.every((r) => judged(r.verdict)) && main[0].verdict !== main[1].verdict;
  return { pairCompared, compared: pairCompared && !unresolved, unresolved, disagree };
}

/**
 * Counts over the records that count, all on the same footing (judgeCase).
 */
export function tally({ latest, pending }) {
  const compared = [], unresolved = [], disagree = [];
  for (const [key, l] of latest) {
    const c = judgeCase(l.rows);
    if (c.unresolved) unresolved.push(key);
    else if (c.compared) compared.push(key);
    if (c.disagree) disagree.push(key);
  }
  return { distinct: latest.size + pending.length, compared, unresolved, disagree, pending };
}

/**
 * Every finding of the records that count, and of every record of a pending
 * case: a finding never drops out because a record of the same time won.
 */
export function findings({ latest, conflicts }) {
  const out = [];
  for (const [key, l] of latest) for (const issue of l.issues ?? []) out.push({ key, record: l, issue });
  for (const [key, group] of conflicts) for (const l of group) for (const issue of l.issues ?? []) out.push({ key, record: l, issue });
  return out;
}
