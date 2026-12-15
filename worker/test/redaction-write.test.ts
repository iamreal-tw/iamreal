import assert from "node:assert/strict";
import { test } from "node:test";
import { rewriteAccount } from "../src/redaction-write.ts";
import { accountCommitment } from "iamreal-protocol/declaration-code.ts";
import type { ProofLog } from "iamreal-protocol/scope.ts";
import { readRecordLine, recordHash } from "iamreal-protocol/record.ts";

import { filled, recordVectors } from "../../protocol/test/record-vectors.ts";

const forms: { proof_log: ProofLog; full: string; redacted: string; record_hash: string }[] = recordVectors.record_forms;
for (const form of forms) {
  test(`only the selected account changes spelling in the ${form.proof_log} record`, async () => {
    const full = filled(form.full);
    const hidden = filled(form.redacted);
    const record = readRecordLine(form.proof_log, full)!;
    const entry = record.accounts.find(a => a.platform === "threads")!;
    assert.ok("salt" in entry);
    const target = { scopeString: record.scopeString, scopedId: record.scopedId, platform: entry.platform, username: entry.username };
    const commitment = JSON.parse(hidden).accounts.find((a: { platform: string }) => a.platform === entry.platform).commitment;
    const redact = { seq: record.seq, commitment, action: "redact" as const };
    const restore = { ...redact, action: "restore" as const, salt: entry.salt };
    assert.equal(await rewriteAccount(form.proof_log, full, target, redact), hidden);
    assert.equal(await rewriteAccount(form.proof_log, hidden, target, redact), hidden);
    assert.equal(await rewriteAccount(form.proof_log, hidden, target, restore), full);
    assert.equal(await rewriteAccount(form.proof_log, full, target, restore), full);
    assert.equal(await recordHash(readRecordLine(form.proof_log, hidden)!), form.record_hash);
    await assert.rejects(rewriteAccount(form.proof_log, hidden, { ...target, username: "other" }, restore));
    await assert.rejects(rewriteAccount(form.proof_log, full, { ...target, scopedId: "" }, redact));
    await assert.rejects(rewriteAccount(form.proof_log, full, target, { ...redact, seq: 2 }));
  });
}

test("interleaved restorations of two platforms preserve the other opening and record hash", async () => {
  const form = forms.find(f => f.proof_log === "test")!;
  const full = filled(form.full);
  const record = readRecordLine("test", full)!;
  let line = full;
  for (const [index, action] of [[0, "redact"], [1, "redact"], [0, "restore"], [1, "restore"]] as const) {
    const account = record.accounts[index]!;
    assert.ok("salt" in account);
    const other = 1 - index;
    const before = readRecordLine("test", line)!.accounts[other];
    const target = { scopeString: record.scopeString, scopedId: record.scopedId, platform: account.platform, username: account.username };
    const edit = { seq: record.seq, commitment: await accountCommitment(account), action, salt: account.salt };
    line = await rewriteAccount("test", line, target, edit);
    const changed = readRecordLine("test", line)!;
    assert.deepEqual(changed.accounts[other], before);
    assert.equal(await recordHash(changed), form.record_hash);
  }
  assert.equal(line, full);
});

test("the history budget reserves every promised LF-terminated action before accepting a job", async () => {
  const { auditLine, fitsHistoryBudget, HISTORY_BYTE_LIMIT } = await import("../src/redaction-write.ts");
  const entries = [{ seq: 1, kind: "first" as const, commitment: "" }, { seq: 123, kind: "refresh" as const, commitment: "", deferred: true }];
  for (const action of ["redact", "restore"] as const) {
    const job = { action, date: "2026-11-21", target: { scopeString: "test", scopedId: "", username: "alice", platform: "threads" }, entries, previousCount: 0, previousDigest: "" };
    const promised = entries.map(entry => Buffer.byteLength(auditLine(job, entry) + "\n")).reduce((a, b) => a + b);
    const used = HISTORY_BYTE_LIMIT - promised - 100;
    assert.equal(fitsHistoryBudget(used, 100, job), true);
    assert.equal(fitsHistoryBudget(used, 101, job), false);
  }
});

test("a job appends its public lines once: a retry finds them written, and anything else written is refused", async () => {
  const { appendJob, auditLine } = await import("../src/redaction-write.ts");
  const { RedactionLog } = await import("iamreal-protocol/redactions.ts");
  const before = JSON.stringify({ date: "2026-11-20", action: "redact", seq: 3, platform: "threads", reason: "law", kind: "first" }) + "\n";
  const entries = [{ seq: 1, kind: "first" as const, commitment: "" }, { seq: 2, kind: "refresh" as const, commitment: "", deferred: true }];
  const job = { action: "redact" as const, date: "2026-11-21", target: { scopeString: "test", scopedId: "", username: "alice", platform: "threads" }, entries, previousCount: 1, previousDigest: new RedactionLog(before).prefixHash(1) };
  const written = auditLine(job, entries[0]!) + "\n";

  const fresh = new RedactionLog(before, [1]);
  assert.equal(appendJob(fresh, job), true);
  assert.equal(fresh.prefixHash(2), new RedactionLog(before + written).prefixHash(2));
  assert.equal(fresh.bytes, before.length + written.length);

  assert.equal(appendJob(new RedactionLog(before + written, [1]), job), false);
  assert.throws(() => appendJob(new RedactionLog(before + written.replace("first", "refresh"), [1]), job), /unexpected redaction history suffix/);
  assert.throws(() => appendJob(new RedactionLog(before.replace("seq\":3", "seq\":4"), [1]), job), /prefix changed/);
  assert.throws(() => appendJob(new RedactionLog(""), job), /prefix changed/);
  // A job whose every record is still unpublished writes nothing now.
  assert.equal(appendJob(new RedactionLog(before, [1]), { ...job, entries: [entries[1]!] }), false);
});
