import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Noir } from "@noir-lang/noir_js";
import { assertProofRandomness } from "../fixtures/proof-randomness.mjs";
import { noirInputs, type RandomnessFixture } from "./randomness-inputs.ts";

export function randomnessCases(): RandomnessFixture[] {
  const { cases } = JSON.parse(readFileSync(new URL("../../../spec/vectors/circuit-inputs.json", import.meta.url), "utf8"));
  return (["card_proof_rs2048", "card_proof_rs4096"] as const).map((circuit) => {
    const { inputs } = cases.find((c: { circuit: string }) => c.circuit === circuit);
    return { circuit, inputs };
  });
}

export async function checkCliRandomness(bb: string, web: string, out: string, fixture: RandomnessFixture) {
  const dir = mkdtempSync(join(out, "bb-randomness-"));
  try {
    const bytecode = join(web, "circuits", `${fixture.circuit}.json`);
    const compiled = JSON.parse(readFileSync(bytecode, "utf8"));
    const { witness } = await new Noir(compiled).execute(noirInputs(fixture));
    const witnessPath = join(dir, "witness.gz");
    writeFileSync(witnessPath, witness);
    const crs = join(dir, "crs");
    mkdirSync(crs);
    copyFileSync(join(web, "crs", "bn254_g1_compressed_2p18.dat"), join(crs, "bn254_g1_compressed.dat"));
    copyFileSync(join(web, "crs", "bn254_g2.dat"), join(crs, "bn254_g2.dat"));
    const vk = join(web, "..", "verifier", "vk", `${fixture.circuit}.vk`);
    const make = (round: string) => {
      const output = join(dir, round);
      mkdirSync(output);
      // BB's fixed-seed engine advances across calls within a process.
      execFileSync(bb, ["prove", "-b", bytecode, "-w", witnessPath, "-k", vk, "-o", output, "-c", crs, "-t", "noir-recursive"], { timeout: 120_000 });
      return readFileSync(join(output, "proof"));
    };
    const first = make("first");
    const second = make("second");
    assertProofRandomness(first, second);
    assert.deepEqual(readFileSync(join(dir, "first", "public_inputs")), readFileSync(join(dir, "second", "public_inputs")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
