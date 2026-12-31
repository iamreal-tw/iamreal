// The witness generators of the circuits this change replaces: for each
// issuer, the row before the last in the circuit table
// (spec/proof-verification.md), compiled from that row's commit.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ROOT } from "./run.mjs";

const REPOSITORY = join(ROOT, "..");
const ROW = /^\| `(card_proof_\w+)` \| `(G\d+)` \| \d+ \| \d+ \| `[0-9a-f]{64}` \| `([0-9a-f]{40})` \|$/gm;

/** The commit of the row before the last of `issuer` ("G2" or "G3"). */
export function previousCommit(issuer, spec = readFileSync(join(REPOSITORY, "spec/proof-verification.md"), "utf8")) {
  const rows = [...spec.matchAll(ROW)].filter((row) => row[2] === issuer);
  if (rows.length < 2) throw new Error(`${issuer} has no earlier row in the circuit table`);
  return rows.at(-2)[3];
}

/**
 * Compiles `card_proof_rs<bits>` as `commit` has it, with that commit's
 * compile.sh and the tools in `build` (the output of card-proof/rebuild.sh),
 * and returns its `card_proof_rs<bits>_js` directory. The commit must be in
 * the clone.
 */
export function compileAt(commit, bits, build) {
  const stage = mkdtempSync(join(tmpdir(), "previous-circuit-"));
  process.on("exit", () => rmSync(stage, { recursive: true, force: true }));
  const source = join(stage, "source");
  mkdirSync(source);
  const archive = execFileSync("git", ["-C", REPOSITORY, "archive", commit, "circuits/card-proof", "spec/vectors/poseidon7-t3.txt", "spec/vectors/poseidon7-t4.txt"], { maxBuffer: 1 << 28 });
  execFileSync("tar", ["-x", "-C", source], { input: archive });
  const tools = resolve(build, "tools");
  const out = join(stage, String(bits));
  execFileSync(join(source, "circuits/card-proof/compile.sh"), [String(bits), out], {
    env: { ...process.env, CIRCOM: join(tools, "circom/target/release/circom"), ZKID: join(tools, "zkid"), INCLUDES: join(tools, "includes") },
    stdio: ["ignore", "ignore", "inherit"],
  });
  return join(out, `card_proof_rs${bits}_js`);
}
