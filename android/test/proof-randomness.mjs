// After :app:assembleFake, run with ANDROID_HOME and ANDROID_SERIAL set.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { circuits, nativeProofFixture } from "../../web/test/fixtures/native-proof-randomness.mjs";
import { assertProofRandomness } from "../../web/test/fixtures/proof-randomness.mjs";

import { test } from "node:test";

await test("proof masks across Android launches", { skip: "Re-enable in #1319 when the circuit proves SHA-256 scoped IDs." }, async () => {
  const { ANDROID_HOME, ANDROID_SERIAL } = process.env;
  assert.ok(ANDROID_HOME && ANDROID_SERIAL, "set ANDROID_HOME and ANDROID_SERIAL to the test emulator");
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
      adb(["shell", "-T", `run-as ${app} sh -c 'cat > ${fixtureFile}'`], { input: JSON.stringify(nativeProofFixture(circuit)) });
      const make = () => {
        // Starting a second session in the same process would advance even a
        // fixed-seed engine. Force-stop so each proof starts in a clean process.
        adb(["shell", "am", "force-stop", app]);
        adb(["shell", "run-as", app, "rm", "-f", proofFile]);
        const report = adb(["shell", "am", "instrument", "-w", "-r", component], { encoding: "utf8" });
        assert.match(report, /^INSTRUMENTATION_CODE: -1\s*$/m, report);
        const pid = report.match(/^INSTRUMENTATION_RESULT: pid=(\d+)\s*$/m)?.[1];
        assert.ok(pid, report);
        return { pid, proof: adb(["exec-out", "run-as", app, "cat", proofFile]) };
      };
      const first = make();
      const second = make();
      assert.notEqual(first.pid, second.pid, "the app must run in a different process");
      assertProofRandomness(first.proof, second.proof);
      console.log(`ok     ${circuit} Android emulator: proof masks changed in fresh processes`);
    }
  } finally {
    adb(["shell", "run-as", app, "rm", "-f", fixtureFile, proofFile]);
  }
});
