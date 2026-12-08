// After building the simulator app: node ios/test-proof-randomness.mjs <destination> [derived data path]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { nativeProofFixture } from "../web/test/fixtures/native-proof-randomness.mjs";
import { assertProofRandomness } from "../web/test/fixtures/proof-randomness.mjs";

import { test } from "node:test";

await test("proof masks across iOS launches", { skip: "Re-enable in #1319 when the circuit proves SHA-256 scoped IDs." }, async () => {
  const [destination, derivedData = "build"] = process.argv.slice(2);
  assert.ok(destination, "give an Xcode simulator destination");
  const ios = fileURLToPath(new URL(".", import.meta.url));
  const out = new URL("../web/test-output/proof-randomness-ios/", import.meta.url);
  mkdirSync(new URL("../web/test-output/", import.meta.url), { recursive: true });
  mkdirSync(out);
  try {
    for (const [circuit, test] of [["card_proof_rs2048", "testG2"], ["card_proof_rs4096", "testG3"]]) {
      writeFileSync(new URL(`${circuit}.json`, out), JSON.stringify(nativeProofFixture(circuit)));
      // Repeat just one test per invocation, so neither proof follows another
      // circuit's proof in the same app process.
      execFileSync("xcodebuild", [
        "-project", "IamrealApp.xcodeproj", "-scheme", "IamrealApp",
        "-destination", destination, "-derivedDataPath", derivedData,
        "-parallel-testing-enabled", "NO", "-test-iterations", "2", "-test-repetition-relaunch-enabled", "YES",
        `-only-testing:IamrealAppTests/ProofRandomnessTests/${test}`,
        "test-without-building",
      ], { cwd: ios, stdio: "inherit" });
      const files = readdirSync(out).filter((name) => name.startsWith(`${circuit}-`) && name.endsWith(".proof"));
      assert.equal(files.length, 2, `${circuit}: expected proofs from two distinct app processes`);
      const [first, second] = files.map((file) => readFileSync(new URL(file, out)));
      assertProofRandomness(first, second);
      console.log(`ok     ${circuit} iOS simulator: proof masks changed in fresh processes`);
    }
  } finally {
    rmSync(out, { recursive: true });
  }
});
