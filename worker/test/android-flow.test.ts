// android-flow.yml (#911): that what the maintainer's computer asks GitHub
// for (.github/full-flow/full-flow.ts) is this workflow, that the parts it
// runs at the same time are the whole flow (android/test/parts.ts, #1034) and
// one that is missing fails it, that a pull request
// that changes what starts the flow, or the copy the app carries, runs it, and android-flow.sh, run as the
// workflow runs it with the flow replaced by a stand-in. The emulator
// (android-emulator.sh) starts only on GitHub's Linux runner; here its
// downloads are checked and its ADB startup is driven with stand-ins.
// The workflow's jobs are checked by test/workflows.test.ts.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { ANDROID_WORKFLOW, steps } from "../../.github/full-flow/full-flow.ts";
import { Emulator } from "../../android/test/emulator.ts";
import { type Done, NO_RECORD_PARTS, OWN, PARTS, SECTIONS, type Section, type SectionName, plan, wrongWithAll } from "../../android/test/parts.ts";
import { WORKER_DIR } from "./build.ts";
import checklist from "./verified-checklist.json" with { type: "json" };
import { ANDROID_FLOW_COPY, ANDROID_FLOW_PATHS, ANDROID_FLOW_WORKFLOW, jobsIn, matchesPaths, readYaml, type Yaml } from "./workflows.ts";

const REPO = join(WORKER_DIR, "..");
const WORKFLOWS_DIR = join(REPO, ".github", "workflows");

test("the test can handle other work while adb waits for the emulator", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-adb-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const adb = join(dir, "adb");
  const ready = join(dir, "ready");
  writeFileSync(adb, `#!/bin/sh
i=0
while [ "$i" -lt 100 ]; do
  if [ -f "$(dirname "$0")/ready" ]; then
    echo ready
    exit 0
  fi
  sleep 0.02
  i=$((i + 1))
done
exit 1
`, { mode: 0o755 });

  const emulator = new Emulator(adb, "emulator-5554");
  const responding = new Promise<void>((resolve, reject) => setImmediate(() => {
    try {
      writeFileSync(ready, "");
      resolve();
    } catch (error) {
      reject(error);
    }
  }));
  const [reply, response] = await Promise.allSettled([emulator.shell("slow command"), responding]);
  if (response.status === "rejected") throw response.reason;
  if (reply.status === "rejected") throw reply.reason;
  assert.equal(reply.value, "ready\n");
});

test("the workflow whose runs full-flow.ts asks for is android-flow.yml, and it is there", () => {
  assert.equal(ANDROID_WORKFLOW, `.github/workflows/${ANDROID_FLOW_WORKFLOW}`);
  assert.ok(existsSync(join(REPO, ANDROID_WORKFLOW)));
});

test("candidate Android runs have their own group and verify S in every checkout", () => {
  const doc = readYaml(readFileSync(join(WORKFLOWS_DIR, ANDROID_FLOW_WORKFLOW), "utf8"), false) as Record<string, Yaml>;
  const on = doc.on as Record<string, Yaml>;
  assert.deepEqual(Object.keys(on).sort(), ["pull_request", "push", "workflow_call"]);
  assert.deepEqual(on.workflow_call, {
    inputs: { candidate: { required: "true", type: "string" } },
    outputs: { passed: { description: "All required jobs completed successfully",
      value: "${{ jobs.build-app.result == 'success' && jobs.build-tools.result == 'success' && jobs.part.result == 'success' && jobs.android-flow.result == 'success' }}" } },
  });
  assert.deepEqual(doc.concurrency, {
    group: "android-flow-${{ inputs.candidate && format('candidate-{0}', github.run_id) || github.event.pull_request.number || github.ref }}",
    "cancel-in-progress": "${{ github.event_name == 'pull_request' }}",
  });
  assert.equal((doc.env as Record<string, Yaml>).FLOW_SHA, "${{ inputs.candidate || github.sha }}");
  assert.equal((doc.env as Record<string, Yaml>).PART_PREFIX,
    "${{ inputs.candidate && format('android-candidate-{0}-{1}', inputs.candidate, github.run_attempt) || 'android-flow' }}");
  type Step = { name?: string; uses?: string; run?: string; if?: string; "continue-on-error"?: string; with?: Record<string, string> };
  const jobs = doc.jobs as Record<string, { steps: Step[] }>;
  const required = checklist.workflows[ANDROID_FLOW_WORKFLOW];
  assert.deepEqual(Object.keys(required).sort(), [
    "android-flow", "build-app", "build-tools", ...PARTS.map((_, i) => `part (${i + 1})`),
  ].sort());
  for (const name of required["android-flow"]) {
    const step = jobs["android-flow"]!.steps.find((s) => s.name === name);
    assert.ok(step, name);
    assert.equal(step.if, undefined);
    assert.equal(step["continue-on-error"], undefined);
  }
  assert.ok(jobs.part!.steps.some((s) => s.with?.name === "${{ env.PART_PREFIX }}-${{ matrix.part }}"));
  assert.ok(jobs["android-flow"]!.steps.some((s) => s.with?.pattern === "${{ env.PART_PREFIX }}-*"));
  const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  for (const { steps } of Object.values(jobs)) {
    const checkout = steps.findIndex((s) => s.uses?.startsWith("actions/checkout@"));
    assert.deepEqual(steps[checkout]?.with, { "persist-credentials": "false", ref: "${{ env.FLOW_SHA }}" });
    const guard = steps[checkout + 1]!;
    assert.equal(guard.name, "Verify Android checkout ${{ env.FLOW_SHA }}");
    assert.equal(guard.if, undefined);
    assert.equal(guard["continue-on-error"], undefined);
    const check = (sha: string) => spawnSync("bash", ["-e", "-c", guard.run!], { env: { PATH: process.env.PATH, FLOW_SHA: sha } }).status;
    const candidate = (caller: string, sha = head) => spawnSync("bash", ["-e", "-c", guard.run!], {
      env: { PATH: process.env.PATH, FLOW_SHA: head, CANDIDATE: head, GITHUB_SHA: sha, GITHUB_WORKFLOW_REF: caller },
    }).status;
    const caller = "iamreal-tw/iamreal/.github/workflows/checks-verified-main.yml@refs/heads/main";
    assert.equal(candidate(caller), 0);
    assert.notEqual(candidate(caller.replace("-main.yml", ".yml")), 0);
    assert.notEqual(candidate(caller, "0".repeat(40)), 0);
    assert.equal(check(head), 0);
    assert.equal(check("0".repeat(40)), 1);
  }
});

test("the flow android-flow.sh runs a part of is the one full-flow.ts runs whole with --local-android", () => {
  const script = readFileSync(join(WORKFLOWS_DIR, "android-flow.sh"), "utf8");
  const here = steps("", { withAndroid: true }).find((s) => s.name === "android")!;
  assert.equal(here.cwd, "web");
  assert.ok(script.includes(`\n${here.command.join(" ")} "$part" > "$log" 2>&1\n`), script);
});

test("the shared Android flow passes each part's planned record kinds to the proof log verifier", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-android-kinds-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const android = join(dir, "android", "test");
  const web = join(dir, "web");
  mkdirSync(android, { recursive: true });
  mkdirSync(join(web, "test"), { recursive: true });
  copyFileSync(join(REPO, "android", "test", "flow.ts"), join(android, "flow.ts"));
  // Stand-ins for the flow's plan and backend. The backend reports the arguments it would verify.
  writeFileSync(join(android, "parts.ts"), `
    export const PARTS = [["withoutProofs"], ["withProofs"]];
    export const NO_RECORD_PARTS = [["withoutProofs"], []];
    export const plan = ([section]) => ({
      proofs: (section === "withProofs" ? ["first", "refresh", "refresh", "withdraw"] : []).map((kind) => ({ kind })),
    });
    export const wrongWithAll = () => [];
  `);
  writeFileSync(join(web, "test", "app-backend.ts"), `
    console.log(JSON.stringify(process.argv.slice(2)));
    console.log("artifacts", process.env.IAMREAL_CARD_PROOF_BUILD);
    console.log("verifier", process.env.IAMREAL_SPARTAN_VERIFY);
  `);
  const start = steps("", { withAndroid: true }).find((s) => s.name === "android")!;
  const result = spawnSync(process.execPath, start.command.slice(1), {
    cwd: join(dir, start.cwd), encoding: "utf8",
    env: { ...process.env, IAMREAL_CARD_PROOF_BUILD: undefined, IAMREAL_SPARTAN_VERIFY: undefined, IAMREAL_ANDROID_NO_RECORDS: undefined },
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.ok(result.stdout.includes(`artifacts ${join(realpathSync(dir), "android/build/card-proof")}\n`), result.stdout);
  assert.ok(result.stdout.includes(`verifier ${join(realpathSync(dir), "verifier/spartan-verify/target/release/spartan-verify")}\n`), result.stdout);
  const calls = result.stdout.split("\n").filter((line) => line.startsWith("[")).map((line) => JSON.parse(line));
  assert.deepEqual(calls, [
    ["none", "--", "node", "--experimental-strip-types", "../android/test/card-proof.ts", "1"],
    ["first,refresh,refresh,withdraw", "--", "node", "--experimental-strip-types", "../android/test/card-proof.ts", "2"],
  ]);
  const independent = spawnSync(process.execPath, start.command.slice(1), {
    cwd: join(dir, start.cwd),
    encoding: "utf8",
    env: { ...process.env, IAMREAL_ANDROID_NO_RECORDS: "1", IAMREAL_CARD_PROOF_BUILD: "/keys", IAMREAL_SPARTAN_VERIFY: "/verifier" },
  });
  assert.equal(independent.status, 0, independent.stderr || independent.stdout);
  assert.ok(independent.stdout.includes("artifacts /keys\n"));
  assert.ok(independent.stdout.includes("verifier /verifier\n"));
  const independentCalls = independent.stdout.split("\n").filter((line) => line.startsWith("[")).map((line) => JSON.parse(line));
  assert.deepEqual(independentCalls, calls.slice(0, 1));
});

test("the optional no-records sections never require intake", () => {
  assert.deepEqual(NO_RECORD_PARTS.flat(), [
    "interruptions", "anotherCardThenCancel", "noSecureChannel", "noClockOfThePin", "leavingTheApp",
    "oldVersionAndNoNfc", "feedbackForms", "stoppedTakingCardProofs",
  ]);
  for (const sections of NO_RECORD_PARTS) assert.deepEqual(plan(sections).proofs, []);
});

test("every section runs once and the parts cover both paths from a visible receipt", () => {
  assert.deepEqual(PARTS.flat().sort(), Object.keys(SECTIONS).sort());
  for (const p of PARTS) assert.ok(p.length > 0 && plan(p).steps.length >= p.length);
  // From the visible receipt, the phone either continues to update it or recovers and withdraws.
  const usual = (Object.keys(SECTIONS) as SectionName[]).filter(name => name !== "recoverRedacted");
  const whole = plan(usual);
  const visible = usual.slice(0, usual.indexOf("homeWithProof") + 1);
  assert.equal(plan(visible).ends, "@alice");
  assert.equal(plan([...visible, "recoverRedacted"]).ends, "withdrawn");
  const inParts = PARTS.flatMap((p) => plan(p).proofs).filter((p) => p !== OWN);
  assert.deepEqual(inParts.map((p) => p.name).sort(), [...whole.proofs, ...SECTIONS.recoverRedacted.leaves].map((p) => p.name).sort());
  // The reasons the counts are to say, as the flow of one phone had them.
  assert.deepEqual([...new Set(Object.values<Section>(SECTIONS).flatMap((s) => s.counts ?? []))].sort(), [
    "action:tap_dropped:1", "action:tap_dropped:3", "retry:other_card", "retry:pin_maybe_received", "stop:app_too_old", "stop:card_locked", "stop:channel", "stop:idle", "stop:no_nfc", "stop:pin_incorrect", "stop:server_paused",
  ]);
  assert.throws(() => plan(["withdrawal", "newCard"]), /newCard begins with "@bob"/);
  assert.throws(() => plan(["reminderComes"]), /reminderComes begins with "withdrawn"/);
});

/** What every part leaves when it passed, the app asking for the card `ms` after the submission's answer. */
const passed = (ms = 100): Done[] =>
  PARTS.map((sections, i) => ({ part: i + 1, sections: [...sections], asked: plan(sections).proofs.flatMap((p) => (p.asks === undefined ? [] : [{ proof: p.name, image: p.asks === "page and image", ms }])), lostWindows: 0 }));

test("the parts are the whole flow only when each left its sections, once, and the app's own time is as it was", () => {
  assert.deepEqual(wrongWithAll(passed()), []);
  // The shortest counts, as in the flow of one phone: one slow machine is no failure, an app that is slow each time is.
  assert.deepEqual(wrongWithAll(passed(700).map((d) => (d.part === 6 ? passed()[5]! : d))), []);
  assert.deepEqual(wrongWithAll(passed(700)).length, 1);
  // A part's own island proof is not one of them.
  const ownFast = passed(700).map((d) => ({ ...d, asked: d.asked.map((a) => (a.proof === OWN.name ? { ...a, ms: 1 } : a)) }));
  assert.match(wrongWithAll(ownFast).join(), /within 500 ms/);

  const wrong = (change: (done: Done[]) => Done[]): string => wrongWithAll(change(passed())).join("\n");
  assert.match(wrong(() => []), /part 1 left 0 results, not one\n/);
  for (const [i, sections] of PARTS.entries()) {
    const said = wrong((all) => all.filter((d) => d.part !== i + 1));
    assert.ok(said.includes(`part ${i + 1} left 0 results, not one`) && sections.every((s) => said.includes(`${s} was gone through 0 times, not once`)), said);
  }
  assert.match(wrong((all) => [...all, all[2]!]), /part 3 left 2 results, not one/);
  assert.match(wrong((all) => [...all, { part: 9, sections: [], asked: [], lostWindows: 0 }]), /a result of a part 9, which is none/);
  assert.match(wrong((all) => all.map((d) => (d.part === 5 ? { ...d, sections: d.sections.slice(0, -1) } : d))), /pullDown was gone through 0 times, not once/);
  assert.match(wrong((all) => all.map((d) => (d.part === 5 ? { ...d, asked: d.asked.slice(0, -1) } : d))), /the card proofs that ended with a card to show are/);
  // A section in no part any more, the table and the parts' results the same: the list of the sections is what they are compared with.
  const without = PARTS.map((p) => p.filter((s) => s !== "pullDown"));
  assert.deepEqual(wrongWithAll(passed().map((d, i) => ({ ...d, sections: [...without[i]!] })), without), ["pullDown was gone through 0 times, not once"]);
});

test("flow.ts --all-of: passes with a done.json of each part, as the artifacts are laid out, and fails without one of them", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-android-parts-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const all = (): number | null => spawnSync(process.execPath, ["--experimental-strip-types", join(REPO, "android", "test", "flow.ts"), "--all-of", dir], { encoding: "utf8" }).status;
  assert.equal(all(), 1);
  for (const d of passed()) {
    const of = join(dir, `android-flow-${d.part}`, "test-output", `part-${d.part}`);
    mkdirSync(of, { recursive: true });
    writeFileSync(join(of, "done.json"), JSON.stringify(d));
  }
  assert.equal(all(), 0);
  // The system gave up the app's window once in two parts: said, as a run of the whole flow would, and the flow has passed.
  for (const d of passed().slice(0, 2)) writeFileSync(join(dir, `android-flow-${d.part}`, "test-output", `part-${d.part}`, "done.json"), JSON.stringify({ ...d, lostWindows: 1 }));
  const warned = spawnSync(process.execPath, ["--experimental-strip-types", join(REPO, "android", "test", "flow.ts"), "--all-of", dir], { encoding: "utf8" });
  assert.equal(warned.status, 0);
  assert.match(warned.stdout, /^warning: the system gave up the app's window 2 times in all the parts/m);
  rmSync(join(dir, "android-flow-4"), { recursive: true });
  assert.equal(all(), 1);
});

/** app-backend.ts and the files of web/test/ it imports, from the repository's root. */
function backendFiles(): string[] {
  const seen = new Set<string>();
  const read = (file: string): void => {
    const path = relative(REPO, file);
    if (seen.has(path) || !path.startsWith("web/test/")) return;
    seen.add(path);
    for (const m of readFileSync(file, "utf8").matchAll(/\bfrom "(\.[^"]+)"/g)) read(join(dirname(file), m[1]!));
  };
  read(join(REPO, "web", "test", "app-backend.ts"));
  return [...seen];
}

test("a pull request that changes app-backend.ts, or a file of web/test/ it imports, runs the flow", () => {
  const seen = backendFiles();
  for (const p of ["web/test/fixtures/certs.ts", "web/test/e2e/worker-site.ts"]) assert.ok(seen.includes(p), `the check found ${p}`);
  assert.deepEqual(seen.filter((p) => !matchesPaths(ANDROID_FLOW_PATHS, p)), []);
});

/** What the code of `source` names of design/copy/, lines of comments left out, written as `"design", "copy", "x.json"` or as `design/copy/x.json`. */
function copyNamed(source: string): string[] {
  const code = source.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
  return [...code.replace(/"\s*,\s*"/g, "/").matchAll(/\bdesign\/copy\b([^"'`\s)]*)/g)].map((m) => `design/copy${m[1]!}`);
}

test("a pull request that changes a file of design/ the app carries, or the flow reads, runs the flow; one that changes only the website's copy does not", () => {
  // The app: what it carries of design/, and no other file of design/copy/ named in its build but for the unit tests', which this run does not start.
  const gradle = readFileSync(join(REPO, "android", "app", "build.gradle.kts"), "utf8");
  const resources = /^val designResources = mapOf\(\n([\s\S]*?)^\)/m.exec(gradle)![1]!;
  const carried = [...resources.matchAll(/rootProject\.file\("\.\.\/(design\/[^"]+)"\)/g)].map((m) => m[1]!);
  assert.equal(carried.length, resources.trim().split("\n").length, "every line of designResources was read");
  assert.deepEqual(carried.filter((p) => !matchesPaths(ANDROID_FLOW_PATHS, p)), []);
  const unitTests = /^tasks\.withType<Test>[\s\S]*?^\}/m.exec(gradle)![0];
  assert.deepEqual([...new Set(copyNamed(gradle.replace(unitTests, "")))].sort(), [...ANDROID_FLOW_COPY]);
  // The test and the back end.
  const android = readdirSync(join(REPO, "android", "test"), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts")).map((f) => `android/test/${f}`);
  const named = (files: string[]): string[] => [...new Set(files.flatMap((f) => copyNamed(readFileSync(join(REPO, f), "utf8"))))].sort();
  assert.deepEqual(named(android), [...ANDROID_FLOW_COPY]);
  assert.deepEqual(named(backendFiles()), []);
  // And of design/copy/, no more than these.
  for (const p of readdirSync(join(REPO, "design", "copy"), { recursive: true, encoding: "utf8" })) {
    const path = `design/copy/${p}`;
    assert.equal(matchesPaths(ANDROID_FLOW_PATHS, path), ANDROID_FLOW_COPY.includes(path), path);
  }
});

test("android-emulator.sh: everything it downloads has a SHA-256, and the port is the one the test is given", () => {
  const script = readFileSync(join(WORKFLOWS_DIR, "android-emulator.sh"), "utf8");
  const fetched = script.split("\n").filter((l) => /^ *fetch /.test(l));
  assert.equal(fetched.length, 3);
  for (const l of fetched) assert.match(l, /^fetch [0-9a-f]{64} \S+\.zip "\$sdk/);
  const download = 'sh "$here/../../circuits/download.sh" "$archive" "$from/$2"';
  assert.ok(script.includes(download));
  assert.ok(script.indexOf(download) < script.indexOf("sha256sum --check --strict") && script.indexOf("sha256sum --check --strict") < script.indexOf("unzip "));
  const port = /^port=(\d+)$/m.exec(script)![1]!;
  const part = jobsIn(readFileSync(join(WORKFLOWS_DIR, ANDROID_FLOW_WORKFLOW), "utf8")).part!;
  const env = part.env as Record<string, Yaml>;
  assert.equal(env.ANDROID_SERIAL, `emulator-${port}`);
  const steps = part.steps as { env?: Record<string, Yaml> }[];
  for (const step of steps) assert.equal(step.env?.ANDROID_SERIAL, undefined);
});

test("android-emulator.sh recovers when adbd loses the first root request", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-adbd-"));
  const sdk = join(dir, "sdk");
  const bin = join(dir, "bin");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const path of [bin, join(sdk, "emulator"), join(sdk, "platform-tools")]) mkdirSync(path, { recursive: true });
  const executable = (path: string, source: string) => writeFileSync(path, `#!/bin/bash\n${source}\n`, { mode: 0o755 });
  for (const command of ["sudo", "unzip", "sleep"]) executable(join(bin, command), "exit 0");
  // Like sha256sum --check, read stdin through EOF so fetch's checksum writer can finish.
  executable(join(bin, "sha256sum"), "cat > /dev/null");
  executable(join(bin, "curl"), 'while [ "$1" != --output ]; do shift; done; touch "$2"');
  executable(join(bin, "timeout"), `
    case "$1 $2" in
      "--kill-after=2 5") shift 2 ;;
      "10 "*) shift ;;
      *) exit 2 ;;
    esac
    exec "$@"
  `);
  executable(join(sdk, "emulator", "emulator"), `
    if [ "$1" = -accel-check ]; then exit 0; fi
    while [ -d "$STATE" ]; do /bin/sleep 1; done
  `);
  executable(join(sdk, "platform-tools", "adb"), `
    [ "$1 $2" = "-s emulator-5554" ] || exit 2
    shift 2
    case "$*" in
      "shell getprop sys.boot_completed") echo 1 ;;
      "shell id -u")
        if [ -f "$STATE/rooted" ]; then echo 0
        elif [ -f "$STATE/root-attempted" ] && [ ! -f "$STATE/reconnected" ]; then
          echo 'adb: device offline' >&2
          exit 1
        else echo 2000; fi ;;
      root)
        echo root >> "$STATE/calls"
        if [ -f "$STATE/root-attempted" ]; then touch "$STATE/rooted"
        else
          touch "$STATE/root-attempted"
          echo 'unable to connect for root: closed' >&2
          exit 1
        fi ;;
      reconnect)
        echo reconnect >> "$STATE/calls"
        if [ -f "$STATE/reconnect-attempted" ]; then
          touch "$STATE/reconnected"
          echo 'reconnecting emulator-5554 [offline]'
        else
          touch "$STATE/reconnect-attempted"
          echo "device 'emulator-5554' not found"
        fi ;;
      "logcat -d -s zygote64:I") echo '-Xmx512m' ;;
      "logcat -c") ;;
      "shell stop; setprop sys.boot_completed 0; start") test -f "$STATE/rooted" ;;
      "shell getprop dalvik.vm.heapsize") echo 512m ;;
      "shell getprop ro.build.fingerprint") echo fake-fingerprint ;;
      *) exit 2 ;;
    esac
  `);
  const result = spawnSync("bash", [join(WORKFLOWS_DIR, "android-emulator.sh"), dir, join(dir, "emulator.log")], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ""}`, STATE: dir },
    timeout: 15_000,
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.equal(readFileSync(join(dir, "calls"), "utf8"), "root\nreconnect\nreconnect\nroot\n");
  assert.match(result.stdout, /fake-fingerprint/);
});

test("android-flow.sh: ends with the flow's exit code, and the whole output is in the log and printed", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-android-flow-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  // node, replaced: its arguments, then many lines at once as it ends, on both outputs, as the test prints its checks.
  writeFileSync(join(bin, "node"), '#!/bin/bash\necho "node $*"\nfor i in $(seq 2000); do echo "ok     check $i"; done\necho "the last line" >&2\nexit "$CODE"\n', { mode: 0o755 });
  for (const code of [0, 1, 7]) {
    const log = join(dir, `flow-${code}.log`);
    const r = spawnSync("bash", [join(WORKFLOWS_DIR, "android-flow.sh"), log, "3"], { cwd: dir, encoding: "utf8", env: { PATH: `${bin}:${process.env.PATH ?? ""}`, CODE: String(code) } });
    assert.equal(r.status, code, r.stderr);
    const lines = readFileSync(log, "utf8").trimEnd().split("\n");
    assert.equal(lines[0], "node --experimental-strip-types ../android/test/flow.ts 3");
    assert.equal(lines.length, 2002);
    assert.equal(lines.at(-1), "the last line");
    assert.ok(r.stdout.startsWith(`${lines.join("\n")}\n`), "everything in the log is printed too");
    assert.match(r.stdout, new RegExp(`\nthe flow ended with ${code} after \\d+ seconds\n$`));
  }
});
