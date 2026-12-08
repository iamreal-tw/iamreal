// The thirteen pre-cutover fake-card proofs must all be refused by the new
// log. The frozen circuits and their cryptographic comparison run separately.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { CARD_PROOF_TESTDATA } from "./crls.ts";
import { startWorker } from "./harness.ts";
import { type Submission, checkProofLog, submit } from "./records.ts";

test("the v2 endpoint rejects all thirteen frozen Noir submissions without writing", async () => {
  const proofs: { body: Submission }[] = JSON.parse(readFileSync(join(CARD_PROOF_TESTDATA, "card-proofs.json"), "utf8"));
  assert.equal(proofs.length, 13);
  const worker = await startWorker();
  try {
    for (const [i, { body }] of proofs.entries()) {
      assert.deepEqual(await submit(worker, body), { status: 400, body: { error: "malformed" } }, `fake card proof ${i + 1}`);
    }
    assert.deepEqual(await checkProofLog(worker), []);
  } finally {
    await worker.close();
  }
});
