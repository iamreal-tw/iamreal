// A contract for a full main round (#1597). No Actions queries or release decisions.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { WEB_GROUPS, expectedScreens } from "../../web/test/screen-list.ts";
import { jobsIn, REQUIRED_CHECKS } from "./workflows.ts";
import checklist from "./verified-checklist.json" with { type: "json" };

const isComment = (file: string, name: string) =>
  (file === "checks-browser.yml" && name === "comment-web") || (file === "checks-ios.yml" && name === "comment-ios");
const jobsOf = (file: string) => jobsIn(readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), "utf8"));

test("the checklist names every full job, expanding the matrices and leaving out PR comments", () => {
  assert.deepEqual(Object.keys(checklist.workflows).sort(), [
    "android-flow.yml", "checks-browser.yml", "checks-circuits.yml", "checks-ios.yml", "checks.yml",
  ]);
  for (const [file, required] of Object.entries(checklist.workflows)) {
    const names = Object.entries(jobsOf(file)).flatMap(([id, job]) => {
      if (isComment(file, id)) return [];
      if (!job.strategy) return [id];
      const { matrix } = job.strategy as { matrix: { include: { shard: string; checks: string }[]; part: string[]; tests: string[] } };
      if (id === "typescript-parts") {
        return matrix.include.map(({ shard, checks }) => `${id} (${shard}, ${checks})`);
      }
      return matrix[id === "part" ? "part" : "tests"]!.map((value) => `${id} (${value})`);
    });
    assert.deepEqual(Object.keys(required).sort(), names.sort(), file);
  }
  for (const check of REQUIRED_CHECKS) assert.ok(Object.hasOwn(checklist.workflows["checks.yml"], check));
});

test("every listed step still exists once in its job, including the three iOS negative checks", () => {
  for (const [file, required] of Object.entries(checklist.workflows)) {
    if (file === "checks-browser.yml") continue;
    const jobs = jobsOf(file);
    for (const [name, steps] of Object.entries(required)) {
      const actual = jobs[name.split(" (")[0]!]!.steps as { name?: string }[];
      for (const step of steps) assert.equal(actual.filter((s) => s.name === step).length, 1, `${file} / ${name} / ${step}`);
    }
  }
});

test("regrouping can move browser scenarios but cannot lose or duplicate one", () => {
  const parts = [["ui-2", "admin"], ["ui-1", "release-wasm", "e2e", "studio"], ["card-proof", "visitor", "proof-log"]];
  checkBrowserParts(parts);
  assert.throws(() => checkBrowserParts([parts[0]!, parts[1]!, ["card-proof", "admin", "proof-log"]]), /visitor/);
});

function checkBrowserParts(parts: string[][]): void {
  assert.deepEqual(parts.flat().sort(), [
    "admin", "card-proof", "e2e", "proof-log", "release-wasm", "studio", "ui-1", "ui-2", "visitor",
  ]);
}

test("the browser matrix runs the reviewed entry points and collects all website screens", () => {
  const jobs = jobsOf("checks-browser.yml");
  const parts = jobs["browser-tests"]!;
  const { tests } = (parts.strategy as { matrix: { tests: string[] } }).matrix;
  const steps = parts.steps as { name: string; if?: string; run: string }[];
  const wasm = steps.filter((s) => s.run?.includes("check-release-entries.mjs --wasm web/spartan/browser_proof.wasm"));
  assert.equal(wasm.length, 1);
  const scripts: Record<string, string> = JSON.parse(readFileSync(new URL("../../web/package.json", import.meta.url), "utf8")).scripts;
  const scenarios: Record<string, string[]> = {
    "test/e2e/ui.ts 1": ["ui-1"],
    "test/e2e/ui.ts 2": ["ui-2"],
    "test/e2e/run.ts": ["e2e"],
    "test/worker-card-proof.ts": ["card-proof", "visitor"],
    "test/worker-admin.ts": ["admin"],
    "test/worker-studio.ts": ["studio"],
    "test/worker-proof-log.ts": ["proof-log"],
  };
  const required: Record<string, string[]> = checklist.workflows["checks-browser.yml"];
  checkBrowserParts(tests.map((part) => {
    const actual = part.split(" ").flatMap((script) => scripts[script]!.split(" && ")).flatMap((command) => {
      const entry = command.match(/^node --experimental-strip-types (.+)$/)?.[1];
      assert.ok(entry && scenarios[entry], command);
      return scenarios[entry];
    });
    if (wasm[0]!.if === `matrix.tests == '${part}'`) actual.push("release-wasm");
    assert.deepEqual(actual.toSorted(), required[`browser-tests (${part})`]!.toSorted());
    return actual;
  }));
  const aggregate = jobs.browser!.steps as { name: string; run?: string }[];
  assert.equal(aggregate.filter((s) => s.name === "Every part passed").length, 1);
  assert.equal(aggregate.filter((s) => s.run?.startsWith("pnpm screens web --last-run ")).length, 1);
  assert.deepEqual(required.browser, ["Every part passed", ...WEB_GROUPS.map((g) => `screens:${g}`)]);
});

// Test fixtures only. A snapshot belongs to S, including its screenshot inventory.
// The circuit decision is an input from the V..S comparison (#1598).
type Snapshot = {
  version: number;
  workflows: Record<string, Record<string, string[]>>;
  screens: Record<string, string[]>;
};
type Candidate = {
  sha: string;
  round: number;
  snapshot: Snapshot;
  circuits: "first" | "circuit-input" | "tool-or-policy" | "unclassified" | "unrelated";
};
const candidate: Candidate = {
  sha: "a".repeat(40), round: 7, circuits: "first",
  snapshot: { ...checklist, screens: Object.fromEntries(WEB_GROUPS.map((group) => [`screens:${group}`, expectedScreens(group)])) },
};

function expectedJobs({ snapshot, circuits }: Candidate) {
  return Object.entries(snapshot.workflows).flatMap(([file, jobs]) => {
    if (file === "checks-circuits.yml" && circuits === "unrelated") return [];
    return Object.entries(jobs).map(([name, items]) => ({
      file, name, items: items.flatMap((item) => snapshot.screens[item] ?? [item]),
    }));
  });
}

function passingRound(plan: Candidate) {
  return {
    mode: "main-full", version: plan.snapshot.version, circuits: plan.circuits,
    jobs: expectedJobs(plan).map((job) => ({ ...job, branch: "main", event: "push", sha: plan.sha, round: plan.round, conclusion: "success" })),
  };
}

function checkRound(plan: Candidate, evidence: ReturnType<typeof passingRound>): void {
  assert.equal(evidence.mode, "main-full");
  assert.equal(evidence.version, plan.snapshot.version);
  assert.equal(evidence.circuits, plan.circuits);
  assert.match(plan.sha, /^[0-9a-f]{40}$/);
  const expected = expectedJobs(plan);
  const relevant = evidence.jobs.filter(({ file, name }) => Object.hasOwn(plan.snapshot.workflows, file) && !isComment(file, name));
  assert.equal(relevant.length, expected.length);
  for (const { file, name, items } of expected) {
    const matches = relevant.filter((job) => job.file === file && job.name === name);
    const label = `${file} / ${name}`;
    assert.equal(matches.length, 1, label);
    const job = matches[0]!;
    assert.equal(job.branch, "main", label);
    assert.equal(job.event, "push", label);
    assert.equal(job.sha, plan.sha, label);
    assert.equal(job.round, plan.round, label);
    assert.equal(job.conclusion, "success", label);
    assert.deepEqual(job.items.toSorted(), items.toSorted(), label);
  }
}

test("only a full main round on S counts, even with green aggregates", () => {
  const round = passingRound(candidate);
  checkRound(candidate, round);
  assert.throws(() => checkRound(candidate, { ...round, jobs: round.jobs.filter((j) => REQUIRED_CHECKS.includes(j.name)) }));
  for (const mode of ["pull_request", "merge_group", "legacy", "diagnostic"]) {
    assert.throws(() => checkRound(candidate, { ...round, mode }));
  }
  for (const change of [{ branch: "other" }, { event: "pull_request" }, { sha: "b".repeat(40) }, { round: 6 }, { conclusion: "skipped" }, { conclusion: "cancelled" }, { conclusion: "failure" }]) {
    const mixed = structuredClone(round);
    Object.assign(mixed.jobs[0]!, change);
    assert.throws(() => checkRound(candidate, mixed));
  }
});

test("a missing shard, duplicate name or omitted scenario cannot hide behind a successful summary", () => {
  const round = passingRound(candidate);
  for (const job of round.jobs) {
    const rest = round.jobs.filter((other) => other !== job);
    assert.throws(() => checkRound(candidate, { ...round, jobs: rest }));
    assert.throws(() => checkRound(candidate, { ...round, jobs: [...rest, rest[0]!] }));
    if (job.items.length === 0) continue;
    const incomplete = { ...job, items: job.items.slice(1) };
    assert.throws(() => checkRound(candidate, { ...round, jobs: [...rest, incomplete] }));
  }
  const browser = round.jobs.find((job) => job.name === "browser")!;
  assert.ok(browser.items.includes("maintainer-page-desktop.png"));
  browser.items[browser.items.indexOf("maintainer-page-desktop.png")] = "card-proof-web-1-before-desktop.png";
  assert.throws(() => checkRound(candidate, round), /browser/);
});

test("only an explicitly unrelated range makes the cold rebuild inapplicable", () => {
  const unrelated = { ...candidate, circuits: "unrelated" } as const;
  const without = passingRound(unrelated);
  assert.ok(!without.jobs.some((j) => j.name === "circuits"));
  checkRound(unrelated, without);
  for (const circuits of ["first", "circuit-input", "tool-or-policy", "unclassified"] as const) {
    const plan = { ...candidate, circuits };
    const required = passingRound(plan);
    checkRound(plan, required);
    assert.throws(() => checkRound(plan, { ...without, circuits }));
    required.jobs.find((j) => j.name === "circuits")!.conclusion = "skipped";
    assert.throws(() => checkRound(plan, required), /circuits/);
  }
});

test("historical evidence uses S's version, jobs and screens after a checklist revision", () => {
  const old = passingRound(candidate);
  const next = structuredClone(candidate);
  next.snapshot.version++;
  next.snapshot.workflows["checks.yml"]!["new-check"] = [];
  next.snapshot.screens["screens:pages"]!.push("new-page.png");
  assert.throws(() => checkRound(next, old));
  assert.throws(() => checkRound(next, { ...old, version: next.snapshot.version }));
  checkRound(next, passingRound(next));
  checkRound(candidate, old);
});

test("unrelated results neither block a full round nor stand in for it", () => {
  const round = passingRound(candidate);
  const unrelated = [
    ["checks-ios.yml", "comment-ios"], ["checks-browser.yml", "comment-web"],
    ["ios-card-proof-nightly.yml", "ios-card-proof"], ["commit-status", "full-flow"],
    ["deploy-test.yml", "deploy"], ["deploy-studio-test.yml", "deploy"], ["pr-description.yml", "ticket"],
    ["cache.yml", "cache-android"], ["watch-test.yml", "test"],
  ] as const;
  const others = unrelated.map(([file, name]) => ({ ...round.jobs[0]!, file, name, conclusion: "failure" }));
  checkRound(candidate, { ...round, jobs: [...round.jobs, ...others] });
  assert.throws(() => checkRound(candidate, { ...round, jobs: others.map((job) => ({ ...job, conclusion: "success" })) }));
});
