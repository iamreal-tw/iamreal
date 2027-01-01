// Whose circuit keys a deploy build may use without rebuilding them (#2179):
// circuit_keys.py in a small copy of the repository, against a GET-only fake
// GitHub. The digests are checked by the real artifact-cache.py; the rebuild
// is a script that records how it was called.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const repo = "iamreal-tw/iamreal";
const sha = "a".repeat(40);
const runId = 70;
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** What a rebuild keeps, as artifact-cache.py stages it, by group: the earlier rows' verification keys are in vk/. */
const KEYS: Record<string, string> = {
  "pk/2048/proving.key": "proving key 2048",
  "pk/4096/proving.key": "proving key 4096",
  "vk/2048/verifying.key": "verification key 2048 v2",
  "vk/4096/verifying.key": "verification key 4096 v2",
  [`vk/vk/${sha256("verification key 2048")}.vk`]: "verification key 2048",
  [`vk/vk/${sha256("verification key 4096")}.vk`]: "verification key 4096",
  ...Object.fromEntries(["2048", "4096"].flatMap((bits) => [
    [`witness/${bits}/card_proof_rs${bits}_js/witness_calculator.js`, "witness calculator"],
    [`witness/${bits}/card_proof_rs${bits}_js/card_proof_rs${bits}.wasm`, `witness wasm ${bits}`],
    [`witness/${bits}/card_proof_rs${bits}_cpp/card_proof_rs${bits}.dat`, `witness data ${bits}`],
    ...["calcwit.cpp", "calcwit.hpp", "circom.hpp", "fr.cpp", "fr.hpp", `card_proof_rs${bits}.cpp`].map((file) => [`witness/${bits}/card_proof_rs${bits}_cpp/${file}`, `${file} ${bits}`]),
  ])),
};
/** A file's path in the build's directory: without its group. */
const installed = (path: string) => path.slice(path.indexOf("/") + 1);
const row = (name: string, issuer: string, key: string) => `| \`${name}\` | \`${issuer}\` | 23 | 112459 | \`${sha256(key)}\` | \`${sha}\` |`;
const table = (current2048 = KEYS["vk/2048/verifying.key"]!) => [
  row("card_proof_rs2048", "G2", "verification key 2048"),
  row("card_proof_rs4096", "G3", "verification key 4096"),
  row("card_proof_rs2048_v2", "G2", current2048),
  row("card_proof_rs4096_v2", "G3", KEYS["vk/4096/verifying.key"]!),
].join("\n") + "\n";

const run = (over: Record<string, unknown> = {}) => ({
  id: runId, head_sha: sha, head_branch: "main", event: "push", path: ".github/workflows/deploy-test-build.yml",
  repository: { full_name: repo }, head_repository: { full_name: repo }, status: "completed", conclusion: "success", ...over,
});
const artifact = (name: string, over: Record<string, unknown> = {}) => ({
  id: 900, name, expired: false, size_in_bytes: 416, workflow_run: { id: runId, head_sha: sha, head_branch: "main" }, ...over,
});

type World = {
  /** The artifacts of the name the checkout's pins give, by that name. */
  artifacts?: (name: string) => unknown[] | null;
  /** The run each artifact names, by ID. */
  runs?: Record<number, unknown>;
  /** The files of each artifact's archive, by its ID; a string is the archive's bytes as they are. */
  archives?: Record<number, Record<string, string> | string>;
  spec?: string;
  linkFails?: boolean;
  rebuildFails?: boolean;
};

function build(t: TestContext, world: World = {}) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "circuit-keys-")));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const put = (path: string, text: string, mode = 0o644) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), text, { mode });
  };
  for (const file of [".github/workflows/circuit_keys.py", ".github/workflows/verified_commit.py", "circuits/card-proof/artifact-cache.py", "circuits/card-proof/circuit_table.py"]) {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    copyFileSync(join(root, file), join(cwd, file));
  }
  put("circuits/card-proof/artifacts.sha256", ["2048", "4096"].flatMap((bits) => [
    [`pk/${bits}/proving.key`, "proving.key"],
    [`witness/${bits}/card_proof_rs${bits}_js/card_proof_rs${bits}.wasm`, "wasm"],
    [`witness/${bits}/card_proof_rs${bits}_cpp/card_proof_rs${bits}.dat`, "dat"],
  ].map(([path, suffix]) => `${sha256(KEYS[path!]!)}  card_proof_rs${bits}.${suffix}\n`)).join(""));
  put("circuits/card-proof/witness-cpp.sha256", Object.entries(KEYS).filter(([path]) => /\.[ch]pp$/.test(path)).map(([path, text]) => `${sha256(text)}  ${installed(path)}\n`).join(""));
  put("web/scripts/build-wasm.sh", `calculator_sha256=${sha256("witness calculator")}\n`);
  put("spec/proof-verification.md", world.spec ?? table());
  put("verifier/spartan-verify/rebuild-keys.sh", `#!/bin/sh
echo "$@" >> "${cwd}/calls"
case \${2-} in
    --link-keys-only) ${world.linkFails ? "exit 1" : "exit 0"} ;;
    '') ${world.rebuildFails ? "exit 1" : 'mkdir "$1" && echo rebuilt > "$1/rebuilt"'} ;;
    *) exit 2 ;;
esac
`, 0o755);
  put("output", "");
  put("gh", `#!/usr/bin/env python3
import io, json, os, sys, zipfile
assert sys.argv[1:6] == ["api", "--hostname", "github.com", "--method", "GET"]
prefix = "repos/${repo}/actions/"
assert len(sys.argv) == 7 and sys.argv[6].startswith(prefix)
key = sys.argv[6][len(prefix):]
world = json.load(open("${cwd}/world.json"))
if key.startswith("artifacts?name="):
    assert key.endswith("&per_page=100&page=1")
    open("${cwd}/name", "w").write(key[len("artifacts?name="):-len("&per_page=100&page=1")])
    answer = world["artifacts"]
elif key.startswith("runs/"):
    answer = world["runs"].get(key[len("runs/"):])
else:
    assert key.startswith("artifacts/") and key.endswith("/zip")
    files = world["archives"].get(key[len("artifacts/"):-len("/zip")])
    if isinstance(files, str):
        sys.stdout.buffer.write(files.encode())
        sys.exit(0)
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as packed:
        for path, text in (files or {}).items():
            packed.writestr(path, text)
    sys.stdout.buffer.write(data.getvalue())
    sys.exit(0 if files is not None else 1)
if answer is None:
    sys.exit(1)
print(json.dumps(answer))
`, 0o755);
  const env = { PATH: cwd + ":" + process.env.PATH, HOME: cwd, GITHUB_OUTPUT: join(cwd, "output") };
  const script = join(cwd, ".github/workflows/circuit_keys.py");
  const out = join(cwd, "card-proof");
  // The name the pins give, to make the fake GitHub's answers with: asked of the script itself.
  const named = spawnSync("python3", ["-I", "-B", "-c", "import runpy, sys; print(runpy.run_path(sys.argv[1])['artifact_name']())", script], { cwd, encoding: "utf8", env });
  assert.equal(named.status, 0, named.stderr);
  const name = named.stdout.trim();
  const rows = world.artifacts === undefined ? [artifact(name)] : world.artifacts(name);
  put("world.json", JSON.stringify({
    artifacts: rows && { total_count: rows.length, artifacts: rows },
    runs: world.runs ?? { [runId]: run() },
    archives: world.archives ?? { 900: KEYS },
  }));
  const got = spawnSync("python3", ["-I", "-B", script, out], { cwd, encoding: "utf8", env });
  const calls = existsSync(join(cwd, "calls")) ? readFileSync(join(cwd, "calls"), "utf8").trim().split("\n") : [];
  return { status: got.status, text: got.stdout + got.stderr, output: readFileSync(join(cwd, "output"), "utf8"), calls, out, name, asked: existsSync(join(cwd, "name")) ? readFileSync(join(cwd, "name"), "utf8") : undefined };
}

/** The kept keys are not used: the keys are rebuilt from the sources, and only those are in the directory. */
function rebuilds(t: TestContext, reason: string, world: World) {
  const got = build(t, world);
  assert.equal(got.status, 0, got.text);
  assert.equal(got.output, `name=${got.name}\nreused=false\n`, reason);
  assert.match(got.text, new RegExp(`^::warning::.* \\(${reason}\\)`, "m"));
  assert.equal(got.calls.at(-1), got.out, "the last call is the rebuild from the sources");
  assert.equal(readFileSync(join(got.out, "rebuilt"), "utf8"), "rebuilt\n");
  assert.ok(!existsSync(join(got.out, "2048")), "no kept key is left in the rebuilt directory");
  return got;
}

test("keys a build on main kept, each with its pinned digest, are used without a rebuild", (t) => {
  const got = build(t);
  assert.equal(got.status, 0, got.text);
  assert.equal(got.asked, got.name);
  assert.match(got.name, /^circuit-keys-v1-[0-9a-f]{64}$/);
  assert.equal(got.output, `name=${got.name}\nreused=true\n`);
  assert.deepEqual(got.calls, [`${got.out} --link-keys-only`]);
  for (const [path, text] of Object.entries(KEYS)) assert.equal(readFileSync(join(got.out, installed(path)), "utf8"), text);
  assert.doesNotMatch(got.text, /::warning::/);
});

test("what the build on main stages from a rebuild is what a later build installs", (t) => {
  // A rebuild's directory as rebuild-keys.sh leaves it, staged by the workflow's own command.
  const work = realpathSync(mkdtempSync(join(tmpdir(), "circuit-keys-staged-")));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  for (const [path, text] of Object.entries(KEYS)) {
    mkdirSync(dirname(join(work, "card-proof", installed(path))), { recursive: true });
    writeFileSync(join(work, "card-proof", installed(path)), text);
  }
  const first = build(t);
  const command = readFileSync(join(root, ".github/workflows/deploy-test-build.yml"), "utf8").split("\n").find((line) => line.includes("artifact-cache.py stage"))!.replace(/^\s*run: /, "");
  const staged = spawnSync("bash", ["-e", "-c", command], { cwd: dirname(first.out), encoding: "utf8", env: { PATH: process.env.PATH, RUNNER_TEMP: work } });
  assert.equal(staged.status, 0, staged.stderr);
  const files = readdirSync(join(work, "circuit-keys"), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => relative(join(work, "circuit-keys"), join(entry.parentPath, entry.name)));
  const archive = Object.fromEntries(files.map((path) => [path, readFileSync(join(work, "circuit-keys", path), "utf8")]));
  assert.deepEqual(Object.keys(archive).sort(), Object.keys(KEYS).sort());
  const got = build(t, { archives: { 900: archive } });
  assert.equal(got.output, `name=${got.name}\nreused=true\n`);
});

test("the build that kept the keys need not have succeeded or be of this commit", (t) => {
  const got = build(t, { runs: { [runId]: run({ conclusion: "failure", head_sha: sha }) } });
  assert.equal(got.output, `name=${got.name}\nreused=true\n`);
});

for (const [what, over] of [
  ["another workflow", { path: ".github/workflows/checks.yml" }],
  ["a fork's pull request from its own main", { event: "pull_request", head_repository: { full_name: "other/iamreal" } }],
  ["a fork", { head_repository: { full_name: "other/iamreal" } }],
  ["another repository", { repository: { full_name: "other/iamreal" } }],
  ["a pull request", { event: "pull_request" }],
  ["a start by hand", { event: "workflow_dispatch" }],
  ["another branch", { head_branch: "topic" }],
  ["another commit than the artifact says", { head_sha: "b".repeat(40) }],
  ["another run than the artifact says", { id: 71 }],
  ["a deleted repository of the head", { head_repository: null }],
] as const) {
  test(`kept keys are not used, and the keys are rebuilt: the run is ${what}`, (t) => {
    rebuilds(t, "no_kept_keys", { runs: { [runId]: run(over) } });
  });
}

for (const [what, over] of [
  ["expired", { expired: true }],
  ["empty", { size_in_bytes: 0 }],
  ["of a branch other than main", { workflow_run: { id: runId, head_sha: sha, head_branch: "topic" } }],
  ["of no run", { workflow_run: null }],
  ["of another name", { name: "circuit-keys-v1-" + "0".repeat(64) }],
] as const) {
  test(`kept keys are not used, and the keys are rebuilt: the artifact is ${what}`, (t) => {
    rebuilds(t, "no_kept_keys", { artifacts: (name) => [artifact(name, over)] });
  });
}

test("no artifact or an unreadable answer rebuilds the keys", (t) => {
  rebuilds(t, "no_kept_keys", { artifacts: () => [] });
  rebuilds(t, "api_error", { artifacts: () => null });
  rebuilds(t, "api_error", { runs: {} });
  rebuilds(t, "CalledProcessError", { archives: {} });
  rebuilds(t, "BadZipFile", { archives: { 900: "not an archive" } });
});

test("a key whose digest is not the pinned one, a missing key or an extra file rebuilds the keys", (t) => {
  for (const path of Object.keys(KEYS)) {
    rebuilds(t, "CalledProcessError", { archives: { 900: { ...KEYS, [path]: "another key" } } });
    rebuilds(t, "CalledProcessError", { archives: { 900: Object.fromEntries(Object.entries(KEYS).filter(([key]) => key !== path)) } });
  }
  rebuilds(t, "CalledProcessError", { archives: { 900: { ...KEYS, "pk/2048/extra": "x" } } });
});

test("a path out of the archive is written nowhere, and a file beside the groups is not installed", (t) => {
  const got = build(t, { archives: { 900: { ...KEYS, "../../escaped": "x", "beside": "x" } } });
  assert.equal(got.output, `name=${got.name}\nreused=true\n`);
  for (const path of ["escaped", "../escaped", "card-proof/escaped", "card-proof/beside"]) assert.ok(!existsSync(join(got.out, "..", path)), path);
});

test("keys the circuit table's check refuses are removed, and the keys are rebuilt", (t) => {
  const got = rebuilds(t, "CalledProcessError", { linkFails: true });
  assert.deepEqual(got.calls, [`${got.out} --link-keys-only`, got.out]);
});

test("a newer artifact that is not a build's on main is passed over for an older one that is", (t) => {
  const got = build(t, {
    artifacts: (name) => [artifact(name), artifact(name, { id: 901, workflow_run: { id: 71, head_sha: sha, head_branch: "main" } })],
    runs: { [runId]: run(), 71: run({ id: 71, event: "pull_request", head_repository: { full_name: "other/iamreal" } }) },
    archives: { 900: KEYS, 901: { ...KEYS, "pk/2048/proving.key": "another key" } },
  });
  assert.equal(got.output, `name=${got.name}\nreused=true\n`);
});

test("the name follows the pinned digests: another pin asks for another artifact", (t) => {
  const one = build(t);
  const other = build(t, { spec: table("another verification key") });
  assert.notEqual(one.name, other.name);
  assert.equal(other.asked, other.name);
});

test("a failed rebuild fails the build", (t) => {
  const got = build(t, { artifacts: () => [], rebuildFails: true });
  assert.notEqual(got.status, 0);
  assert.equal(got.output, "");
});
