// Which record of a random-test case counts, and how the cases are counted
// (fuzz/lib/summary.mjs, used by fuzz/summarize.mjs).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findings, judgeCase, resolve, rowStatus, tally } from "../fuzz/lib/summary.mjs";

const noir = (verdict, extra = {}) => ({ circuit: "card_proof_rs2048", verdict, ...extra });
const circom = (verdict, extra = {}) => ({ circuit: "circom card_proof_rs2048", verdict, ...extra });
const record = (rows, extra = {}) => ({ seed: "s", index: 7, rows, ...extra });
const count = (lines) => {
  const t = tally(resolve(lines));
  return { distinct: t.distinct, compared: t.compared.length, unresolved: t.unresolved.length, disagree: t.disagree.length, pending: t.pending.length };
};

describe("rowStatus", () => {
  it("a reject counts as a verdict only when it is a constraint's", () => {
    assert.equal(rowStatus(noir("reject", { layer: "constraint" })), "judged");
    assert.equal(rowStatus(noir("reject", { layer: "abi" })), "unsure");
    assert.equal(rowStatus(noir("error")), "error");
    // Records without `layer`, by their messages.
    assert.equal(rowStatus(noir("reject", { error: "Cannot satisfy constraint" })), "judged");
    assert.equal(rowStatus(noir("reject", { error: "Circuit execution failed: not a scope string" })), "judged");
    assert.equal(rowStatus(noir("reject", { error: "Expected argument `scope`, but none was found" })), "unsure");
    assert.equal(rowStatus(circom("reject", { error: "Error: Assert Failed." })), "judged");
    assert.equal(rowStatus(circom("reject", { error: "Not enough values for input signal tbs" })), "unsure");
  });
});

describe("resolve and tally", () => {
  it("the latest record of a case counts, whichever file it is in", () => {
    const older = record([noir("accept"), circom("accept")], { at: 1 });
    const newer = record([noir("accept"), circom("error")], { at: 2 });
    for (const lines of [[older, newer], [newer, older]]) {
      assert.deepEqual(count(lines), { distinct: 1, compared: 0, unresolved: 1, disagree: 0, pending: 0 });
    }
  });

  it("a record without `at` is older than one with it", () => {
    const original = record([noir("accept"), circom("error")]);
    const rerun = record([noir("accept"), circom("accept")], { at: 5 });
    assert.deepEqual(count([rerun, original]), { distinct: 1, compared: 1, unresolved: 0, disagree: 0, pending: 0 });
  });

  it("latest records that say different things leave the case pending", () => {
    const a = record([noir("accept"), circom("accept")]);
    const b = record([noir("accept"), circom("error")]);
    assert.deepEqual(count([a, b]), { distinct: 1, compared: 0, unresolved: 0, disagree: 0, pending: 1 });
    assert.deepEqual(count([a, { ...a }]), { distinct: 1, compared: 1, unresolved: 0, disagree: 0, pending: 0 });
  });

  it("a case is compared only when every run of it was judged", () => {
    const scopedId = { circuit: "circom card_proof_rs2048 (another scoped ID)", verdict: "error" };
    assert.deepEqual(count([record([noir("accept"), circom("accept"), scopedId])]),
      { distinct: 1, compared: 0, unresolved: 1, disagree: 0, pending: 0 });
    const redc = { circuit: "card_proof_rs2048 (redc as generated)", verdict: "reject", layer: "constraint" };
    assert.deepEqual(count([record([redc, noir("accept"), circom("accept")])]),
      { distinct: 1, compared: 1, unresolved: 0, disagree: 0, pending: 0 });
  });

  it("both judged and differ is a disagreement", () => {
    assert.deepEqual(count([record([noir("reject", { layer: "constraint" }), circom("accept")])]),
      { distinct: 1, compared: 1, unresolved: 0, disagree: 1, pending: 0 });
  });

  it("records of the same time that differ in a row's layer or in a finding leave the case pending, in either order", () => {
    const constraint = record([noir("reject", { layer: "constraint" }), circom("reject", { layer: "constraint" })], { at: 3, issues: [] });
    const abi = record([noir("reject", { layer: "abi" }), circom("reject", { layer: "constraint" })], { at: 3, issues: [] });
    for (const lines of [[constraint, abi], [abi, constraint]]) {
      assert.deepEqual(count(lines), { distinct: 1, compared: 0, unresolved: 0, disagree: 0, pending: 1 });
    }
    const clean = record([noir("accept"), circom("accept")], { at: 4, issues: [] });
    const found = record([noir("accept"), circom("accept")], { at: 4, issues: ["card_proof_rs2048: scope_packed"] });
    for (const lines of [[clean, found], [found, clean]]) {
      assert.deepEqual(count(lines), { distinct: 1, compared: 0, unresolved: 0, disagree: 0, pending: 1 });
      assert.deepEqual(findings(resolve(lines)), [{ key: "s:7", record: found, issue: "card_proof_rs2048: scope_packed" }]);
    }
  });
});

describe("judgeCase", () => {
  it("a run with a reject the fuzzer has no reason to cause keeps the case from being compared, as in the summary", () => {
    const rows = [noir("accept"), circom("accept"), { circuit: "circom card_proof_rs2048 (another scoped ID)", verdict: "reject", layer: "abi" }];
    assert.deepEqual(judgeCase(rows), { pairCompared: true, compared: false, unresolved: true, disagree: false });
    assert.deepEqual(count([record(rows)]), { distinct: 1, compared: 0, unresolved: 1, disagree: 0, pending: 0 });
  });

  it("a reject and an accept differ even when the reject is not a constraint's", () => {
    assert.equal(judgeCase([noir("reject", { layer: "abi" }), circom("accept")]).disagree, true);
  });
});
