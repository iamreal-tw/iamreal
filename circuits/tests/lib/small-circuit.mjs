// Compiles one template by itself with the pinned compiler and loads its
// constraints, symbols and witness generator.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { readR1cs, readSymbols, readWitness } from "./r1cs.mjs";
import { ROOT } from "./run.mjs";

const ZKID_COMMIT = "81b26d0c899ceb5e2435714c1b6804e2bc5e0c50";

/**
 * `source` is a .circom file whose includes resolve as they do for the card
 * proof (card-proof/compile.sh). `build` is the output of
 * card-proof/rebuild.sh, which leaves the compiler and the pinned sources in
 * its tools/. Returns { r1cs, wires, witness(inputs) }: `wires` maps signal
 * names to wire numbers; `witness` computes every wire without stopping at a
 * failed `===`, so that the caller can check the constraints itself.
 */
export async function compileSmallCircuit(source, build) {
  const tools = resolve(build, "tools");
  const stage = mkdtempSync(join(tmpdir(), "small-circuit-"));
  process.on("exit", () => rmSync(stage, { recursive: true, force: true }));
  const upstream = execFileSync("git", ["-C", join(tools, "zkid"), "archive", `${ZKID_COMMIT}:wallet-unit-poc/circom/circuits`], { maxBuffer: 1 << 28 });
  execFileSync("tar", ["-x", "-C", stage], { input: upstream });
  const cardProof = join(ROOT, "card-proof");
  for (const file of readdirSync(cardProof)) {
    if (file.endsWith(".circom")) cpSync(join(cardProof, file), join(stage, file));
  }
  cpSync(source, join(stage, basename(source)));
  writeFileSync(join(stage, "tree-parameters.circom"), execFileSync("python3", [join(cardProof, "parameters.py")]));
  for (const library of ["circomlib", "@zk-email"]) cpSync(join(tools, "includes", library), join(stage, library), { recursive: true });
  const out = join(stage, "out");
  mkdirSync(out);
  execFileSync(join(tools, "circom/target/release/circom"),
    [basename(source), "--prime", "secq256r1", "--O2", "-l", stage, "--r1cs", "--wasm", "--sym", "-o", out],
    { cwd: stage, stdio: ["ignore", "ignore", "inherit"] });
  const name = basename(source, ".circom");
  const builder = createRequire(import.meta.url)(join(out, `${name}_js`, "witness_calculator.js"));
  const calculator = await builder(readFileSync(join(out, `${name}_js`, `${name}.wasm`)));
  return {
    r1cs: readR1cs(readFileSync(join(out, `${name}.r1cs`))),
    wires: readSymbols(readFileSync(join(out, `${name}.sym`), "utf8")),
    witness: async (inputs) => readWitness(await calculator.calculateWTNSBin(inputs, false)),
  };
}
