// Replays the simulator's evidence against the real native verifier on Linux,
// then has Go independently verify the published records from that run.
// old-app is first-record for an app of an older commit against this back end
// (.github/workflows/checks-old-apps.yml): only its submissions and records,
// not the mask proofs or the memory counters, which are that app's own checks.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CIRCUITS, currentCircuit } from "iamreal-protocol/circuits.ts";
import { startNativeVerifier } from "../../worker/test/native-verifier.ts";
import type { IosProofLog, ProofFrame } from "../../worker/test/ios-proof-recording.ts";

const [evidence, count, mode] = process.argv.slice(2);
const trials = Number(count);
assert.ok(evidence && Number.isSafeInteger(trials) && trials > 0 && (mode === "first-record" || mode === "full" || mode === "old-app"),
  "usage: verify-ios-proofs.ts <artifact directory> <trial count> <first-record|full|old-app>");
const expectedKinds = mode === "full"
  ? ["first", "refresh", "refresh", "refresh", "switch", "first", "withdraw", "switch", "withdraw"]
  : ["first"];
const oldApp = mode === "old-app";
const repo = fileURLToPath(new URL("../..", import.meta.url));
const read = (directory: string, name: string): string => readFileSync(join(directory, name), "utf8");
// The app proves with the last row of each issuer.
const zero = currentCircuit("G3");
const zeroSize = CIRCUITS[zero].proofLength + 32 * CIRCUITS[zero].publicInputCount;

function framesIn(directory: string): ProofFrame[] {
  const flow = JSON.parse(read(directory, "submissions.json")) as IosProofLog;
  assert.deepEqual(flow.kinds, expectedKinds);
  assert.deepEqual(flow.submissions.map(row => row.status), [503, ...expectedKinds.map(() => 201)]);
  assert.equal(flow.submissionsSent, expectedKinds.length + 1, "the simulator sent all submissions, including the paused one");
  assert.equal(flow.submissions.length, flow.submissionsSent, "one frame per submission actually sent by the simulator");
  const frames: ProofFrame[] = [{ circuit: zero, body: Buffer.alloc(zeroSize).toString("base64"), expected: "invalid" }, ...flow.submissions];
  for (const frame of flow.submissions) assert.equal(frame.expected, "valid");
  if (oldApp) return frames;
  const masks = JSON.parse(read(directory, "masks.json")) as { proofsMade: number; frames: ProofFrame[] };
  assert.equal(masks.proofsMade, 4);
  assert.equal(masks.frames.length, masks.proofsMade, "all mask proofs arrived");
  assert.deepEqual(masks.frames.map(frame => frame.circuit), [currentCircuit("G2"), currentCircuit("G2"), zero, zero]);
  for (const frame of masks.frames) assert.equal(frame.expected, "valid");
  return [...frames, ...masks.frames];
}

function compressorPeak(directory: string): number {
  let peak: number | undefined;
  for (const line of read(directory, "runner-memory.jsonl").trim().split("\n")) {
    const sample = JSON.parse(line) as { kind: string; pageSizeBytes?: number; pages?: Record<string, number> };
    const pages = sample.pages?.["Pages occupied by compressor"];
    if (sample.kind === "vm_stat" && sample.pageSizeBytes && pages !== undefined) peak = Math.max(peak ?? 0, pages * sample.pageSizeBytes);
  }
  assert.ok(peak !== undefined, "the simulator runner recorded its compressor use");
  return Math.round(peak / 2 ** 20);
}

const scratch = mkdtempSync(join(tmpdir(), "iamreal-ios-audit-"));
try {
  const verify = join(scratch, "iamreal-verify");
  execFileSync("go", ["build", "-tags", "iamrealtest", "-o", verify, "./cmd/iamreal-verify"], { cwd: repo, stdio: "inherit" });
  const nativeVerifier = await startNativeVerifier(scratch);
  let failures = 0;
  try {
    for (let trial = 1; trial <= trials; trial++) {
      const dir = join(evidence, `ios-proof-${trial}`);
      try {
        if (!oldApp) console.log(`trial ${trial}: macOS compressor peak ${compressorPeak(dir)} MiB`);
        const frames = framesIn(dir);
        let wrong = 0;
        for (const [index, frame] of frames.entries()) {
          assert.ok(Object.hasOwn(CIRCUITS, frame.circuit));
          const row = CIRCUITS[frame.circuit];
          const bytes = Buffer.from(frame.body, "base64");
          assert.equal(bytes.toString("base64"), frame.body);
          assert.equal(bytes.length, row.proofLength + 32 * row.publicInputCount);
          const started = performance.now();
          try {
            const response = await fetch(`${nativeVerifier.origin}/verify/${row.verificationKeySha256}`, {
              method: "POST", body: bytes, redirect: "error", signal: AbortSignal.timeout(35_000),
            });
            const verdict = await response.text();
            const matches = response.status === 200 && verdict === `${frame.expected}\n`;
            console.log(`trial ${trial} proof ${index + 1}/${frames.length} ${row.issuer} expected=${frame.expected} HTTP=${response.status} elapsedMs=${(performance.now() - started).toFixed(2)} ${matches ? "matched" : "mismatch"}`);
            if (!matches) wrong++;
          } catch (error) {
            console.error(`trial ${trial} proof ${index + 1}/${frames.length} elapsedMs=${(performance.now() - started).toFixed(2)}`, error);
            wrong++;
          }
        }
        assert.equal(wrong, 0, "every native verdict matched");
        const go = spawnSync(verify, ["-spartan-verify", nativeVerifier.verifier, "-vk-dir", nativeVerifier.keys,
          "-proof-log", "test", "-json", "-test-issuers", join(dir, "issuers"), "-data", join(dir, "data")], { encoding: "utf8" });
        if (go.error) throw go.error;
        assert.equal(go.status, 0, go.stderr);
        const result = JSON.parse(go.stdout) as { valid: boolean; results: { valid: boolean; kinds: { platform: string; kind: string }[] }[] };
        assert.equal(result.valid, true);
        assert.deepEqual(result.results.map(record => record.valid ? record.kinds.map(kind => `${kind.platform}:${kind.kind}`).join("+") : "invalid"),
          expectedKinds.map(kind => `threads:${kind}`));
        console.log(`trial ${trial}: all ${frames.length} verdicts matched and Go verified ${result.results.length} published records`);
      } catch (error) {
        failures++;
        console.error(`trial ${trial}: verification failed`, error);
      }
    }
  } finally {
    await nativeVerifier.close();
  }
  assert.equal(failures, 0, "all simulator trials must pass Linux verification");
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
