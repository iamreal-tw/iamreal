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
      if (name === "part (1)") assert.ok(items.includes("Verify both generations of proofs from the fake app"));
      // Also check in the other direction. A green job can hide skipped steps.
      for (const command of requiredCommands[id] ?? []) {
        if (name.startsWith("typescript-parts (studio,") && command === "--test-shard=") {
          assert.ok(!items.includes("worker/ test, this part's share of the test files"));
          continue;
        }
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
  "build-app": [":app:assembleFake", "stage-app"],
  "build-tools": ["verifier/spartan-verify", "iamreal-crl-root", "go build", "stage-tools"],
  part: ["android-flow.inputs.sh verify", "android-emulator.sh", "android-flow.sh"],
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

test("removing a required step from the checklist itself breaks the workflow contract", () => {
  for (const [file, name, step] of [
    ["checks.yml", "typescript", "Require all four candidate parts"],
    ["checks.yml", "typescript-parts (studio, studio:typecheck studio:test)", "The other checks of this part, one after the other"],
    ["checks.yml", "typescript-parts (1/3, worker:typecheck)", "worker/ test, this part's share of the test files"],
    ["checks-ios.yml", "ios-circuits", "Stage only the verified proving keys and witness files"],
    ["checks-ios.yml", "ios-tests", "Verify and install the circuit inputs for build-core.sh"],
    ["checks-ios.yml", "ios-tests", "check-app.sh turns away what it should"],
    ["checks-ios.yml", "ios-builds", "check-archive.sh turns away what it should, on the production app's archive"],
    ["checks-ios.yml", "ios-builds", "check-archive.sh turns away what it should, on the test app's archive"],
    ["android-flow.yml", "build-app", "Stage and hash the fake APK and verification keys"],
    ["android-flow.yml", "part (8)", "This part of the card proof flow"],
    ["android-flow.yml", "android-flow", "The parts are the whole flow"],
  ] as const) {
    const edited: Record<string, Record<string, string[]>> = structuredClone(checklist.workflows);
    edited[file]![name] = edited[file]![name]!.filter((item) => item !== step);
    assert.throws(() => checkWorkflow(file, edited[file]!), { message: `${name} / ${step}` });
  }
});
