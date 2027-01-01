// Rebuilding the circuit table's verification keys from each row's commit
// (spec/proof-verification.md, "Source and rebuilding"). The repositories
// here are stand-ins: a commit's rebuild.sh copies two small files, so the
// tests need no compiler and no network.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import { ROOT } from "./lib/run.mjs";

const REPO = join(ROOT, "..");
const TABLE_KEYS = "circuits/card-proof/table-keys.py";
const REBUILD_KEYS = "verifier/spartan-verify/rebuild-keys.sh";
const ARTIFACT_CACHE = "circuits/card-proof/artifact-cache.py";
const SPEC = "spec/proof-verification.md";
// Named from ROOT so that worker/test/workflows.test.ts finds them for the paths of checks-circuits.yml.
const vectors = JSON.parse(readFileSync(join(ROOT, "..", "spec/vectors/circuits.json"), "utf8"));
const SCRIPTS = {
  [TABLE_KEYS]: join(ROOT, "card-proof/table-keys.py"), [REBUILD_KEYS]: join(ROOT, "..", "verifier/spartan-verify/rebuild-keys.sh"),
  [ARTIFACT_CACHE]: join(ROOT, "card-proof/artifact-cache.py"),
  // The three scripts read the table through this one.
  "circuits/card-proof/circuit_table.py": join(ROOT, "card-proof/circuit_table.py"),
};

const temp = realpathSync(mkdtempSync(join(tmpdir(), "circuits-table-keys-")));
after(() => rmSync(temp, { recursive: true, force: true }));
let serial = 0;
const fresh = (name) => join(temp, `${name}-${serial++}`);

const digest = (text) => createHash("sha256").update(text).digest("hex");
const row = (bits, circuit, commit, name = `card_proof_rs${bits}`) =>
  `| \`${name}\` | ${bits === 2048 ? "`G2` | 23" : "`G3` | 40"} | 100 | \`${circuit}\` | \`${commit}\` |`;

// A commit's stand-in build: writes the two keys the commit holds, and
// records where it ran from and with which mode.
const STAND_IN = `#!/bin/sh
set -eu
here=$(cd "$(dirname "$0")" && pwd)
echo "$here \${2:-everything}" >> "$STAND_IN_LOG"
mkdir "$1" "$1/2048" "$1/4096"
cp "$here/g2.key" "$1/2048/verifying.key"
cp "$here/g3.key" "$1/4096/verifying.key"
`;

/** A repository with the two scripts under test, and commits made by `generation`. */
function repository() {
  const dir = fresh("repo");
  const git = (...args) => execFileSync("git", ["-C", dir, "-c", "user.name=alice", "-c", "user.email=alice@example.com",
    "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
  const write = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  mkdirSync(dir);
  git("init", "--quiet");
  for (const [script, source] of Object.entries(SCRIPTS)) {
    mkdirSync(dirname(join(dir, script)), { recursive: true });
    cpSync(source, join(dir, script));
  }
  write("circuits/card-proof/rebuild.sh", STAND_IN);
  chmodSync(join(dir, "circuits/card-proof/rebuild.sh"), 0o755);
  const commit = (message) => {
    git("add", "--all");
    git("commit", "--quiet", "--message", message);
    return git("rev-parse", "HEAD");
  };
  /** Commit sources that build the keys `g2` and `g3`; returns the commit. */
  const generation = (g2, g3) => {
    write("circuits/card-proof/g2.key", g2);
    write("circuits/card-proof/g3.key", g3);
    return commit(`keys ${g2} ${g3}`);
  };
  const table = (...rows) => write(SPEC, `# Proof verification\n\n| Circuit | \`issuer\` |\n|---|---|\n${rows.join("\n")}\n`);
  const log = join(dir, "..", `stand-in-${serial++}.log`);
  const run = (script, ...args) => spawnSync(join(dir, script), args,
    { encoding: "utf8", env: { ...process.env, STAND_IN_LOG: log } });
  const builds = () => existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [];
  return { dir, git, write, generation, table, run, builds };
}

const keysIn = (out) => Object.fromEntries(readdirSync(join(out, "vk")).sort()
  .map((file) => [file, readFileSync(join(out, "vk", file), "utf8")]));

describe("the circuit table", () => {
  const plan = (text) => {
    const file = fresh("table") + ".md";
    writeFileSync(file, text);
    return spawnSync("python3", [join(REPO, TABLE_KEYS), "--plan", file], { encoding: "utf8" });
  };

  it("spec/vectors/circuits.json lists the rows of spec/proof-verification.md, and one build per commit", () => {
    const spec = readFileSync(join(REPO, SPEC), "utf8");
    const rows = spec.split("\n").filter((line) => line.startsWith("| `card_proof_")).map((line) => {
      const [, name, issuer, inputs, bytes, circuit, commit] = line.split("|").map((cell) => cell.trim().replaceAll("`", ""));
      return { name, issuer, public_inputs: Number(inputs), proof_bytes: Number(bytes), circuit, commit };
    });
    assert.deepEqual(rows, vectors.table);
    const result = plan(spec);
    assert.equal(result.status, 0, result.stderr);
    const builds = new Map();
    for (const { circuit, commit } of vectors.table) builds.set(commit, [...(builds.get(commit) ?? []), circuit]);
    assert.deepEqual(JSON.parse(result.stdout), [...builds].map(([commit, circuits]) => ({ commit, circuits })));
  });

  for (const { name, lines, builds, error } of vectors.rebuild_plans) {
    it(`plan: ${name}`, () => {
      const result = plan(["| Circuit |", "|---|", ...lines].join("\n") + "\n");
      if (error) {
        assert.equal(result.status, 1, result.stdout);
        assert.match(result.stderr, /^circuit table: /);
        assert.equal(result.stdout, "");
      } else {
        assert.equal(result.status, 0, result.stderr);
        assert.deepEqual(JSON.parse(result.stdout), builds);
      }
    });
  }
});

describe("rebuild-keys.sh --from-commits", () => {
  it("rebuilds a row whose commit is not the checkout's sources, and both rows of one issuer", () => {
    const repo = repository();
    const old = repo.generation("old g2", "old g3");
    const current = repo.generation("new g2", "new g3");
    repo.table(row(2048, digest("old g2"), old), row(4096, digest("old g3"), old),
      row(2048, digest("new g2"), current, "card_proof_rs2048_v2"), row(4096, digest("new g3"), current, "card_proof_rs4096_v2"));
    // The checkout no longer builds any row: only the commits do.
    repo.generation("unreleased g2", "unreleased g3");
    const out = fresh("out");
    const result = repo.run(REBUILD_KEYS, out, "--from-commits");
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(keysIn(out), Object.fromEntries(["old g2", "old g3", "new g2", "new g3"]
      .map((key) => [`${digest(key)}.vk`, key]).sort(([a], [b]) => a < b ? -1 : 1)));
    // Each commit was extracted and built once, with its own rebuild.sh, keys only.
    assert.deepEqual(repo.builds(), [old, current].map((commit) =>
      `${join(out, "commits", commit, "source/circuits/card-proof")} --artifacts-only`));
    // What a commit's build leaves behind is removed; the keys are plain files.
    assert.deepEqual(readdirSync(out), ["vk"]);
    for (const file of readdirSync(join(out, "vk"))) assert.ok(lstatSync(join(out, "vk", file)).isFile());
  });

  it("fails when a commit builds another key than its row's digest, and names both", () => {
    const repo = repository();
    const commit = repo.generation("g2", "g3");
    repo.table(row(2048, digest("g2"), commit), row(4096, digest("another g3"), commit));
    repo.generation("later g2", "later g3");
    const out = fresh("out");
    const result = repo.run(REBUILD_KEYS, out, "--from-commits");
    assert.equal(result.status, 1);
    assert.match(result.stderr, new RegExp(`${commit} built .*${digest("g3")}.*, not ${digest("another g3")}`));
    // Nothing is exposed from a build that failed the comparison, and its files are removed.
    assert.deepEqual(readdirSync(out), ["vk"]);
    assert.deepEqual(readdirSync(join(out, "vk")), []);
  });

  it("fails on a row whose commit the clone does not have, and says a full clone is needed", () => {
    const repo = repository();
    repo.generation("g2", "g3");
    const absent = "0123456789abcdef0123456789abcdef01234567";
    repo.table(row(2048, digest("g2"), absent));
    const result = repo.run(REBUILD_KEYS, fresh("out"), "--from-commits");
    assert.equal(result.status, 1);
    assert.match(result.stderr, new RegExp(`circuit table: commit ${absent} is not in this clone.*full history`));
    assert.deepEqual(repo.builds(), []);
  });

  it("fails in a shallow clone that lacks the row's commit", () => {
    const repo = repository();
    const old = repo.generation("old g2", "old g3");
    repo.table(row(2048, digest("old g2"), old), row(4096, digest("old g3"), old));
    repo.generation("new g2", "new g3");
    const shallow = fresh("shallow");
    execFileSync("git", ["clone", "--quiet", "--depth=1", `file://${repo.dir}`, shallow]);
    const result = spawnSync(join(shallow, REBUILD_KEYS), [fresh("out"), "--from-commits"],
      { encoding: "utf8", env: { ...process.env, STAND_IN_LOG: join(temp, "shallow.log") } });
    assert.equal(result.status, 1);
    assert.match(result.stderr, new RegExp(`commit ${old} is not in this clone`));
  });
});

describe("rebuild-keys.sh", () => {
  it("builds the checkout, links its keys, and rebuilds from commits only the rows those keys do not cover", () => {
    const repo = repository();
    const old = repo.generation("old g2", "old g3");
    const current = repo.generation("new g2", "new g3");
    repo.table(row(2048, digest("old g2"), old), row(4096, digest("old g3"), old),
      row(2048, digest("new g2"), current, "card_proof_rs2048_v2"), row(4096, digest("new g3"), current, "card_proof_rs4096_v2"));
    const out = fresh("out");
    const result = repo.run(REBUILD_KEYS, out);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(Object.values(keysIn(out)).sort(), ["new g2", "new g3", "old g2", "old g3"]);
    assert.deepEqual(repo.builds(), [
      `${join(repo.dir, "circuits/card-proof")} everything`,
      `${join(out, "commits", old, "source/circuits/card-proof")} --artifacts-only`,
    ]);
    // The checkout's build stays where its users read it.
    assert.equal(readFileSync(join(out, "2048/verifying.key"), "utf8"), "new g2");
    assert.ok(lstatSync(join(out, "vk", `${digest("new g2")}.vk`)).isSymbolicLink());
  });

  it("needs no history when the checkout builds every row", () => {
    const repo = repository();
    repo.generation("g2", "g3");
    repo.table(row(2048, digest("g2"), "0123456789abcdef0123456789abcdef01234567"),
      row(4096, digest("g3"), "0123456789abcdef0123456789abcdef01234567"));
    const out = fresh("out");
    const result = repo.run(REBUILD_KEYS, out);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(repo.builds(), [`${join(repo.dir, "circuits/card-proof")} everything`]);
  });

  it("fails when the checkout builds a key that no row lists and a row is left without its key", () => {
    const repo = repository();
    const commit = repo.generation("g2", "g3");
    repo.table(row(2048, digest("g2"), commit), row(4096, digest("another g3"), commit));
    const result = repo.run(REBUILD_KEYS, fresh("out"));
    assert.equal(result.status, 1);
    assert.match(result.stderr, new RegExp(`not ${digest("another g3")}`));
  });
});

describe("rebuild-keys.sh --link-keys-only", () => {
  const twoGenerations = () => {
    const repo = repository();
    const old = repo.generation("old g2", "old g3");
    const current = repo.generation("new g2", "new g3");
    repo.table(row(2048, digest("old g2"), old), row(4096, digest("old g3"), old),
      row(2048, digest("new g2"), current, "card_proof_rs2048_v2"), row(4096, digest("new g3"), current, "card_proof_rs4096_v2"));
    return { repo, old };
  };
  const every = ["new g2", "new g3", "old g2", "old g3"];

  it("has every row's key after the vk archive of a full build is installed, and builds nothing", () => {
    const { repo, old } = twoGenerations();
    const cache = (...args) => spawnSync("python3", [join(repo.dir, ARTIFACT_CACHE), ...args], { encoding: "utf8" });
    const [build, archive, out] = [fresh("build"), fresh("cache"), fresh("out")];
    assert.equal(repo.run(REBUILD_KEYS, build).status, 0);
    const staged = cache("stage", archive, "vk", build);
    assert.equal(staged.status, 0, staged.stderr);
    // The checkout's keys where the build has them, the earlier rows' keys by digest.
    assert.deepEqual(readdirSync(join(archive, "vk")).sort(), ["2048", "4096", "vk"]);
    assert.deepEqual(readdirSync(join(archive, "vk/vk")).sort(), [`${digest("old g2")}.vk`, `${digest("old g3")}.vk`].sort());
    const installed = cache("install", archive, out, "vk");
    assert.equal(installed.status, 0, installed.stderr);
    const built = repo.builds();
    const result = repo.run(REBUILD_KEYS, out, "--link-keys-only");
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(Object.values(keysIn(out)).sort(), every);
    assert.deepEqual(repo.builds(), built);
    assert.equal(built.at(-1), `${join(build, "commits", old, "source/circuits/card-proof")} --artifacts-only`);
  });

  it("refuses a vk archive without an earlier row's key", () => {
    const { repo } = twoGenerations();
    const [build, archive] = [fresh("build"), fresh("cache")];
    for (const [bits, key] of [["2048", "new g2"], ["4096", "new g3"]]) {
      mkdirSync(join(build, bits), { recursive: true });
      writeFileSync(join(build, bits, "verifying.key"), key);
    }
    const staged = spawnSync("python3", [join(repo.dir, ARTIFACT_CACHE), "stage", archive, "vk", build], { encoding: "utf8" });
    assert.equal(staged.status, 1);
    assert.match(staged.stderr, /circuit artifact cache: /);
    assert.ok(!existsSync(join(archive, "vk")));
  });

  it("rebuilds from its commit an earlier row's key that was not installed", () => {
    const { repo, old } = twoGenerations();
    const out = fresh("out");
    for (const [bits, key] of [["2048", "new g2"], ["4096", "new g3"]]) {
      mkdirSync(join(out, bits), { recursive: true });
      writeFileSync(join(out, bits, "verifying.key"), key);
    }
    const result = repo.run(REBUILD_KEYS, out, "--link-keys-only");
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(Object.values(keysIn(out)).sort(), every);
    assert.deepEqual(repo.builds(), [`${join(out, "commits", old, "source/circuits/card-proof")} --artifacts-only`]);
  });
});

describe("table-keys.py", () => {
  it("fails on a key file in vk/ whose bytes are not its name's digest", () => {
    const repo = repository();
    const commit = repo.generation("g2", "g3");
    repo.table(row(2048, digest("g2"), commit), row(4096, digest("g3"), commit));
    const out = fresh("out");
    mkdirSync(join(out, "vk"), { recursive: true });
    writeFileSync(join(out, "vk", `${digest("g2")}.vk`), "other bytes");
    const result = spawnSync("python3", [join(repo.dir, TABLE_KEYS), out], { encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, new RegExp(`${digest("g2")}\\.vk: got ${digest("other bytes")}, expected ${digest("g2")}`));
  });
});

describe("check-build.py", () => {
  it("compares the checkout's key with the last row of its issuer, not the first", () => {
    const checkout = fresh("checkout");
    const build = fresh("build");
    const name = "card_proof_rs2048";
    const files = { [`${name}.r1cs`]: "r1cs", [`${name}_js/${name}.wasm`]: "wasm", [`${name}_cpp/${name}.dat`]: "dat", "proving.key": "pk" };
    for (const [file, text] of Object.entries({ ...files, "verifying.key": "new g2" })) {
      mkdirSync(dirname(join(build, file)), { recursive: true });
      writeFileSync(join(build, file), text);
    }
    mkdirSync(join(checkout, "circuits/card-proof"), { recursive: true });
    mkdirSync(join(checkout, "spec"));
    for (const script of ["check-build.py", "circuit_table.py"]) cpSync(join(ROOT, "card-proof", script), join(checkout, "circuits/card-proof", script));
    writeFileSync(join(checkout, "circuits/card-proof/artifacts.sha256"),
      ["r1cs", "wasm", "dat", "proving.key"].map((suffix, i) => `${digest(Object.values(files)[i])}  ${name}.${suffix}\n`).join(""));
    const check = (...rows) => {
      writeFileSync(join(checkout, SPEC), rows.join("\n") + "\n");
      return spawnSync("python3", [join(checkout, "circuits/card-proof/check-build.py"), "2048", build, "--artifacts-only"], { encoding: "utf8" });
    };
    const older = row(2048, digest("old g2"), "a".repeat(40));
    const newer = row(2048, digest("new g2"), "b".repeat(40), "card_proof_rs2048_v2");
    const passed = check(older, newer);
    assert.equal(passed.status, 0, passed.stderr);
    const failed = check(newer, older);
    assert.notEqual(failed.status, 0);
    assert.match(failed.stderr, new RegExp(`verifying\\.key: got ${digest("new g2")}, expected ${digest("old g2")}`));
  });
});
