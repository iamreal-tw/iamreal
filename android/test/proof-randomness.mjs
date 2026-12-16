// After :app:assembleFake, run with ANDROID_HOME, ANDROID_SERIAL,
// IAMREAL_CARD_PROOF_BUILD and IAMREAL_SPARTAN_VERIFY set.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { circuits, nativeProofFixture } from "../../web/test/fixtures/native-proof-randomness.mjs";
import { readCardProofInstance } from "../../web/test/fixtures/spartan-instance.mjs";

const load = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const inputs = JSON.parse(load("../../spec/vectors/circuit-inputs.json")).cases;
const spartanInputs = JSON.parse(load("../../spec/vectors/circuit-inputs-circom.json")).cases;
const spec = load("../../spec/proof-verification.md");

const { ANDROID_HOME, ANDROID_SERIAL, IAMREAL_CARD_PROOF_BUILD, IAMREAL_SPARTAN_VERIFY } = process.env;
assert.ok(ANDROID_HOME && /^emulator-\d+$/.test(ANDROID_SERIAL ?? ""), "set ANDROID_HOME and ANDROID_SERIAL to the test emulator");
assert.ok(IAMREAL_CARD_PROOF_BUILD && IAMREAL_SPARTAN_VERIFY, "set IAMREAL_CARD_PROOF_BUILD and IAMREAL_SPARTAN_VERIFY");
const adb = (args, options = {}) =>
  execFileSync(join(ANDROID_HOME, "platform-tools", "adb"), ["-s", ANDROID_SERIAL, ...args], { timeout: 120_000, ...options });
const app = "tw.iamreal.app.dev.fake";
const component = `${app}/tw.iamreal.app.fake.ProofRandomness`;
const fixtureFile = "files/proof-randomness.json";
const proofFile = "files/proof-randomness.proof";
const apk = fileURLToPath(new URL("../app/build/outputs/apk/fake/app-fake.apk", import.meta.url));

adb(["install", "-r", apk]);
adb(["shell", "run-as", app, "mkdir", "-p", "files"]);
try {
  for (const circuit of circuits) {
    const card = inputs.find((c) => c.circuit === circuit && c.scope_string.startsWith("iamreal-test:"));
    assert.ok(card, `no test-log case for ${circuit}`);
    const { public_inputs: fields } = spartanInputs.find((c) => c.crl === card.crl);
    const row = spec.split("\n").find((line) => line.startsWith(`| \`${circuit}\` |`));
    assert.ok(row, `no verification specification for ${circuit}`);
    const [, , , count, size, circuitId] = row.split("|").map((value) => value.trim().replaceAll("`", ""));
    assert.equal(fields.length, Number(count));
    const fixture = nativeProofFixture(circuit);
    fixture.root = fields.at(-5).slice(2);
    fixture.circuit_id = circuitId;
    fixture.index = JSON.stringify({ ...JSON.parse(fixture.index), root: fixture.root }) + "\n";
    adb(["shell", "-T", `run-as ${app} sh -c 'cat > ${fixtureFile}'`], { input: JSON.stringify(fixture) });
    const make = () => {
      // Starting a second session in the same process would advance even a
      // fixed-seed engine. Force-stop so each proof starts in a clean process.
      adb(["shell", "am", "force-stop", app]);
      adb(["shell", "run-as", app, "rm", "-f", proofFile]);
      const report = adb(["shell", "am", "instrument", "-w", "-r", component], { encoding: "utf8" });
      assert.match(report, /^INSTRUMENTATION_CODE: -1\s*$/m, report);
      const pid = report.match(/^INSTRUMENTATION_RESULT: pid=(\d+)\s*$/m)?.[1];
      assert.ok(pid, report);
      const proof = adb(["exec-out", "run-as", app, "cat", proofFile]);
      readCardProofInstance(proof);
      assert.equal(proof.length, Number(size));
      return { pid, proof };
    };
    const first = make();
    const second = make();
    assert.notEqual(first.pid, second.pid, "the app must run in a different process");
    assert.ok(!first.proof.equals(second.proof), "fresh processes produced identical proofs");
    adb(["shell", "am", "force-stop", app]);

    const publicInputs = Buffer.concat(fields.map((field) => Buffer.from(field.slice(2), "hex")));
    const header = Buffer.alloc(8);
    header.writeUInt32BE(Number(size), 0);
    header.writeUInt32BE(Number(count), 4);
    const verify = spawnSync(IAMREAL_SPARTAN_VERIFY, [
      join(IAMREAL_CARD_PROOF_BUILD, circuit.slice(-4), "verifying.key"), circuitId, size, count,
    ], {
      input: Buffer.concat([header, first.proof, publicInputs, header, second.proof, publicInputs]),
      encoding: "utf8",
      timeout: 120_000,
    });
    assert.ifError(verify.error);
    assert.equal(verify.status, 0, verify.stderr);
    assert.equal(verify.stdout, "ready\nvalid\nvalid\n");
    console.log(`ok     ${circuit} Android emulator: both distinct proofs passed spartan-verify`);
  }
} finally {
  adb(["shell", "run-as", app, "rm", "-f", fixtureFile, proofFile]);
}
