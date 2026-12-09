// After building the simulator app and spartan-verify:
// node ios/test-proof-randomness.mjs <destination> [derived data path]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { nativeProofFixture } from "../web/test/fixtures/native-proof-randomness.mjs";

const [destination, derivedData = "build"] = process.argv.slice(2);
assert.ok(destination, "give an Xcode simulator destination");
const ios = fileURLToPath(new URL(".", import.meta.url));
const artifacts = resolve(process.env.IAMREAL_CARD_PROOF_BUILD ?? resolve(ios, "build/core/circuit"));
const verifier = resolve(process.env.IAMREAL_SPARTAN_VERIFY ?? resolve(ios, "build/core/verifier/release/spartan-verify"));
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
      "-project", "IamrealApp.xcodeproj", "-scheme", "IamrealApp",
      "-destination", destination, "-derivedDataPath", derivedData,
      "-parallel-testing-enabled", "NO", "-test-iterations", "2", "-test-repetition-relaunch-enabled", "YES",
      `-only-testing:IamrealAppTests/ProofRandomnessTests/${test}`,
      "test-without-building",
    ], { cwd: ios, stdio: "inherit" });
    const files = readdirSync(out).filter((name) => name.startsWith(`${circuit}-`) && name.endsWith(".proof"));
    assert.equal(files.length, 2, `${circuit}: expected proofs from two distinct app processes`);
    const proofs = files.map((file) => readFileSync(new URL(file, out)));
    const header = Buffer.alloc(8);
    header.writeUInt32BE(Number(proofBytes), 0);
    header.writeUInt32BE(Number(count), 4);
    const frames = proofs.map((proof) => {
      assert.equal(proof.length, Number(proofBytes));
      return Buffer.concat([header, proof, inputs]);
    });
    const verdicts = execFileSync(verifier, [resolve(artifacts, bits, "verifying.key"), digest, proofBytes, count],
      { input: Buffer.concat(frames), encoding: "utf8" });
    assert.equal(verdicts, "ready\nvalid\nvalid\n", circuit);
    assertMasksChanged(...proofs);
    console.log(`ok     ${circuit} iOS simulator: both proofs verified and every Hyrax row commitment changed`);
  }
} finally {
  rmSync(out, { recursive: true });
}
