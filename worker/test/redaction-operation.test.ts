import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { proofLogFileName } from "iamreal-protocol/record.ts";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "./access.ts";
import { WORKER_DIR } from "./build.ts";
import { startWorker } from "./harness.ts";
import { BAD_PROOF, wantError, cardState, freshProofLog, mustSubmit, newCard, publishCrl, sub, tw } from "./records.ts";

test("a maintainer redacts and restores exactly the confirmed records", async (t) => {
  const worker = await startWorker();
  t.after(() => worker.close());
  await freshProofLog(worker);
  await worker.setVerifier("stand-in");
  const today = tw("2026-11-16", "12:00:00");
  await worker.setClock(today);
  const root = await publishCrl(worker, { issuer: "G3", number: 1, thisUpdate: tw("2026-11-16", "05:00:00") });
  const card = newCard();
  const entries = [];
  for (const kind of ["first", "refresh"]) {
    const s = await sub(worker, card, root, "threads:alice");
    const { seq } = await mustSubmit(worker, s, "threads " + kind);
    entries.push({ seq, salt: s.accounts[0]!.salt });
  }
  const date = tw("2026-11-21", "00:00:10");
  await worker.setClock(date);
  await worker.proofLog.runAlarm();
  const key = await signingKey("redactions");
  await worker.setAccessCerts(certsOf(key));
  const origin = "https://" + ADMIN.host;
  const jwt = await accessJwt(key, maintainerClaims(date));
  const post = (path: string, fields: Record<string, string>) => worker.fetch(origin + "/admin/redactions/" + path, {
    method: "POST", headers: { "Cf-Access-Jwt-Assertion": jwt, Origin: origin, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ scoped_id: card, username: "alice", reason: "law", ...fields }).toString(),
  });
  const before = await worker.files("proof-log/");
  const verify = async () => {
    const out = mkdtempSync(join(WORKER_DIR, "test-output", "redacted-"));
    for (const f of await worker.files()) {
      mkdirSync(dirname(join(out, f.key)), { recursive: true });
      writeFileSync(join(out, f.key), f.bytes);
    }
    const cmd = spawnSync("go", ["test", "-count=1", "-tags", "iamrealtest", "-run", "^TestWorkerDirectory$", "./cmd/iamreal-verify"], {
      cwd: join(WORKER_DIR, ".."), env: { ...process.env, IAMREAL_WORKER_DIRECTORY: join(out, "proof-log") }, encoding: "utf8", timeout: 120000,
    });
    assert.equal(cmd.status, 0, cmd.stdout + cmd.stderr);
    const result = JSON.parse(readFileSync(join(out, "verify.json"), "utf8"));
    assert.equal(result.valid, true, JSON.stringify(result));
  };
  const preview = await post("preview", {});
  const html = await preview.text();
  assert.equal(preview.status, 200, html);
  for (const entry of entries) assert.match(html, new RegExp("第 " + entry.seq + " 筆"));
  const confirmation = /name="confirmation" value="([a-f0-9]{64})"/.exec(html)![1]!;
  const recordKey = "proof-log/" + proofLogFileName(0);
  await worker.proofLog.setBucketFault({ key: recordKey, how: "put fails" });
  const interrupted = await post("confirm", { confirmation });
  assert.equal(interrupted.status, 500);
  const audit = (await worker.files("proof-log/redactions.jsonl"))[0]!.bytes;
  assert.equal(new TextDecoder().decode(audit).trimEnd().split("\n").length, entries.length);
  assert.deepEqual((await worker.files(recordKey))[0]!.bytes, before.find(f => f.key === recordKey)!.bytes);
  await worker.proofLog.setBucketFault(null);
  await worker.proofLog.restart();
  await worker.proofLog.runAlarm();
  assert.deepEqual((await worker.files("proof-log/redactions.jsonl"))[0]!.bytes, audit);
  for (const file of await worker.files()) {
    if (file.key.startsWith("proof-log/") || file.key.startsWith("summary/")) assert.ok(!new TextDecoder().decode(file.bytes).includes('"alice"'), file.key);
    if (file.key.includes("/hashes/") || file.key.endsWith("/fingerprints.jsonl")) assert.deepEqual(file.bytes, before.find(f => f.key === file.key)!.bytes);
  }
  await verify();
  const hidden = await cardState(worker, card);
  await worker.proofLog.holdAlarm(true);
  assert.equal(await worker.proofLog.beginRebuild("after-redaction"), true);
  await worker.proofLog.runAlarm();
  assert.equal((await worker.proofLog.rebuildStatus())?.status, "swapped");
  assert.deepEqual(await cardState(worker, card), hidden);

  const currentRoot = await publishCrl(worker, { issuer: "G3", number: 2, thisUpdate: tw("2026-11-21", "00:00:00") });
  const withheld = await sub(worker, card, currentRoot, "threads:alice");
  await wantError(worker, { ...withheld, proof: BAD_PROOF }, 400, "proof");
  await wantError(worker, { ...await sub(worker, card, currentRoot, "threads:bob"), proof: BAD_PROOF }, 400, "proof");
  await wantError(worker, withheld, 400, "account_redacted");
  assert.deepEqual(await cardState(worker, card), hidden);
  const restored = await post("restore", { reason: "error", openings: JSON.stringify(entries) });
  assert.equal(restored.status, 200, await restored.text());
  for (const f of before) assert.deepEqual((await worker.files(f.key))[0]!.bytes, f.bytes, f.key);
  await verify();
  const again = await post("confirm", { confirmation });
  assert.equal(again.status, 200, await again.text());
  await worker.switchProofLog({ PROOF_LOG_KIND: "test", PROOF_LOG_OBJECT_NAME: "test-redacted-copy" });
  await worker.proofLog.holdAlarm(true);
  assert.equal(await worker.proofLog.beginRebuild("from-redacted-bucket"), true);
  await worker.proofLog.runAlarm();
  assert.equal((await worker.proofLog.rebuildStatus())?.status, "swapped");
  assert.deepEqual(await cardState(worker, card), hidden);
  await worker.runSchedule();
  const refill = await sub(worker, card, currentRoot, "threads:alice");
  const third = await mustSubmit(worker, refill, "threads switch");
  const beforeRefusal = await worker.files("proof-log/");
  const refused = await post("restore", { reason: "error", openings: JSON.stringify(entries) });
  const refusal = await refused.text();
  assert.equal(refused.status, 409, refusal);
  assert.match(refusal, new RegExp("第 " + third.seq + " 筆"));
  assert.deepEqual(await worker.files("proof-log/"), beforeRefusal);
});
