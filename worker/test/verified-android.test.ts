// The candidate's decision consumes the read-only verdict of #1599. It never
// starts Actions or writes an app status. The serialized parent owns dispatch.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { decideAndroid } from "../../.github/workflows/verified-android.ts";
import checklist from "./verified-checklist.json" with { type: "json" };

const request = { sha: "a".repeat(40), main: "b".repeat(40), version: checklist.version };
const source = (run_id: number, attempt = 1) => ({
  run_id, attempt, url: `https://github.com/iamreal-tw/iamreal/actions/runs/${run_id}/attempts/${attempt}`,
});
const native = {
  sha: request.sha, version: request.version, state: "success", reason: "complete", sources: [source(41, 2)],
  supplement: { state: "none", sources: [] },
};

test("reuse the complete native push with its run and attempt, without starting a second flow", async () => {
  const result = await decideAndroid(request, () => native);
  assert.deepEqual(result, {
    ...request, query: "android", action: "use", source: "push", evidence: native,
    workflows: { "android-flow.yml": { state: "success", reason: "complete", sources: [source(41, 2)] } },
  });
});

const running = { ...native, state: "in_progress", reason: "queued" };
const absent = { ...native, state: "unknown", reason: "no_native_run", sources: [] };
const superseded = {
  ...native, state: "superseded", reason: "replaced_while_pending", sources: [source(41)],
  replacement: { ...source(42), sha: request.main },
};

async function decide(answers: unknown[], reconcile = false) {
  const seen: unknown[] = [];
  const result = await decideAndroid(request, (input) => {
    seen.push(input);
    return answers[seen.length - 1];
  }, { reconcile, polls: 3, interval: 0 });
  assert.deepEqual(seen, answers.map(() => request));
  return result;
}

test("wait for the same native run, stop at the limit even during reconciliation", async () => {
  assert.equal((await decide([running, native])).action, "use");
  const timedOut = await decide([running, running, running], true);
  assert.equal(timedOut.action, "stop");
  assert.deepEqual([timedOut.state, timedOut.reason], ["unknown", "timeout"]);
});

test("full-round results and another main limit cannot stand in for the android query", async () => {
  for (const query of ["exact", "latest"]) {
    const full = { ...native, query, main: request.main, base: null, cold_rebuild: true,
      workflows: { "android-flow.yml": { state: "success", reason: "complete", sources: [source(77)] } } };
    assert.equal((await decide([full])).action, "stop");
    assert.equal((await decide([absent, { ...absent, query, main: request.main }], true)).action, "stop");
  }
  assert.equal((await decide([{ ...native, query: "android", main: request.sha }])).action, "stop");
  assert.equal((await decide([{ ...native, query: "android" }])).action, "stop");
  assert.equal((await decide([{ ...native, main: request.main }])).action, "stop");
  assert.equal((await decide([{ ...native, workflows: {} }])).action, "stop");
  assert.equal((await decide([{ ...native, query: "android", main: request.main }])).action, "use");
});

test("only a confirmed replacement or reconciled absence may start one supplement, after a fresh query", async () => {
  assert.equal((await decide([absent])).action, "stop");
  for (const eligible of [superseded, absent]) {
    const reconcile = eligible === absent;
    const plan = await decide([eligible, eligible], reconcile);
    assert.equal(plan.action, "supplement");
    assert.equal("workflows" in plan, false);
    assert.equal((await decide([eligible, native], reconcile)).action, "use");
    assert.equal((await decide([eligible, running, native], reconcile)).action, "use");
    assert.equal((await decide([eligible, { ...native, state: "failure" }], reconcile)).action, "stop");
  }
});

const supplement = (state: string) => ({ state, sources: [source(55)] });

test("recheck both sources across rounds and use a complete supplement only for the common checks", async () => {
  const active = { ...superseded, supplement: supplement("in_progress") };
  const done = { ...superseded, supplement: supplement("success") };
  const result = await decide([superseded, active, done]);
  assert.deepEqual(result, {
    ...request, query: "android", action: "use", source: "supplement", evidence: done,
    workflows: { "android-flow.yml": { state: "success", reason: "complete", sources: [source(55)] } },
  });
  assert.equal((await decide([done])).action, "use");
  for (const state of ["unknown", "failure"]) {
    assert.equal((await decide([superseded, { ...done, supplement: supplement(state) }])).action, "stop");
    assert.equal((await decide([{ ...native, state, supplement: supplement("success") }])).action, "stop");
  }
});

test("ambiguous, incomplete, conflicting and failed results never pass or start a supplement", async () => {
  for (const invalid of [
    null, {}, { ...native, sha: request.main }, { ...native, version: request.version + 1 }, { ...native, sources: [] },
    { ...native, sources: [{ ...source(41), attempt: 0 }] }, { ...native, supplement: undefined },
    { ...native, supplement: { state: "none", sources: [source(55)] } },
    { ...superseded, replacement: undefined }, { ...superseded, replacement: { ...source(42), sha: request.sha } },
    { ...superseded, supplement: { state: "success", sources: [] } },
    { ...superseded, supplement: supplement("failure") }, { ...superseded, supplement: supplement("unknown") },
    { ...native, state: "failure" }, { ...native, state: "unknown", reason: "no_native_run" },
    ...["cancellation_unattributed", "api_error", "insufficient_evidence", "conflict"].map((reason) => ({ ...absent, reason })),
  ]) assert.equal((await decide([invalid], true)).action, "stop", JSON.stringify(invalid));
  assert.equal((await decide([superseded, absent], true)).action, "stop");
  assert.equal((await decideAndroid(request, () => { throw new Error("unavailable"); })).action, "stop");
});

test("preserve the reason when the supplement lookup could not identify a source", async () => {
  const unknown = { ...absent, reason: "insufficient_evidence", supplement: { state: "unknown", sources: [] } };
  assert.deepEqual(await decide([unknown], true), {
    ...request, query: "android", action: "stop", state: "unknown", reason: "supplement_unknown", evidence: unknown,
  });
  const incomplete = { ...native, supplement: unknown.supplement };
  assert.deepEqual(await decide([incomplete]), {
    ...request, query: "android", action: "stop", state: "unknown", reason: "supplement_unknown", evidence: incomplete,
  });
});

test("a run disappearing while we wait is not evidence of absence", async () => {
  const active = { ...superseded, supplement: supplement("in_progress") };
  assert.equal((await decide([active, superseded])).action, "stop");
  assert.equal((await decide([running, absent], true)).action, "stop");
});

test("a different run or attempt cannot replace an active supplement", async () => {
  const active = { ...superseded, supplement: supplement("in_progress") };
  for (const sources of [[source(56)], [source(55, 2)], [source(55), source(56)]]) {
    const changed = { ...superseded, supplement: { state: "success", sources } };
    assert.equal((await decide([active, changed])).action, "stop");
  }
});

test("a late successful native push takes precedence when both sources pass", async () => {
  const both = { ...native, supplement: supplement("success") };
  const result = await decide([both]);
  assert.equal(result.action, "use");
  assert.equal(result.source, "push");
  assert.deepEqual(result.workflows["android-flow.yml"].sources, [source(41, 2)]);
});

test("the CLI pins every query to the same S, main and checklist; only reconciliation may fill a confirmed gap", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "verified-android-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const dir = join(cwd, ".github/workflows");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "verified-commit.sh"), `set -eu
test "$#" = 1 && test "$1" = android || exit 1
cat >> requests
echo "$ANSWER"
exit "$EXIT"
`);
  const cli = (args: string[], answer = JSON.stringify(absent), exit = "0") => {
    const script = new URL("../../.github/workflows/verified-android.ts", import.meta.url);
    const r = spawnSync(process.execPath, ["--experimental-strip-types", decodeURIComponent(script.pathname), request.sha, request.main, String(request.version), ...args],
      { cwd, encoding: "utf8", env: { PATH: process.env.PATH, ANSWER: answer, EXIT: exit } });
    assert.ok(r.stdout, r.stderr);
    return [r.status, JSON.parse(r.stdout).action];
  };
  assert.deepEqual(cli([]), [1, "stop"]);
  assert.deepEqual(cli(["--reconcile"]), [0, "supplement"]);
  assert.deepEqual(cli([], JSON.stringify(native)), [0, "use"]);
  assert.deepEqual(readFileSync(join(cwd, "requests"), "utf8").trim().split("\n").map((s) => JSON.parse(s)), Array(4).fill(request));
  assert.deepEqual(cli([], "incomplete"), [1, "stop"]);
  assert.deepEqual(cli([], JSON.stringify(native), "1"), [1, "stop"]);
});
