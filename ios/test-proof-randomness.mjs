// After building the simulator app:
// node ios/test-proof-randomness.mjs <destination> [xctestrun] [result directory]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { nativeProofFixture } from "../web/test/fixtures/native-proof-randomness.mjs";
import { POINT_BYTES, readCardProofInstance } from "../web/test/fixtures/spartan-instance.mjs";

const [destination, xctestrun, resultDirectory] = process.argv.slice(2);
assert.ok(destination, "give an Xcode simulator destination");
const ios = fileURLToPath(new URL(".", import.meta.url));
const artifact = resolve(process.env.IAMREAL_IOS_PROOF_ARTIFACT ?? resolve(ios, "../web/test-output/ios-masks"));
const build = xctestrun
  ? ["-xctestrun", resolve(xctestrun)]
  : ["-project", "IamrealApp.xcodeproj", "-scheme", "IamrealApp", "-derivedDataPath", "build"];
const spec = readFileSync(new URL("../spec/proof-verification.md", import.meta.url), "utf8");
const out = new URL("../web/test-output/proof-randomness-ios/", import.meta.url);

function assertMasksChanged(first, second) {
  for (let start = 0; start < first.length; start += POINT_BYTES) {
    const end = start + POINT_BYTES;
    assert.ok(!first.subarray(start, end).equals(second.subarray(start, end)),
      `Hyrax commitment for row ${start / POINT_BYTES} repeated`);
  }
}

mkdirSync(new URL("../web/test-output/", import.meta.url), { recursive: true });
mkdirSync(out);
const frames = [];
try {
  const cases = ["2048", "4096"].map((bits) => {
    const circuit = `card_proof_rs${bits}`;
    const row = spec.split("\n").find((line) => line.startsWith(`| \`${circuit}\` |`));
    assert.ok(row, `no verifier specification for ${circuit}`);
    const [, , , count, proofBytes, digest] = row.split("|").map((part) => part.trim().replaceAll("`", ""));
    const fixture = nativeProofFixture(circuit, { spartan: true });
    assert.equal(fixture.publicInputs.length, Number(count));
    const inputs = Buffer.concat(fixture.publicInputs.map((hex) => Buffer.from(hex.slice(2), "hex")));
    writeFileSync(new URL(`${circuit}.json`, out), JSON.stringify({ ...fixture, verificationKeyHash: digest }));

    return { circuit, inputs, proofBytes };
  });

  execFileSync("xcodebuild", [
    ...build, "-destination", destination,
    ...(resultDirectory ? ["-resultBundlePath", resolve(resultDirectory, "ios-mask-both.xcresult")] : []),
    "-parallel-testing-enabled", "NO", "-test-iterations", "2", "-test-repetition-relaunch-enabled", "YES",
    "-only-testing:IamrealAppTests/ProofRandomnessTests/testG2",
    "-only-testing:IamrealAppTests/ProofRandomnessTests/testG3",
    "test-without-building",
  ], { cwd: ios, stdio: "inherit" });

  for (const { circuit, inputs, proofBytes } of cases) {
    const files = readdirSync(out).filter((name) => name.startsWith(`${circuit}-`) && name.endsWith(".proof"));
    assert.equal(files.length, 2, `${circuit}: expected proofs from two distinct app processes`);
    const proofs = files.map((file) => readFileSync(new URL(file, out)));
    assertMasksChanged(...proofs.map((proof) => readCardProofInstance(proof).rows));
    for (const proof of proofs) {
      assert.equal(proof.length, Number(proofBytes));
      frames.push({ circuit, body: Buffer.concat([proof, inputs]).toString("base64"), expected: "valid" });
    }
    console.log(`ok     ${circuit} iOS simulator: every Hyrax row commitment changed, two proofs saved for verification`);
  }
  mkdirSync(artifact, { recursive: true });
  writeFileSync(resolve(artifact, "masks.json"), JSON.stringify({ proofsMade: frames.length, frames }));
} finally {
  rmSync(out, { recursive: true });
}
