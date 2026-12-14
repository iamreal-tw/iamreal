// A contract for a full main round (#1597). No Actions queries or release decisions.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BROWSER_SELECTOR, browserSelection, jobsIn, REQUIRED_CHECKS } from "./workflows.ts";
import checklist from "./verified-checklist.json" with { type: "json" };

const fullBrowser = browserSelection();
const jobsOf = (file: string) => jobsIn(readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), "utf8"));

test("the checklist names every full job, expanding the matrices", () => {
  assert.deepEqual(Object.keys(checklist.workflows).sort(), [
    "android-flow.yml", "checks-browser.yml", "checks-circuits.yml", "checks-ios.yml", "checks.yml",
  ]);
  for (const [file, required] of Object.entries(checklist.workflows)) checkWorkflow(file, required);
  for (const check of REQUIRED_CHECKS) assert.ok(Object.hasOwn(checklist.workflows["checks.yml"], check));
});

type Matrix = {
  include: { shard: string; checks: string }[];
  part: string[];
  tests: string;
};

function variantsOf(id: string, matrix: Matrix): string[] {
  if (id === "typescript-parts") return matrix.include.map(({ shard, checks }) => `${shard}, ${checks}`);
  if (id === "part") return matrix.part;
  assert.equal(id, "browser-tests");
  assert.equal(matrix.tests, "${{ fromJSON(needs.changes.outputs.tests) }}");
  return fullBrowser.parts;
}

function checkWorkflow(file: string, required: Record<string, string[]>): void {
  const names: string[] = [];
  for (const [id, job] of Object.entries(jobsOf(file))) {
    const matrix = (job.strategy as { matrix: Matrix } | undefined)?.matrix;
    const expanded = matrix ? variantsOf(id, matrix).map((value) => `${id} (${value})`) : [id];
    names.push(...expanded);
    if (file === "checks-browser.yml") continue; // Checked by scenario below.
    // main always runs the full shards. The narrower PR and queue steps
    // cannot satisfy an item on the checklist (#1611, workflows.test.ts).
    const steps = (job.steps as { name: string; run?: string; if?: string }[]).filter(
      (step) => id !== "typescript-parts" || !step.if?.startsWith("env.BACKOFFICE != ''"),
    );
    for (const name of expanded) {
      const items = required[name]!;
      assert.ok(items, name);
      for (const item of items) assert.equal(steps.filter((step) => step.name === item).length, 1, `${name} / ${item}`);
      // Also check in the other direction. A green job can hide skipped steps.
      for (const command of requiredCommands[id] ?? []) {
        const matches = steps.filter((step) => step.run?.includes(command));
        assert.ok(matches.length > 0, `${name} / ${command}`);
        for (const step of matches) assert.ok(items.includes(step.name), `${name} / ${step.name}`);
      }
    }
  }
  assert.deepEqual(Object.keys(required).sort(), names.sort(), file);
}

const requiredCommands: Record<string, string[]> = {
  changes: ["changed-paths.sh"],
  "go-tests": ["go test -count=1"],
  "go-container": ["worker/test/check-container.sh", "worker/test/container-capacity-fixture.ts"],
  typescript: ['test "$PART0"'],
  "typescript-parts": ["for check in $CHECKS", "--test-shard="],
  "device-core": ["cargo test --locked"],
  "android-apk": ["./gradlew --no-daemon build"],
  "android-jvm": ["./gradlew --no-daemon :app:test"],
  "ios-circuits": ["artifact-cache.py stage"],
  "ios-tests": ["artifact-cache.py install", "xcodebuild -project", "./check-app-test.sh"],
  "ios-builds": ["artifact-cache.py install", "xcodebuild -project", "./archive.sh", "./check-archive-test.sh"],
  "ios-card-proof-build": ["artifact-cache.py install", "xcodebuild -project"],
  "ios-card-proof": ["test-proof-randomness.mjs", "test/app-backend.ts first"],
  "ios-card-proof-verify": ["verify-ios-proofs.ts"],
  ios: ["ios-tests ended with"],
  "android-flow": ["the parts together ended", "android/test/flow.ts --all-of"],
  circuits: ["circuits/card-proof/rebuild.sh", "witness-cpp.sha256", "pnpm test"],
};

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
  const selection = jobs.changes!.steps as { name: string; run?: string }[];
  const selectors = selection.filter((s) => s.run?.includes(BROWSER_SELECTOR));
  assert.equal(selectors.length, 1);
  assert.deepEqual(checklist.workflows["checks-browser.yml"].changes, selectors.map((s) => s.name));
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
  checkBrowserParts(fullBrowser.parts.map((part) => {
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
  assert.equal(fullBrowser.screens, "pages card-proof studio maintainer");
  assert.equal(aggregate.filter((s) => s.run?.startsWith("pnpm screens $SCREENS --last-run ")).length, 1);
  assert.equal(aggregate.filter((s) => s.name === "Require all three candidate parts").length, 1);
  assert.deepEqual(required.browser, ["Every part passed", "Require all three candidate parts", "screens:web"]);
});

// Test fixtures only. A snapshot belongs to S, including its screenshot inventory.
// The circuit decision is an input from the V..S comparison (#1598).
type Snapshot = {
  version: number;
  workflows: Record<string, Record<string, string[]>>;
  screens: string[];
};
type Candidate = {
  sha: string;
  round: number;
  snapshot: Snapshot;
  circuits: "first" | "circuit-input" | "tool-or-policy" | "unclassified" | "unrelated";
};
// The version column distinguishes website screenshots from native apps and illustrations.
const websiteScreens = ["README.md", "studio.md"]
  .flatMap(file => readFileSync(new URL(`../../design/screens/${file}`, import.meta.url), "utf8").split("\n"))
  .filter((row) => row.split("|").at(-2)?.trim() === "實作版")
  .flatMap((row) => [...row.split("|")[1]!.matchAll(/`([a-z0-9-]+\.png)`/g)].map((match) => match[1]!));

const candidate: Candidate = {
  sha: "a".repeat(40), round: 7, circuits: "first",
  snapshot: { ...checklist, screens: websiteScreens },
};

function expectedJobs({ snapshot, circuits }: Candidate) {
  return Object.entries(snapshot.workflows).flatMap(([file, jobs]) => {
    if (file === "checks-circuits.yml" && circuits === "unrelated") return [];
    return Object.entries(jobs).map(([name, items]) => ({
      file, name, items: items.flatMap((item) => item === "screens:web" ? snapshot.screens.map(screen => `screen:${screen}`) : [item]),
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
  const relevant = evidence.jobs.filter(({ file }) => Object.hasOwn(plan.snapshot.workflows, file));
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
  assert.equal(new Set(browser.items).size, browser.items.length);
  assert.ok(browser.items.includes("screen:studio-login-phone.png"));
  assert.ok(browser.items.includes("screen:maintainer-page-desktop.png"));
  browser.items[browser.items.indexOf("screen:maintainer-page-desktop.png")] = "screen:card-proof-web-1-before-desktop.png";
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
  next.snapshot.screens.push("new-page.png");
  assert.throws(() => checkRound(next, old));
  assert.throws(() => checkRound(next, { ...old, version: next.snapshot.version }));
  const missingScreen = passingRound(next);
  missingScreen.jobs.find((job) => job.name === "browser")!.items.pop();
  assert.throws(() => checkRound(next, missingScreen), /browser/);
  checkRound(next, passingRound(next));
  checkRound(candidate, old);
});

test("unrelated results neither block a full round nor stand in for it", () => {
  const round = passingRound(candidate);
  for (const [file, name] of [["checks-ios.yml", "comment-ios"], ["checks-browser.yml", "comment-web"]] as const) {
    assert.throws(() => checkRound(candidate, { ...round, jobs: [...round.jobs, { ...round.jobs[0]!, file, name }] }));
  }
  const unrelated = [
    ["ios-card-proof-nightly.yml", "ios-card-proof"], ["commit-status", "full-flow"],
    ["deploy-test.yml", "deploy"], ["deploy-studio-test.yml", "deploy"], ["pr-description.yml", "ticket"],
    ["cache.yml", "cache-android"], ["watch-test.yml", "test"],
  ] as const;
  const others = unrelated.map(([file, name]) => ({ ...round.jobs[0]!, file, name, conclusion: "failure" }));
  checkRound(candidate, { ...round, jobs: [...round.jobs, ...others] });
  assert.throws(() => checkRound(candidate, { ...round, jobs: others.map((job) => ({ ...job, conclusion: "success" })) }));
});

test("removing a required step from the checklist itself breaks the workflow contract", () => {
  for (const [file, name, step] of [
    ["checks.yml", "typescript", "Require all three candidate parts"],
    ["checks-ios.yml", "ios-circuits", "Stage only the verified proving keys and witness files"],
    ["checks-ios.yml", "ios-tests", "Verify and install the circuit inputs for build-core.sh"],
    ["checks-ios.yml", "ios-tests", "check-app.sh turns away what it should"],
    ["checks-ios.yml", "ios-builds", "check-archive.sh turns away what it should, on the production app's archive"],
    ["checks-ios.yml", "ios-builds", "check-archive.sh turns away what it should, on the test app's archive"],
    ["android-flow.yml", "android-flow", "The parts are the whole flow"],
  ] as const) {
    const edited: Snapshot["workflows"] = structuredClone(checklist.workflows);
    edited[file]![name] = edited[file]![name]!.filter((item) => item !== step);
    assert.throws(() => checkWorkflow(file, edited[file]!), { message: `${name} / ${step}` });
  }
});
