import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { rewriteAccount } from "../src/redaction-write.ts";
import type { ProofLog } from "iamreal-protocol/scope.ts";
import { readRecordLine, recordHash } from "iamreal-protocol/record.ts";

const vectors = (name: string) => JSON.parse(readFileSync(new URL(`../../spec/vectors/${name}.json`, import.meta.url), "utf8"));
const proof = vectors("record").tokens["@PROOF1@"];
const forms: { proof_log: ProofLog; full: string; redacted: string; record_hash: string }[] = vectors("redactions").record_forms;
for (const form of forms) {
  test(`only the selected account changes spelling in the ${form.proof_log} record`, async () => {
    const full = form.full.replace("@PROOF1@", proof);
    const hidden = form.redacted.replace("@PROOF1@", proof);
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
