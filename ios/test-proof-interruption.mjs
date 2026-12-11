// After building the simulator app: node ios/test-proof-interruption.mjs <simulator ID> [xctestrun]
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const [simulator, xctestrun] = process.argv.slice(2);
assert.match(simulator ?? "", /^[0-9a-f-]{36}$/i, "give an iOS simulator ID");
const ios = fileURLToPath(new URL(".", import.meta.url));
const output = resolve(ios, "../web/test-output");
mkdirSync(output, { recursive: true });
const directory = mkdtempSync(join(output, "proof-interruption-ios-"));
const build = xctestrun
  ? ["-xctestrun", resolve(xctestrun)]
  : ["-project", "IamrealApp.xcodeproj", "-scheme", "IamrealApp", "-derivedDataPath", "build"];
const options = {
  cwd: ios,
  env: { ...process.env, TEST_RUNNER_IAMREAL_INTERRUPTED_PROOF_TEST: directory },
  stdio: "inherit",
};
const test = (name) => [...build, "-destination", `id=${simulator}`, "-parallel-testing-enabled", "NO",
  `-only-testing:IamrealAppTests/CardProofTests/${name}`, "test-without-building"];
const noNotice = "testNoNoticeAfterACompletedOrConsumedProof";
let heldProcess;
try {
  execFileSync("xcodebuild", test("testTheMarkerIsGoneAtSuccessfulSubmission"), options);
  execFileSync("xcodebuild", test(noNotice), options);

  heldProcess = spawn("xcodebuild", test("testHoldProofForProcessTermination"), options);
  const exited = new Promise((done, reject) => {
    heldProcess.once("error", reject);
    heldProcess.once("exit", (code) => done(code));
  });
  const ready = join(directory, "held");
  const deadline = Date.now() + 120_000;
  while (!existsSync(ready) && heldProcess.exitCode === null && Date.now() < deadline) await delay(100);
  assert.ok(existsSync(ready) && heldProcess.exitCode === null, "the test host must be alive in the calculation");
  assert.equal(readFileSync(join(directory, "proof-calculation", "proof-in-progress"), "utf8"), "proving\n");
  execFileSync("xcrun", ["simctl", "terminate", simulator, "tw.iamreal.app.dev"], { stdio: "inherit" });
  assert.equal(await exited, 65, "XCTest must report the interrupted host as an expected failure");
  execFileSync("xcodebuild", test("testNoticeAfterAnInterruptedProcess"), options);
  execFileSync("xcodebuild", test(noNotice), options);
} finally {
  if (heldProcess?.exitCode === null) heldProcess.kill();
  rmSync(directory, { recursive: true, force: true });
}
