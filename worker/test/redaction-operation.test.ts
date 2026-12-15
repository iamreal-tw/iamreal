import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { promisify } from "node:util";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { LINES_PER_FILE, hashListName, proofLogFileName } from "iamreal-protocol/record.ts";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "./access.ts";
import { WORKER_DIR } from "./build.ts";
import { startWorker } from "./harness.ts";
import { BAD_PROOF, wantError, cardState, freshProofLog, mustSubmit, newCard, publishCrl, sub, tw } from "./records.ts";

async function verifyDirectory(t: TestContext, worker: Awaited<ReturnType<typeof startWorker>>, expected?: { seqs: number[]; redacted: boolean }) {
  await t.test("Go verifies the redacted directory", async () => {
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
    if (expected) {
      assert.deepEqual(result.results.map((row: { seq: number }) => row.seq), expected.seqs);
      for (const row of result.results) {
        assert.equal(row.valid, true);
        assert.equal(row.kinds[0].redacted === true, expected.redacted);
      }
    }
    assert.equal(result.valid, true, JSON.stringify(result));
    assert.equal(readFileSync(join(out, "verify.code"), "utf8").trim(), "0", "Go must accept the entire directory");
  });
}

test("a maintainer redacts and restores exactly the confirmed records", async (t) => {
  const worker = await startWorker();
  t.after(() => worker.close());
  await freshProofLog(worker, { dailyLimit: "2" });
  await worker.setVerifier("stand-in");
  const today = tw("2026-11-16", "12:00:00");
  await worker.setClock(today);
  const root = await publishCrl(worker, { issuer: "G3", number: 1, thisUpdate: tw("2026-11-16", "05:00:00") });
  const card = newCard();
  const entries = [];
  for (const kind of ["first", "refresh"]) {
    const s = await sub(worker, card, root, "threads:alice");
    const { seq } = await mustSubmit(worker, s, "threads " + kind);
    entries.push({ seq, history: 1, salt: s.accounts[0]!.salt });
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
  const path = "/p/" + card.slice(0, 10);
  const publicPage = async () => (await worker.fetch(path)).text();
  const oldPage = await publicPage();
  const image = /card\.png\?v=[0-9a-f]+/.exec(oldPage);
  assert.ok(image);
  const lookup = "/threads/@alice";
  assert.ok((await (await worker.fetch(lookup)).text()).includes(path));
  const before = await worker.files("proof-log/");
  const preview = await post("preview", {});
  const html = await preview.text();
  assert.equal(preview.status, 200, html);
  const copy = readFileSync(join(WORKER_DIR, "../design/copy/admin.md"), "utf8");
  const template = copy.split("\n").find(line => line.includes("{seq}") && line.includes("{kind}"))!;
  for (const [i, entry] of entries.entries()) assert.ok(html.includes(template.replace("{seq}", String(entry.seq)).replace("{kind}", i === 0 ? "新宣告" : "再次過卡")));
  assert.ok(html.includes("<p>匿名編號：" + card + "</p>"));
  // Both records went into the public proof log at the publication of 2026-11-21.
  assert.ok(html.includes(`受影響的紀錄：共 ${entries.length} 筆，已公布 ${entries.length} 筆，待公布 0 筆。`), html);
  const confirmation = /name="confirmation" value="([a-f0-9]{64})"/.exec(html)![1]!;
  const stateKey = "proof-log/card-state/2026-11-21.jsonl";
  await worker.proofLog.holdAlarm(true);
  await worker.proofLog.setBucketFault({ key: stateKey, how: "put fails" });
  await worker.proofLog.beginRebuild("paused-output");
  await worker.proofLog.runAlarm();
  const waiting = await post("confirm", { confirmation });
  assert.equal(waiting.status, 409, await waiting.text());
  assert.equal((await post("restore", { reason: "error", openings: JSON.stringify(entries) })).status, 409);
  assert.deepEqual(await worker.files("proof-log/redactions.jsonl"), []);
  await worker.proofLog.setBucketFault(null);
  await worker.setClock(new Date(date.getTime() + 61_000));
  await worker.proofLog.runAlarm();
  const older = ["summary/2026-11-15.jsonl", "proof-log/card-state/2026-11-15.jsonl"];
  for (const key of older) await worker.putFile(key, "previous generation\n");
  const recordKey = "proof-log/" + proofLogFileName(0);
  await worker.proofLog.setBucketFault({ key: recordKey, how: "put fails" });
  const interrupted = await post("confirm", { confirmation });
  assert.equal(interrupted.status, 500);
  const audit = (await worker.files("proof-log/redactions.jsonl"))[0]!.bytes;
  assert.equal(new TextDecoder().decode(audit).trimEnd().split("\n").length, entries.length);
  assert.deepEqual((await worker.files(recordKey))[0]!.bytes, before.find(f => f.key === recordKey)!.bytes);
  await worker.proofLog.setBucketFault(null);
  await worker.proofLog.restart();
  const resumed = await post("confirm", { confirmation });
  assert.equal(resumed.status, 200, await resumed.text());
  for (const key of older) assert.equal(new TextDecoder().decode((await worker.files(key))[0]!.bytes), "previous generation\n");
  await worker.proofLog.runAlarm();
  assert.equal((await post("confirm", { confirmation })).status, 200);
  assert.equal((await post("confirm", { confirmation: "wrong" })).status, 409);
  assert.deepEqual((await worker.files("proof-log/redactions.jsonl"))[0]!.bytes, audit);
  for (const file of await worker.files()) {
    if (file.key.startsWith("proof-log/") || file.key.startsWith("summary/")) assert.ok(!new TextDecoder().decode(file.bytes).includes('"alice"'), file.key);
    if (file.key.includes("/hashes/") || file.key.endsWith("/fingerprints.jsonl")) assert.deepEqual(file.bytes, before.find(f => f.key === file.key)!.bytes);
  }
  await verifyDirectory(t, worker);
  const page = await worker.fetch("/api/v1/card-page", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ short_id: card.slice(0, 10) }) });
  const snapshot = await page.json() as { cards: { redacted_seq: number; switches_left: number; account: string | null }[] };
  assert.equal(snapshot.cards[0]!.switches_left, 5);
  assert.equal(snapshot.cards[0]!.redacted_seq, entries.at(-1)!.seq);
  assert.equal(snapshot.cards[0]!.account, null);
  const redactedPage = await publicPage();
  assert.ok(redactedPage.includes("這個帳號名稱已停止公開。"));
  assert.ok(!redactedPage.includes("alice"));
  assert.ok(!(await (await worker.fetch(lookup)).text()).includes(path));
  assert.equal((await worker.fetch(path + "/" + image[0], { redirect: "manual" })).status, 404);
  const hidden = await cardState(worker, card);
  async function publicSurfaces() {
    const read = async (response: Response) => ({ status: response.status, body: await response.text() });
    return [
      await read(await worker.fetch(lookup)),
      await read(await worker.fetch(path)),
      await read(await worker.fetch(path + "/" + image![0], { redirect: "manual" })),
      await read(await worker.fetch("/api/v1/card-page", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ short_id: card.slice(0, 10) }),
      })),
    ];
  }
  const beforeRebuild = await publicSurfaces();
  await worker.proofLog.holdAlarm(true);
  assert.equal(await worker.proofLog.beginRebuild("after-redaction"), true);
  await worker.proofLog.runAlarm();
  assert.equal((await worker.proofLog.rebuildStatus())?.status, "swapped");
  assert.deepEqual(await cardState(worker, card), hidden);
  assert.deepEqual(await publicSurfaces(), beforeRebuild);

  const currentRoot = await publishCrl(worker, { issuer: "G3", number: 2, thisUpdate: tw("2026-11-21", "00:00:00") });
  const withheld = await sub(worker, card, currentRoot, "threads:alice");
  await wantError(worker, { ...withheld, proof: BAD_PROOF }, 400, "proof");
  await wantError(worker, { ...await sub(worker, card, currentRoot, "threads:bob"), proof: BAD_PROOF }, 400, "proof");
  await wantError(worker, withheld, 400, "account_redacted");
  assert.deepEqual(await cardState(worker, card), hidden);
  for (const [openings, badSeq] of [
    [[{ ...entries[0]!, salt: entries[1]!.salt }, entries[1]!], entries[0]!.seq],
    [[entries[0]!, entries[0]!], entries[0]!.seq],
    [[...entries, { ...entries[0]!, seq: 991 }], 991],
    [[{ ...entries[0]!, seq: 991 }], 991],
  ] as const) {
    const invalid = await post("restore", { reason: "error", openings: JSON.stringify(openings) });
    const body = await invalid.text();
    assert.equal(invalid.status, 400, body);
    assert.ok(body.includes(`請核對第 ${badSeq} 筆的序號和隨機數。`));
    for (const entry of entries) assert.ok(!body.includes(entry.salt));
    assert.ok(!body.includes("alice"));
  }
  const auditKey = "proof-log/redactions.jsonl";
  const different = new TextDecoder().decode(audit).replace("2026-11-21", "2026-11-20");
  assert.equal(different.length, audit.length);
  await worker.putFile(auditKey, different);
  assert.equal((await post("restore", { reason: "error", openings: JSON.stringify(entries) })).status, 500);
  assert.equal(new TextDecoder().decode((await worker.files(auditKey))[0]!.bytes), different);
  await worker.putFile(auditKey, new TextDecoder().decode(audit));
  const missingDate = "summary/2026-11-22.jsonl";
  await worker.putFile(missingDate, "");
  const incomplete = await post("restore", { reason: "error", openings: JSON.stringify(entries) });
  assert.equal(incomplete.status, 500, "a date in this generation must have a published count");
  await worker.deleteFile(missingDate);
  // Run the operator's exact shell command through a local stand-in for Access.
  const gateway = createServer(async (request, reply) => {
    if (request.headers.cookie !== "CF_Authorization=test-session" ||
        request.headers.origin !== "http://" + request.headers.host ||
        request.url !== "/admin/redactions/restore") {
      reply.writeHead(403).end();
      return;
    }
    const chunks = [];
    for await (const bytes of request) chunks.push(bytes);
    const restored = await worker.fetch(origin + request.url, { method: "POST",
      headers: { Origin: origin, "Cf-Access-Jwt-Assertion": jwt, "Content-Type": "application/x-www-form-urlencoded" },
      body: Buffer.concat(chunks).toString(),
    });
    reply.writeHead(restored.status).end(await restored.text());
  });
  await new Promise<void>(resolve => gateway.listen(0, "127.0.0.1", resolve));
  t.after(() => gateway.close());
  const addr = gateway.address();
  assert.ok(addr && typeof addr === "object");
  const dir = mkdtempSync(join(WORKER_DIR, "test-output", "restore-playbook-"));
  writeFileSync(join(dir, "access.cookies"), "# Netscape HTTP Cookie File\n127.0.0.1\tFALSE\t/\tFALSE\t0\tCF_Authorization\ttest-session\n");
  writeFileSync(join(dir, "scoped-id.txt"), card);
  writeFileSync(join(dir, "username.txt"), "alice");
  writeFileSync(join(dir, "openings.json"), JSON.stringify(entries));
  const playbook = readFileSync(join(WORKER_DIR, "../docs/playbooks/restore-redacted-account.md"), "utf8");
  const command = /```sh\n([\s\S]*?)```/.exec(playbook)![1]!;
  const result = await promisify(execFile)("sh", ["-ec", command], { cwd: dir,
    env: { ...process.env, ADMIN_ORIGIN: "http://127.0.0.1:" + addr.port }, timeout: 20_000 });
  assert.match(result.stdout, /已恢復帳號名稱/);
  const restoredHistory = (await worker.files("proof-log/redactions.jsonl"))[0]!.bytes;
  const repeated = await post("restore", { reason: "error", openings: JSON.stringify(entries) });
  assert.equal(repeated.status, 200, await repeated.text());
  assert.deepEqual((await worker.files("proof-log/redactions.jsonl"))[0]!.bytes, restoredHistory);
  for (const f of before) assert.deepEqual((await worker.files(f.key))[0]!.bytes, f.bytes, f.key);
  await verifyDirectory(t, worker);
  const again = await post("confirm", { confirmation });
  assert.equal(again.status, 409, await again.text());
  const renewed = /name="confirmation" value="([a-f0-9]{64})"/.exec(await (await post("preview", {})).text())![1]!;
  const latestKey = "summary/latest.jsonl";
  const summary = new TextDecoder().decode((await worker.files(latestKey))[0]!.bytes);
  const unrelated = summary.replaceAll(card, newCard()).replaceAll('"alice"', '"bob"');
  assert.notEqual(unrelated, summary);
  await worker.putFile(latestKey, unrelated);
  await worker.proofLog.setBucketFault({ key: latestKey, how: "put fails" });
  const confirm = async () => {
    const result = await post("confirm", { confirmation: renewed });
    assert.equal(result.status, 200, await result.text());
  };
  await Promise.all([confirm(), confirm()]);
  assert.equal(new TextDecoder().decode((await worker.files(latestKey))[0]!.bytes), unrelated);
  await worker.proofLog.setBucketFault(null);
  const obsolete = await post("restore", { reason: "error", openings: JSON.stringify(entries) });
  assert.equal(obsolete.status, 409, await obsolete.text());
  await mustSubmit(worker, await sub(worker, newCard(), currentRoot, "threads:alice"), "threads first");
  await mustSubmit(worker, await sub(worker, card, currentRoot, "threads:bob"), "threads switch");
  const visible = await cardState(worker, card);
  assert.deepEqual((visible.platforms as Record<string, unknown>).threads,
    { current: "bob", last_declared: "bob", switch_count: 1 });
  await mustSubmit(worker, await sub(worker, card, currentRoot), "threads withdraw");
  await wantError(worker, await sub(worker, card, currentRoot, "threads:bob"), 400, "daily_limit");
  await worker.switchProofLog({ PROOF_LOG_KIND: "test", PROOF_LOG_OBJECT_NAME: "test-redacted-copy", TEST_DAILY_LIMIT: "2" });
  await worker.proofLog.holdAlarm(true);
  assert.equal(await worker.proofLog.beginRebuild("from-redacted-bucket"), true);
  await worker.proofLog.runAlarm();
  assert.equal((await worker.proofLog.rebuildStatus())?.status, "swapped");
  assert.deepEqual(await cardState(worker, card), hidden);
  await worker.runSchedule();
  const refill = await sub(worker, card, currentRoot, "threads:alice");
  const third = await mustSubmit(worker, refill, "threads switch");
  const beforeRefusal = await worker.files("proof-log/");
  const refused = await post("restore", { reason: "error", openings: JSON.stringify(entries.map(e => ({ ...e, history: 3 }))) });
  const refusal = await refused.text();
  assert.equal(refused.status, 409, refusal);
  assert.match(refusal, new RegExp("第 " + third.seq + " 筆"));
  assert.deepEqual(await worker.files("proof-log/"), beforeRefusal);
});

test("rollover publishes the matching prefix and a restarted job completes both shards and retained snapshots", { timeout: 180_000 }, async (t) => {
  const worker = await startWorker();
  t.after(() => worker.close());
  await freshProofLog(worker);
  await worker.proofLog.holdAlarm(true);
  await worker.setVerifier("stand-in");
  await worker.setClock(tw("2026-11-16", "12:00:00"));
  const root = await publishCrl(worker, { issuer: "G3", number: 1, thisUpdate: tw("2026-11-16", "05:00:00") });
  const card = newCard();
  await mustSubmit(worker, await sub(worker, card, root, "threads:alice"), "threads first");
  for (let remaining = LINES_PER_FILE - 1; remaining > 0; remaining -= 20) {
    const batch = [];
    for (let i = 0; i < Math.min(20, remaining); i++) batch.push(sub(worker, newCard(), root, "threads:bob"));
    await Promise.all((await Promise.all(batch)).map(s => mustSubmit(worker, s, "threads first")));
  }
  await mustSubmit(worker, await sub(worker, card, root, "threads:alice"), "threads refresh");
  const firstDate = tw("2026-11-21", "00:00:10");
  await worker.setClock(firstDate);
  await worker.proofLog.runAlarm();
  const key = await signingKey("rollover-redaction");
  await worker.setAccessCerts(certsOf(key));
  const origin = "https://" + ADMIN.host;
  const jwt = await accessJwt(key, maintainerClaims(firstDate));
  const post = (step: string, extra: Record<string, string> = {}) => worker.fetch(origin + "/admin/redactions/" + step, {
    method: "POST", headers: { "Cf-Access-Jwt-Assertion": jwt, Origin: origin, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ reason: "law", username: "alice", scoped_id: card, ...extra }).toString(),
  });
  const html = await (await post("preview")).text();
  const confirmation = /name="confirmation" value="([a-f0-9]{64})"/.exec(html)![1]!;
  const full = "proof-log/" + proofLogFileName(0);
  const partial = "proof-log/" + proofLogFileName(LINES_PER_FILE);
  await worker.proofLog.setBucketFault({ key: full, how: "put fails" });
  assert.equal((await post("confirm", { confirmation })).status, 500);
  const audit = (await worker.files("proof-log/redactions.jsonl"))[0]!.bytes;
  const latest = async () => JSON.parse(new TextDecoder().decode((await worker.files("proof-log/fingerprints.jsonl"))[0]!.bytes).trimEnd().split("\n").at(-1)!);
  await worker.setClock(tw("2026-11-22", "00:00:10"));
  await worker.proofLog.runAlarm();
  assert.equal((await latest()).date, "2026-11-22");
  assert.equal((await latest()).redactions, 0);
  for (const failure of [partial, "summary/2026-11-21.jsonl", "summary/latest.jsonl", "proof-log/card-state/2026-11-21.jsonl"]) {
    await worker.proofLog.restart();
    await worker.proofLog.setBucketFault({ key: failure, how: "put fails" });
    await worker.proofLog.runAlarm();
    assert.deepEqual((await worker.files("proof-log/redactions.jsonl"))[0]!.bytes, audit);
  }
  await worker.proofLog.setBucketFault(null);
  await worker.proofLog.runAlarm();
  const hidden = await cardState(worker, card);
  for (const f of await worker.files()) {
    if (f.key.startsWith("summary/") || f.key.startsWith("proof-log/")) {
      assert.ok(!new TextDecoder().decode(f.bytes).includes('"alice"'), f.key);
    }
  }
  for (const source of ["original", "empty"]) {
    if (source === "empty") await worker.switchProofLog({ PROOF_LOG_KIND: "test", PROOF_LOG_OBJECT_NAME: "test-after-both-shards" });
    await worker.proofLog.holdAlarm(true);
    assert.equal(await worker.proofLog.beginRebuild(source), true);
    await worker.proofLog.runAlarm();
    await worker.proofLog.runAlarm();
    assert.equal((await worker.proofLog.rebuildStatus())?.status, "swapped");
    assert.deepEqual(await cardState(worker, card), hidden);
  }
});

for (const scenario of ["restore", "mixed", "loss"] as const) test("unpublished redaction at rollover: " + scenario, async t => {
  const worker = await startWorker();
  t.after(() => worker.close());
  await freshProofLog(worker);
  await worker.proofLog.holdAlarm(true);
  await worker.setVerifier("stand-in");
  const today = tw("2026-11-16", "12:00:00");
  await worker.setClock(today);
  let root = await publishCrl(worker, { issuer: "G3", number: 1, thisUpdate: tw("2026-11-16", "05:00:00") });
  const card = newCard();
  let first = 0;
  let firstSalt = "";
  if (scenario !== "restore") {
    const firstSubmission = await sub(worker, scenario === "mixed" ? card : newCard(), root, "threads:alice");
    firstSalt = firstSubmission.accounts[0]!.salt;
    first = (await mustSubmit(worker, firstSubmission, "threads first")).seq;
    await worker.setClock(tw("2027-01-01", "00:00:10"));
    await worker.proofLog.runAlarm();
    root = await publishCrl(worker, { issuer: "G3", number: 2, thisUpdate: tw("2027-01-01", "00:00:00") });
  }
  const submission = await sub(worker, card, root, "threads:alice");
  const { seq } = await mustSubmit(worker, submission, scenario === "mixed" ? "threads refresh" : "threads first");
  const key = await signingKey("pending-redaction");
  await worker.setAccessCerts(certsOf(key));
  const jwt = await accessJwt(key, maintainerClaims(scenario === "restore" ? today : tw("2027-01-01", "00:00:10")));
  const origin = "https://" + ADMIN.host;
  const post = (step: string, extra: Record<string, string>) => worker.fetch(origin + "/admin/redactions/" + step, {
    method: "POST", headers: { Origin: origin, "Cf-Access-Jwt-Assertion": jwt, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ scoped_id: card, username: "alice", reason: "law", ...extra }).toString(),
  });
  const preview = await post("preview", {});
  const confirmation = /name="confirmation" value="([a-f0-9]{64})"/.exec(await preview.text())![1]!;
  if (scenario === "mixed") {
    const shard = "proof-log/" + proofLogFileName(0);
    await worker.proofLog.setBucketFault({ key: "proof-log/redactions.jsonl", how: "put fails" });
    assert.equal((await post("confirm", { confirmation })).status, 500);
    await worker.setClock(tw("2027-01-02", "00:00:10"));
    await worker.proofLog.runAlarm();
    assert.equal(new TextDecoder().decode((await worker.files(shard))[0]!.bytes).trimEnd().split("\n").length, 1);
    await worker.proofLog.setBucketFault(null);
  }
  const oldKeys = ["summary/2026-11-15.jsonl", "proof-log/card-state/2026-11-15.jsonl"];
  if (scenario === "restore") for (const key of oldKeys) await worker.putFile(key, "previous generation\n");
  const confirmed = await post("confirm", { confirmation });
  const resultPage = await confirmed.text();
  assert.equal(confirmed.status, 200, resultPage);
  if (scenario === "restore") {
    const template = readFileSync(join(WORKER_DIR, "../design/copy/admin.md"), "utf8").split("\n").find(line => line.includes("{skipped}"))!;
    assert.ok(resultPage.includes(template.replace("{skipped}", String(oldKeys.length))));
    for (const key of oldKeys) assert.equal(new TextDecoder().decode((await worker.files(key))[0]!.bytes), "previous generation\n");
  }
  const auditRows = async () => new TextDecoder().decode((await worker.files("proof-log/redactions.jsonl"))[0]?.bytes).trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
  assert.deepEqual((await auditRows()).map(r => r.seq), scenario === "mixed" ? [first] : []);
  const page = await (await worker.fetch("/p/" + card.slice(0, 10))).text();
  assert.ok(page.includes("這個帳號名稱已停止公開。"));
  assert.ok(!page.includes("alice"));
  if (scenario === "loss") {
    await worker.switchProofLog({ PROOF_LOG_KIND: "test", PROOF_LOG_OBJECT_NAME: "test-lost-before-publication" });
    await worker.proofLog.holdAlarm(true);
    assert.equal(await worker.proofLog.beginRebuild("lost"), true);
    await worker.proofLog.runAlarm();
    assert.equal((await worker.proofLog.rebuildStatus())?.status, "swapped");
    await worker.runSchedule();
    const replacement = await mustSubmit(worker, await sub(worker, newCard(), root, "threads:bob"), "threads first");
    assert.equal(replacement.seq, seq);
  } else if (scenario === "restore") {
    const restored = await post("restore", { reason: "error", openings: JSON.stringify([{ seq, history: 1, salt: submission.accounts[0]!.salt }]) });
    assert.equal(restored.status, 200, await restored.text());
    assert.deepEqual(await worker.files("proof-log/redactions.jsonl"), []);
  }
  await worker.setClock(tw(scenario === "restore" ? "2026-11-22" : "2027-01-03", "00:00:10"));
  if (scenario === "mixed") {
    await worker.proofLog.setBucketFault({ key: "proof-log/" + proofLogFileName(0), how: "put fails" });
    await worker.proofLog.runAlarm();
    await worker.proofLog.restart();
    await worker.proofLog.setBucketFault(null);
    await worker.setClock(tw("2027-01-03", "00:02:00"));
  }
  await worker.proofLog.runAlarm();
  if (scenario !== "restore") {
    assert.deepEqual((await auditRows()).map(r => [r.seq, r.action]), scenario === "loss" ? [] : [[first, "redact"], [seq, "redact"]]);
    const line = JSON.parse(new TextDecoder().decode((await worker.files("proof-log/" + proofLogFileName(0)))[0]!.bytes).trim().split("\n").at(-1)!);
    assert.equal(line.seq, seq);
    if (scenario === "mixed") assert.ok(line.accounts[0].commitment);
    else assert.equal(line.accounts[0].username, "bob");
    if (scenario === "loss") await verifyDirectory(t, worker);
    if (scenario === "mixed") {
      // A dated PUT succeeds while the replacement of latest fails.
      const earlier = new TextDecoder().decode((await worker.files("summary/2027-01-01.jsonl"))[0]!.bytes);
      assert.equal(JSON.parse(earlier).last_card_proof, "2026-11-16");
      await worker.proofLog.setBucketFault({ key: "summary/latest.jsonl", how: "put fails" });
      await worker.setClock(tw("2027-01-04", "00:01:00"));
      await worker.proofLog.runAlarm();
      const fingerprints = new TextDecoder().decode((await worker.files("proof-log/fingerprints.jsonl"))[0]!.bytes);
      const fixed = JSON.parse(fingerprints.trimEnd().split("\n").at(-1)!);
      assert.deepEqual([fixed.count, fixed.redactions], [seq, 2]);
      await verifyDirectory(t, worker, { seqs: [first, seq], redacted: true });
      const dated = (await worker.files("summary/2027-01-04.jsonl"))[0];
      assert.ok(dated, worker.logLines().filter(l => l.includes("event")).slice(-10).join("\n"));
      assert.equal(JSON.parse(new TextDecoder().decode(dated.bytes)).last_card_proof, "2027-01-01");
      assert.equal(new TextDecoder().decode((await worker.files("summary/latest.jsonl"))[0]!.bytes), earlier);
      await worker.proofLog.setBucketFault(null);
      // The latest file is retained independently of any dated objects.
      for (const { key } of await worker.files("summary/")) {
        if (key !== "summary/latest.jsonl") await worker.deleteFile(key);
      }
      const openings = [{ seq: first, salt: firstSalt, history: 1 }, { seq, salt: submission.accounts[0]!.salt, history: 1 }];
      const restored = await post("restore", { reason: "error", openings: JSON.stringify(openings) });
      assert.equal(restored.status, 200, await restored.text());
      const latest = new TextDecoder().decode((await worker.files("summary/latest.jsonl"))[0]!.bytes);
      assert.equal(latest, earlier.replace('"username":null', '"username":"alice"'));
      await verifyDirectory(t, worker, { seqs: [first, seq], redacted: false });
    }
    return;
  }
  const [audit] = await worker.files("proof-log/redactions.jsonl");
  assert.ok(audit, worker.logLines().filter(line => line.includes("event")).slice(-12).join("\n"));
  assert.deepEqual(new TextDecoder().decode(audit.bytes).trimEnd().split("\n").map(line => JSON.parse(line)), [
    { date: "2026-11-16", action: "redact", seq, platform: "threads", reason: "law", kind: "first" },
    { date: "2026-11-16", action: "restore", seq, platform: "threads", reason: "error" },
  ]);
  const [shard] = await worker.files("proof-log/" + proofLogFileName(0));
  assert.ok(new TextDecoder().decode(shard!.bytes).includes('"alice"'));
  await verifyDirectory(t, worker);
});

for (const key of [proofLogFileName(0), hashListName(0), "card-state/2026-11-21.jsonl", "fingerprints.jsonl"]) {
  for (const nextDay of [false, true]) test(`redaction after interrupted publication at ${key}, next day ${nextDay}`, async t => {
    const worker = await startWorker();
    t.after(() => worker.close());
    await freshProofLog(worker);
    await worker.proofLog.holdAlarm(true);
    await worker.setVerifier("stand-in");
    await worker.setClock(tw("2026-11-16", "12:00:00"));
    const root = await publishCrl(worker, { issuer: "G3", number: 1, thisUpdate: tw("2026-11-16", "05:00:00") });
    const card = newCard();
    const submission = await sub(worker, card, root, "threads:alice");
    const { seq } = await mustSubmit(worker, submission, "threads first");
    const date = tw("2026-11-21", "23:59:00");
    await worker.setClock(date);
    const signing = await signingKey("publication-redaction");
    await worker.setAccessCerts(certsOf(signing));
    const origin = "https://" + ADMIN.host;
    const jwt = await accessJwt(signing, maintainerClaims(date));
    const post = (step: string, confirmation = "", fields: Record<string, string> = {}) => worker.fetch(origin + "/admin/redactions/" + step, {
      method: "POST", headers: { Origin: origin, "Cf-Access-Jwt-Assertion": jwt, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ scoped_id: card, username: "alice", reason: "law", confirmation, ...fields }).toString(),
    });
    const confirmation = /name="confirmation" value="([a-f0-9]{64})"/.exec(await (await post("preview")).text())![1]!;
    await worker.proofLog.setBucketFault({ key: "proof-log/" + key, how: "put loses its answer" });
    await worker.proofLog.runAlarm();
    const originals = await worker.files("proof-log/");
    assert.ok(originals.some(f => f.key === "proof-log/" + key));
    await worker.proofLog.restart();
    if (key !== "fingerprints.jsonl") {
      await worker.proofLog.setBucketFault({ key: "proof-log/" + key, how: "get fails" });
      assert.equal((await post("confirm", confirmation)).status, 409);
    }
    if (nextDay) await worker.setClock(tw("2026-11-22", "00:01:00"));
    await worker.proofLog.setBucketFault(null);
    const response = await post("confirm", confirmation);
    assert.equal(response.status, 200, await response.text());
    const fingerprint = (await worker.files("proof-log/fingerprints.jsonl"))[0]!;
    const dates = new TextDecoder().decode(fingerprint.bytes).trimEnd().split("\n").map(line => JSON.parse(line).date);
    const expected = nextDay && key !== "fingerprints.jsonl" ? ["2026-11-22"] : ["2026-11-21"];
    if (nextDay && key === "fingerprints.jsonl") expected.push("2026-11-22");
    assert.deepEqual(dates, expected);
    for (const { key } of originals) {
      const [file] = await worker.files(key);
      assert.ok(file);
      assert.ok(!new TextDecoder().decode(file.bytes).includes('"alice"'), key);
    }
    const restored = await post("restore", "", {
      reason: "error", openings: JSON.stringify([{ seq, history: 1, salt: submission.accounts[0]!.salt }]),
    });
    assert.equal(restored.status, 200, await restored.text());
    for (const original of originals.filter(file => file.key.startsWith("proof-log/card-state/"))) {
      assert.ok(new TextDecoder().decode(original.bytes).includes('"alice"'));
      assert.deepEqual((await worker.files(original.key))[0]!.bytes, original.bytes);
    }
  });
}

test("three actions survive an object rebuild and delayed first publication", async t => {
  const worker = await startWorker();
  t.after(() => worker.close());
  await freshProofLog(worker);
  await worker.proofLog.holdAlarm(true);
  await worker.setVerifier("stand-in");
  const today = tw("2026-11-16", "12:00:00");
  await worker.setClock(today);
  const root = await publishCrl(worker, { issuer: "G3", number: 1, thisUpdate: tw("2026-11-16", "05:00:00") });
  const card = newCard();
  const submission = await sub(worker, card, root, "threads:alice");
  const { seq } = await mustSubmit(worker, submission, "threads first");
  const key = await signingKey("deferred-three-actions");
  await worker.setAccessCerts(certsOf(key));
  let jwt = await accessJwt(key, maintainerClaims(today));
  const origin = "https://" + ADMIN.host;
  const post = async (step: string, extra: Record<string, string> = {}) => {
    const response = await worker.fetch(origin + "/admin/redactions/" + step, {
      method: "POST",
      headers: { Origin: origin, "Cf-Access-Jwt-Assertion": jwt, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ scoped_id: card, username: "alice", reason: "law", ...extra }).toString(),
    });
    const body = await response.text();
    assert.equal(response.status, 200, body);
    return body;
  };
  const redact = async () => {
    const preview = await post("preview");
    // The record is not yet published: its redaction lines wait for it.
    assert.ok(preview.includes("受影響的紀錄：共 1 筆，已公布 0 筆，待公布 1 筆。"), preview);
    assert.ok(preview.includes("待公布</span>"));
    const match = /name="confirmation" value="([a-f0-9]{64})"/.exec(preview);
    assert.ok(match);
    await post("confirm", { confirmation: match[1]! });
  };
  await redact();
  await post("restore", { reason: "error", openings: JSON.stringify([{ seq, history: 1, salt: submission.accounts[0]!.salt }]) });
  await redact();
  const auditKey = "proof-log/redactions.jsonl";
  assert.deepEqual(await worker.files(auditKey), []);
  assert.equal(await worker.proofLog.beginRebuild("before-first-publication"), true);
  await worker.proofLog.runAlarm();
  assert.equal((await worker.proofLog.rebuildStatus())?.status, "swapped");
  assert.deepEqual(await worker.files(auditKey), []);
  await worker.setClock(tw("2026-11-22", "00:00:10"));
  await worker.proofLog.runAlarm();
  const [audit] = await worker.files(auditKey);
  assert.ok(audit);
  const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
  assert.deepEqual(text(audit.bytes).trimEnd().split("\n").map(line => JSON.parse(line)), [
    { date: "2026-11-16", action: "redact", seq, platform: "threads", reason: "law", kind: "first" },
    { date: "2026-11-16", action: "restore", seq, platform: "threads", reason: "error" },
    { date: "2026-11-16", action: "redact", seq, platform: "threads", reason: "law", kind: "first" },
  ]);
  const [shard] = await worker.files("proof-log/" + proofLogFileName(0));
  assert.ok(JSON.parse(text(shard!.bytes)).accounts[0].commitment);
  const [file] = await worker.files("proof-log/fingerprints.jsonl");
  const last = JSON.parse(text(file!.bytes).trim().split("\n").at(-1)!);
  assert.equal(last.redactions, 3);
  assert.equal(last.redactions_hash, createHash("sha256").update(audit.bytes).digest("hex"));
  await verifyDirectory(t, worker, { seqs: [seq], redacted: true });
  jwt = await accessJwt(key, maintainerClaims(tw("2026-11-22", "00:00:10")));
  await post("restore", { reason: "error", openings: JSON.stringify([{ seq, history: 3, salt: submission.accounts[0]!.salt }]) });
  await verifyDirectory(t, worker, { seqs: [seq], redacted: false });
  const newRoot = await publishCrl(worker, { issuer: "G3", number: 2, thisUpdate: tw("2026-11-22", "00:00:00") });
  const again = await mustSubmit(worker, await sub(worker, card, newRoot, "threads:alice"), "threads refresh");
  assert.equal(again.seq, seq + 1);
});

for (const scenario of [
  { fault: "put fails", earlier: false },
  { fault: "put loses its answer", earlier: false },
  { fault: "put fails", earlier: true },
] as const) test(`fingerprint date after ${scenario.fault}, earlier prefix ${scenario.earlier}`, async t => {
  const worker = await startWorker();
  t.after(() => worker.close());
  await freshProofLog(worker);
  await worker.setVerifier("stand-in");
  const date = tw("2026-11-16", "12:00:00");
  await worker.setClock(date);
  await worker.proofLog.holdAlarm(true);
  const root = await publishCrl(worker, { issuer: "G3", number: 1, thisUpdate: date });
  const card = newCard();
  const { seq } = await mustSubmit(worker, await sub(worker, card, root, "threads:alice"), "threads first");
  const signing = await signingKey("fingerprint-date");
  await worker.setAccessCerts(certsOf(signing));
  const origin = "https://" + ADMIN.host;
  const jwt = await accessJwt(signing, maintainerClaims(date));
  const post = (step: string, confirmation = "") => worker.fetch(origin + "/admin/redactions/" + step, {
    method: "POST", headers: { Origin: origin, "Cf-Access-Jwt-Assertion": jwt, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ scoped_id: card, username: "alice", reason: "law", confirmation }).toString(),
  });
  const preview = await (await post("preview")).text();
  const confirmation = /name="confirmation" value="([a-f0-9]{64})"/.exec(preview)![1]!;
  const response = await post("confirm", confirmation);
  assert.equal(response.status, 200, await response.text());

  const key = "proof-log/fingerprints.jsonl";
  async function lines() {
    const [file] = await worker.files(key);
    return file ? new TextDecoder().decode(file.bytes).trimEnd().split("\n") : [];
  }
  if (scenario.earlier) {
    await worker.setClock(tw("2026-11-20", "12:00:00"));
    await worker.proofLog.runAlarm();
  }
  const prefix = await lines();
  const earlierDates = scenario.earlier ? ["2026-11-20"] : [];
  assert.deepEqual(prefix.map(line => JSON.parse(line).date), earlierDates);

  await worker.setClock(tw("2026-11-21", "23:59:00"));
  await worker.proofLog.setBucketFault({ key, how: scenario.fault });
  await worker.proofLog.runAlarm();
  const before = await lines();
  const dates = scenario.fault === "put fails" ? earlierDates : [...earlierDates, "2026-11-21"];
  assert.deepEqual(before.map(line => JSON.parse(line).date), dates);
  assert.deepEqual(before.slice(0, prefix.length), prefix);

  await worker.proofLog.restart();
  await worker.setClock(tw("2026-11-22", "00:01:00"));
  await worker.proofLog.setBucketFault(null);
  await worker.proofLog.runAlarm();
  const after = await lines();
  assert.deepEqual(after.map(line => JSON.parse(line).date), [...dates, "2026-11-22"]);
  assert.deepEqual(after.slice(0, before.length), before);
  const [audit] = await worker.files("proof-log/redactions.jsonl");
  const digest = createHash("sha256").update(audit!.bytes).digest("hex");
  for (const line of after.map(line => JSON.parse(line))) {
    assert.equal(line.redactions, 1);
    assert.equal(line.redactions_hash, digest);
  }
  await verifyDirectory(t, worker, { seqs: [seq], redacted: true });
});

test("past the limit of log files a rollover may read, it publishes with the prefix it had and the next one fixes it (#1296)", async (t) => {
  const worker = await startWorker();
  t.after(() => worker.close());
  await freshProofLog(worker);
  await worker.proofLog.holdAlarm(true);
  await worker.setVerifier("stand-in");
  await worker.setClock(tw("2026-11-16", "12:00:00"));
  const root = await publishCrl(worker, { issuer: "G3", number: 1, thisUpdate: tw("2026-11-16", "05:00:00") });
  const card = newCard();
  await mustSubmit(worker, await sub(worker, card, root, "threads:alice"), "threads first");
  const date = tw("2026-11-21", "00:00:10");
  await worker.setClock(date);
  await worker.proofLog.runAlarm();
  const key = await signingKey("rollover-limit");
  await worker.setAccessCerts(certsOf(key));
  const origin = "https://" + ADMIN.host;
  const jwt = await accessJwt(key, maintainerClaims(date));
  const post = (step: string, extra: Record<string, string> = {}) => worker.fetch(origin + "/admin/redactions/" + step, {
    method: "POST", headers: { "Cf-Access-Jwt-Assertion": jwt, Origin: origin, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ reason: "law", username: "alice", scoped_id: card, ...extra }).toString(),
  });
  const confirmation = /name="confirmation" value="([a-f0-9]{64})"/.exec(await (await post("preview")).text())![1]!;
  assert.equal((await post("confirm", { confirmation })).status, 200);
  const latest = async () => JSON.parse(new TextDecoder().decode((await worker.files("proof-log/fingerprints.jsonl"))[0]!.bytes).trimEnd().split("\n").at(-1)!);
  await worker.proofLog.setShardReads(0);
  await worker.setClock(tw("2026-11-22", "00:00:10"));
  await worker.proofLog.runAlarm();
  assert.deepEqual([(await latest()).date, (await latest()).redactions], ["2026-11-22", 0]);
  await worker.proofLog.setShardReads(null);
  await worker.setClock(tw("2026-11-23", "00:00:10"));
  await worker.proofLog.runAlarm();
  assert.deepEqual([(await latest()).date, (await latest()).redactions], ["2026-11-23", 1]);
});
