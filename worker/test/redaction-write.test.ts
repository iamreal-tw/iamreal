import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { rewriteAccount } from "../src/redaction-write.ts";
import { accountCommitment } from "iamreal-protocol/declaration-code.ts";
import type { ProofLog } from "iamreal-protocol/scope.ts";
import { readRecordLine, recordHash } from "iamreal-protocol/record.ts";

const vectors = (name: string) => JSON.parse(readFileSync(new URL(`../../spec/vectors/${name}.json`, import.meta.url), "utf8"));
const g3 = vectors("record-circom").records.find((r: { issuer: string }) => r.issuer === "G3");
const proof = Buffer.alloc(g3.proof_length).toString("base64");
function v2Line(template: string): string {
  const fields = JSON.parse(template);
  return template.replace(fields.scoped_id, g3.scoped_id).replace(fields.circuit, g3.circuit).replace("@PROOF1@", proof);
}
const forms: { proof_log: ProofLog; full: string; redacted: string; record_hash: string }[] = vectors("redactions").record_forms;
for (const form of forms) {
  test(`only the selected account changes spelling in the ${form.proof_log} record`, async () => {
    const full = v2Line(form.full);
    const hidden = v2Line(form.redacted);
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
    assert.equal(await recordHash(readRecordLine(form.proof_log, hidden)!), await recordHash(record));
    await assert.rejects(rewriteAccount(form.proof_log, hidden, { ...target, username: "other" }, restore));
    await assert.rejects(rewriteAccount(form.proof_log, full, { ...target, scopedId: "" }, redact));
    await assert.rejects(rewriteAccount(form.proof_log, full, target, { ...redact, seq: 2 }));
  });
}

test("interleaved restorations of two platforms preserve the other opening and record hash", async () => {
  const form = forms.find(f => f.proof_log === "test")!;
  const full = v2Line(form.full);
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
    assert.equal(await recordHash(changed), await recordHash(record));
  }
  assert.equal(line, full);
});

test("the history budget reserves every promised LF-terminated action before accepting a job", async () => {
  const { auditLine, fitsHistoryBudget } = await import("../src/redaction-write.ts");
  const entries = [{ seq: 1, kind: "first" as const, commitment: "" }, { seq: 123, kind: "refresh" as const, commitment: "", deferred: true }];
  for (const action of ["redact", "restore"] as const) {
    const job = { action, date: "2026-11-21", target: { scopeString: "test", scopedId: "", username: "alice", platform: "threads" }, entries, previousCount: 0, previousDigest: "" };
    const promised = entries.map(entry => Buffer.byteLength(auditLine(job, entry) + "\n")).reduce((a, b) => a + b);
    const used = 64 * 1024 * 1024 - promised - 100;
    assert.equal(fitsHistoryBudget(used, 100, job), true);
    assert.equal(fitsHistoryBudget(used, 101, job), false);
  }
});
