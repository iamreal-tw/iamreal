// The verifier in the Worker with the real keys, in the local workerd: the
// answers the proofs of spec/vectors/spartan-verify/ were made for, and what a submission gets when a key, the
// wasm or an object breaks. It takes the files of
// `scripts/verifier-modules.ts --test-entries`, which need the rebuilt keys, and
// so runs only where IAMREAL_WORKER_VERIFIER is set (test/check-worker-verifier.sh).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { CIRCUITS } from "iamreal-protocol/circuits.ts";
import type { VerifierCheck } from "../src/verifier-check-file.ts";
import { checkVerifierModules, readBuild } from "../scripts/deploy-build-checks.ts";
import { WORKER_DIR, WRANGLER, buildDeploy, uploadArgs, wranglerEnv } from "../scripts/deploy.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { type Submission, submit } from "./records.ts";

const vectors = new URL("../../spec/vectors/spartan-verify/", import.meta.url);
const read = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(name, vectors)));
const fields = (name: string): Uint8Array[] => {
  const bytes = read(name);
  return Array.from({ length: bytes.length / 32 }, (_, i) => bytes.slice(32 * i, 32 * i + 32));
};
const changed = (name: string, at: number): Uint8Array => {
  const bytes = read(name);
  bytes[at < 0 ? bytes.length + at : at]! ^= 1;
  return bytes;
};
/** The older circuit of each issuer, and the one a device proves with now. */
const G2 = "card_proof_rs2048";
const G3 = "card_proof_rs4096";
const G2V2 = "card_proof_rs2048_v2";
const G3V2 = "card_proof_rs4096_v2";

describe("the verifier in the Worker, with the real keys", { skip: !process.env.IAMREAL_WORKER_VERIFIER && "requires generated/verifier/ (scripts/verifier-modules.ts)" }, () => {
  let worker: TestWorker;
  const { seq: _, ...record } = JSON.parse(readFileSync(new URL("record.json", vectors), "utf8")) as Omit<Submission, "proof"> & { seq: number };
  const withProof = (proof: Uint8Array): Submission => ({ ...record, proof: Buffer.from(proof).toString("base64") });
  const random = "000102030405060708090a0b0c0d0e0f";
  /** The reasons in the lines `verifier_unavailable` of the log since the last call. */
  let seen = 0;
  const unavailable = (): string[] => {
    const lines = worker.logLines();
    const events = lines.slice(seen).filter((line) => line.includes("verifier_unavailable"));
    seen = lines.length;
    return events.flatMap((line) => [...line.matchAll(/"reason":\s*"([a-z_0-9]+)"/g)].map((m) => m[1]!));
  };

  before(async () => {
    const { issuers } = JSON.parse(readFileSync(new URL("../circuit-inputs.json", vectors), "utf8")) as {
      issuers: { issuer: "G2" | "G3"; modulus_bits: 2048 | 4096; modulus: string }[];
    };
    worker = await startWorker({
      verifierModules: true,
      issuers: issuers.map(({ issuer, modulus_bits, modulus }) => ({ name: issuer, bits: modulus_bits, modulus: modulus.slice(2) })),
    });
    await worker.setClock(new Date("2026-11-16T04:00:00Z"));
    const { crls } = JSON.parse(readFileSync(new URL("../revocation-tree.json", vectors), "utf8")) as { crls: { name: string; crl: string }[] };
    for (const [issuer, name] of [["G2", "g2-empty"], ["G3", "g3-leaf"]] as const) {
      worker.moica.serve(issuer, Buffer.from(crls.find((crl) => crl.name === name)!.crl, "hex"));
    }
    assert.equal((await worker.runSchedule()).outcome, "ok", worker.logLines().join("\n"));
  });
  after(() => worker?.close());

  const cases: [string, string, Uint8Array, Uint8Array[], boolean][] = [
    ["G2", G2, read("valid.proof"), fields("public-inputs.bin"), true],
    ["G2, another proof of the same", G2, read("independent.proof"), fields("public-inputs.bin"), true],
    ["G2, one bit changed", G2, read("changed-bit.proof"), fields("public-inputs.bin"), false],
    ["G2, the first bit changed", G2, changed("valid.proof", 0), fields("public-inputs.bin"), false],
    ["G2, other public inputs", G2, read("valid.proof"), fields("changed-input.bin"), false],
    ["G2, too short", G2, read("short.proof"), fields("public-inputs.bin"), false],
    ["G3", G3, read("g3-valid.proof"), fields("g3-public-inputs.bin"), true],
    ["G3, another proof of the same", G3, read("g3-independent.proof"), fields("g3-public-inputs.bin"), true],
    ["G3, the last bit changed", G3, changed("g3-valid.proof", -1), fields("g3-public-inputs.bin"), false],
    ["G3, the public inputs in another order", G3, read("g3-valid.proof"), fields("g3-public-inputs.bin").reverse(), false],
    ["a G2 proof as G3", G3, read("valid.proof"), fields("public-inputs.bin"), false],
    // The two circuits of an issuer have the same public inputs, and a proof of one is none of the other.
    ["G2, the newer circuit", G2V2, read("v2-valid.proof"), fields("public-inputs.bin"), true],
    ["G2, a proof of the older circuit as the newer", G2V2, read("valid.proof"), fields("public-inputs.bin"), false],
    ["G3, the newer circuit", G3V2, read("g3-v2-valid.proof"), fields("g3-public-inputs.bin"), true],
    ["G3, a proof of the older circuit as the newer", G3V2, read("g3-valid.proof"), fields("g3-public-inputs.bin"), false],
    ["G2, a proof of the newer circuit as the older", G2, read("v2-valid.proof"), fields("public-inputs.bin"), false],
    ["G3, a proof of the newer circuit as the older", G3, read("g3-v2-valid.proof"), fields("g3-public-inputs.bin"), false],
  ];

  test("the vectors have the verdicts they were made for", async () => {
    for (const [what, circuit, proof, inputs, valid] of cases) {
      const answer = await worker.verifyProof(circuit, proof, inputs);
      assert.equal(answer.valid, valid, what);
      assert.deepEqual(answer.attempts, [], what);
    }
  });

  test("proofs of older and newer circuits in turn each verify with their own key, though the isolate keeps one at a time", async () => {
    const valid = (circuit: string) => cases.find(([, name, , , verdict]) => name === circuit && verdict)!;
    for (const circuit of [G2, G2V2, G3, G3V2, G2]) {
      const [what, , proof, inputs] = valid(circuit);
      const answer = await worker.verifyProof(circuit, proof, inputs);
      assert.equal(answer.valid, true, what);
      assert.deepEqual(answer.attempts, [], what);
    }
    // The key of the last proof is still there.
    const [, , proof, inputs] = valid(G2);
    assert.deepEqual(await worker.verifyProof(G2, proof, inputs), { valid: true, attempts: [], cold: false });
  });

  test("a key with one bit changed, or one byte short, or that cannot be read, verifies nothing, and the next proof gets the right one", async () => {
    for (const [fault, reason] of [["key_bit", "key_rejected"], ["key_short", "key_rejected"], ["key_unreadable", "key_fault"]] as const) {
      await worker.setWorkerVerifierFaults(["drop_keys", fault, fault]);
      const answer = await worker.verifyProof(G2, read("valid.proof"), fields("public-inputs.bin"));
      assert.match(String(answer.valid), new RegExp(reason));
      assert.deepEqual(answer.attempts.map((a) => a.reason), [reason, reason]);
      assert.equal((await worker.verifyProof(G2, read("valid.proof"), fields("public-inputs.bin"))).valid, true);
    }
  });

  test("a wasm that aborts is not used again: another object verifies with a new one", async () => {
    await worker.setWorkerVerifierFaults(["drop_keys", "trap"]);
    const answer = await worker.verifyProof(G3, read("g3-valid.proof"), fields("g3-public-inputs.bin"));
    assert.equal(answer.valid, true);
    assert.deepEqual(answer.attempts, [{ instance: "g3-1", stage: "verify", reason: "wasm_trap" }]);
    assert.deepEqual((await worker.verifyProof(G3, changed("g3-valid.proof", 9), fields("g3-public-inputs.bin"))).valid, false);
  });

  test("an object made anew verifies, with the key its isolate still has", async () => {
    await worker.verifyProof(G2, read("valid.proof"), fields("public-inputs.bin"));
    await worker.evictWorkerVerifier("g2-1");
    const answer = await worker.verifyProof(G2, read("valid.proof"), fields("public-inputs.bin"));
    assert.deepEqual(answer, { valid: true, attempts: [], cold: false });
    await worker.setWorkerVerifierFaults(["object_reset"]);
    const reset = await worker.verifyProof(G2, read("valid.proof"), fields("public-inputs.bin"));
    assert.equal(reset.valid, true);
    assert.deepEqual(reset.attempts, [{ instance: "g2-1", stage: "verify", reason: "exceeded_memory" }]);
  });

  test("proofs of both issuers sent at once each get their own verdict", async () => {
    const answers = await Promise.all([0, 2, 6, 8].map(async (i) => {
      const [, circuit, proof, inputs, valid] = cases[i]!;
      return [(await worker.verifyProof(circuit, proof, inputs)).valid, valid] as const;
    }));
    for (const [got, valid] of answers) assert.equal(got, valid);
  });

  test("a submission without a verdict is a 500 that says nothing, counts once however many objects were asked, and writes no record", async () => {
    assert.equal(await worker.issueChallenge(random), record.challenge);
    unavailable();
    await worker.setSettings({ SUBMIT_TIMING: "1" });
    // Five submissions of a challenge are answered (src/proof-log.ts, `MAX_SUBMISSIONS`): the fifth is the one that verifies.
    for (const fault of ["trap", "key_bit", "key_unreadable"] as const) {
      await worker.setWorkerVerifierFaults(["drop_keys", fault, fault]);
      const answer = await submit(worker, withProof(read("valid.proof")));
      assert.equal(answer.status, 500);
      assert.doesNotMatch(JSON.stringify(answer.body), /trap|key|wasm|g2-/);
    }
    assert.deepEqual(unavailable(), ["wasm_trap", "wasm_trap", "key_rejected", "key_rejected", "key_fault", "key_fault"]);
    assert.deepEqual(await submit(worker, withProof(read("changed-bit.proof"))), { status: 400, body: { error: "proof" } });
    await worker.setWorkerVerifierFaults(["object_reset"]);
    const accepted = await submit(worker, withProof(read("valid.proof")));
    assert.equal(accepted.status, 201, JSON.stringify(accepted.body));
    assert.equal(accepted.body.seq, 1);
    assert.deepEqual(unavailable(), ["exceeded_memory"]);
    const timed = worker.logLines().filter((line) => line.includes('"event":"submit_timing"')).map((line) => JSON.parse(line) as Record<string, unknown> & { attempts: { isolate?: string }[] });
    assert.equal(timed.length, 5);
    const name = /^[0-9a-f]{8}$/;
    for (const line of timed) {
      assert.match(String(line["proof_log_isolate"]), name);
      for (const attempt of line.attempts) assert.match(String(attempt.isolate), name);
      assert.ok(Number(line["verifier_rtt_ms"]) > 0);
    }
    assert.equal(timed[3]!["cold"], true, "the first verdict after the keys were dropped had to load one");
    assert.deepEqual(timed.map((line) => name.test(String(line["verifier_isolate"]))), [false, false, false, true, true]);
  });

  test("a deployed version checks itself once, and the result is a public file", async () => {
    await worker.runVerifierSchedule();
    const file = async () => {
      const found = (await worker.files("verifier/")).find((f) => f.key === "verifier/check.json");
      return JSON.parse(new TextDecoder().decode(found!.bytes)) as VerifierCheck;
    };
    const check = await file();
    // Why a proof had no verdict is in the log, not in the file.
    assert.equal(check.passed, true, worker.logLines().find((line) => line.includes("verifier_check_failed")) ?? JSON.stringify(check));
    // Every row of the table, the older circuits too.
    assert.equal(check.proofs.length, 4);
    assert.deepEqual(check.proofs, Object.values(CIRCUITS).map(({ issuer }) => ({ issuer, valid: true, changed: false })));
    // It passed: the next minute asks nothing.
    await worker.setWorkerVerifierFaults(["object_reset"]);
    await worker.runVerifierSchedule();
    assert.deepEqual(await file(), check);
    assert.equal((await worker.verifyProof(G2, read("valid.proof"), fields("public-inputs.bin"))).attempts.length, 1, "the fault was still to come");
  });
});

test("the deploy build has the verifier's files, they verify, and the upload sends them", { skip: !process.env.IAMREAL_WORKER_VERIFIER && "requires generated/verifier/ (scripts/verifier-modules.ts)" }, async () => {
  mkdirSync(join(WORKER_DIR, "test-output"), { recursive: true });
  const dir = mkdtempSync(join(WORKER_DIR, "test-output", "deploy-verifier-"));
  try {
    const out = join(dir, "build");
    buildDeploy(out);
    await checkVerifierModules(out);
    const sent = join(dir, "sent");
    const r = spawnSync(WRANGLER, [...uploadArgs(join(out, "index.js")), "--dry-run", "--outdir", sent], { cwd: WORKER_DIR, encoding: "utf8", env: wranglerEnv(process.env) });
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    // How wrangler lists the modules it would upload.
    for (const name of Object.keys(readBuild(out).files)) assert.match(r.stdout, new RegExp(`-${name.replaceAll(".", "\\.")} .*\\b${name.endsWith(".wasm") ? "compiled-wasm" : "buffer"}\\b`), name);
    const key = readdirSync(out).find((name) => name.endsWith(".irvk.gz.bin"))!;
    const bytes = readFileSync(join(out, key));
    bytes[bytes.length >> 1]! ^= 1;
    writeFileSync(join(out, key), bytes);
    await assert.rejects(checkVerifierModules(out), "a key that is not the pinned one is found before the deploy");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
