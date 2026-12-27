// The tables the proof log's object no longer has (src/retired-tables.ts;
// #913, #2076, and #798 before them): an object that has them, with rows, drops them
// when it next starts and goes on as before, and the interfaces that wrote
// them are no endpoints. Against the whole Worker in the local workerd
// (test/harness.ts), with the verifier that judges a proof by its first
// byte (test/records.ts).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { type TestWorker, startWorker } from "./harness.ts";
import { checkProofLog, freshProofLog, mustSubmit, newCard, publishG3, sub, wantError } from "./records.ts";

const RETIRED = ["ballot_counts", "ballots", "ballots_counted", "challenge_uses", "crl_tree_pending", "like_counts", "like_publication", "likes", "likes_waiting"];

let worker: TestWorker;

before(async () => {
  worker = await startWorker();
  await worker.setVerifier("stand-in");
});
after(() => worker.close());

test("an object that has the retired tables drops them when it next starts, with their rows; its records stay, and it takes records as before", async () => {
  await freshProofLog(worker);
  const root = await publishG3(worker);
  await mustSubmit(worker, await sub(worker, newCard(), root, "threads:alice"), "threads first");
  const tables = await worker.proofLog.tables();
  assert.deepEqual(tables.filter((t) => RETIRED.includes(t)), [], "a new object has none of them");
  const stored = await worker.proofLog.stored();

  // Two challenges the build before counted: one as something else than a record's, one as a record's.
  const [other, records] = [await sub(worker, newCard(), root, "threads:bob"), await sub(worker, newCard(), root, "threads:carol")];
  await worker.proofLog.makeRetiredTables(other.challenge, records.challenge);
  assert.deepEqual((await worker.proofLog.tables()).filter((t) => RETIRED.includes(t)), RETIRED);

  await worker.proofLog.restart();
  assert.deepEqual(await worker.proofLog.tables(), tables);
  assert.deepEqual(await worker.proofLog.stored(), stored);
  // What was never to be a record's is not one now; the other is, as it was.
  await wantError(worker, other, 400, "challenge_unknown");
  await mustSubmit(worker, records, "threads first");

  // Starting again changes nothing more.
  await worker.proofLog.restart();
  assert.deepEqual(await worker.proofLog.tables(), tables);
  await mustSubmit(worker, await sub(worker, newCard(), root, "threads:dave"), "threads first");
  assert.equal((await checkProofLog(worker)).length, 3);
});

test("the interfaces that wrote them are no endpoints: `POST /api/v1/likes`, `POST /api/v1/ballots`", async () => {
  for (const path of ["/api/v1/likes", "/api/v1/ballots"]) {
    const res = await worker.fetch(path, { method: "POST", body: "{}" });
    assert.deepEqual([res.status, await res.json()], [404, { error: "not_found" }], path);
  }
});
