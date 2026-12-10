// After building the simulator app:
// node ios/test-proof-randomness.mjs <destination> [xctestrun] [result directory]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { nativeProofFixture } from "../web/test/fixtures/native-proof-randomness.mjs";

const [destination, xctestrun, resultDirectory] = process.argv.slice(2);
assert.ok(destination, "give an Xcode simulator destination");
const ios = fileURLToPath(new URL(".", import.meta.url));
const artifact = resolve(process.env.IAMREAL_IOS_PROOF_ARTIFACT ?? resolve(ios, "../web/test-output/ios-masks"));
const build = xctestrun
  ? ["-xctestrun", resolve(xctestrun)]
  : ["-project", "IamrealApp.xcodeproj", "-scheme", "IamrealApp", "-derivedDataPath", "build"];
const spec = readFileSync(new URL("../spec/proof-verification.md", import.meta.url), "utf8");
const out = new URL("../web/test-output/proof-randomness-ios/", import.meta.url);

// The pinned format starts with two absent optional commitments, then the
// bincode vector length and the compressed Tom-256 points of comm_W_rest.
function assertMasksChanged(first, second) {
  const offset = 10;
  const pointBytes = 33;
  for (const proof of [first, second]) {
    assert.deepEqual(proof.subarray(0, 2), Buffer.alloc(2));
    assert.equal(proof.readBigUInt64LE(2), 2048n);
    assert.ok(proof.length >= offset + 2048 * pointBytes);
  }
  for (let row = 0; row < 2048; row++) {
    const start = offset + row * pointBytes;
    assert.ok(!first.subarray(start, start + pointBytes).equals(second.subarray(start, start + pointBytes)),
      `Hyrax commitment for row ${row} repeated`);
  }
}

mkdirSync(new URL("../web/test-output/", import.meta.url), { recursive: true });
mkdirSync(out);
const frames = [];
try {
  for (const [bits, test] of [["2048", "testG2"], ["4096", "testG3"]]) {
    const circuit = `card_proof_rs${bits}`;
    const row = spec.split("\n").find((line) => line.startsWith(`| \`${circuit}\` |`));
    assert.ok(row, `no verifier specification for ${circuit}`);
    const [, , , count, proofBytes, digest] = row.split("|").map((part) => part.trim().replaceAll("`", ""));
    const fixture = nativeProofFixture(circuit, { spartan: true });
    assert.equal(fixture.publicInputs.length, Number(count));
    const inputs = Buffer.concat(fixture.publicInputs.map((hex) => Buffer.from(hex.slice(2), "hex")));
    writeFileSync(new URL(`${circuit}.json`, out), JSON.stringify({ ...fixture, verificationKeyHash: digest }));

    execFileSync("xcodebuild", [
      ...build, "-destination", destination,
      ...(resultDirectory ? ["-resultBundlePath", resolve(resultDirectory, `ios-mask-${test}.xcresult`)] : []),
      "-parallel-testing-enabled", "NO", "-test-iterations", "2", "-test-repetition-relaunch-enabled", "YES",
      `-only-testing:IamrealAppTests/ProofRandomnessTests/${test}`,
      "test-without-building",
    ], { cwd: ios, stdio: "inherit" });
    const files = readdirSync(out).filter((name) => name.startsWith(`${circuit}-`) && name.endsWith(".proof"));
    assert.equal(files.length, 2, `${circuit}: expected proofs from two distinct app processes`);
    const proofs = files.map((file) => readFileSync(new URL(file, out)));
    for (const proof of proofs) {
      assert.equal(proof.length, Number(proofBytes));
      frames.push({ circuit, body: Buffer.concat([proof, inputs]).toString("base64"), expected: "valid" });
    }
    assertMasksChanged(...proofs);
    console.log(`ok     ${circuit} iOS simulator: every Hyrax row commitment changed, two proofs saved for verification`);
  }
  mkdirSync(artifact, { recursive: true });
  writeFileSync(resolve(artifact, "masks.json"), JSON.stringify({ proofsMade: frames.length, frames }));
} finally {
  rmSync(out, { recursive: true });
}
