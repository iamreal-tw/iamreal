// Which circuits a new record may use (src/record-circuits.ts), and what
// `POST /api/v1/records` answers while an issuer has two and after the older
// one is stopped. The proofs are the stand-in verifier's (test/records.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { CIRCUITS, CIRCUIT_NAMES } from "iamreal-protocol/circuits.ts";
import { formatDay, parseDay } from "iamreal-protocol/date.ts";
import { CIRCUITS_STOPPED, circuitsTaken, takesCircuit } from "../src/record-circuits.ts";
import { startWorker } from "./harness.ts";
import { checkProofLog, circuitOf, day, freshProofLog, mustSubmit, newCard, publishG3, sub, tw, wantError } from "./records.ts";
import { G3_SECOND, G3_SECOND_NAME } from "./second-circuit.ts";

test("the dates that stop a circuit are dates, and today every circuit is taken by both proof logs", () => {
  for (const kind of ["production", "test"] as const) {
    for (const [name, date] of Object.entries(CIRCUITS_STOPPED[kind])) {
      const parsed = parseDay(date);
      assert.ok(parsed !== null && formatDay(parsed) === date, `${kind} ${name}: ${date}`);
    }
    if (Object.keys(CIRCUITS_STOPPED[kind]).length === 0) assert.deepEqual(circuitsTaken(kind, "2049-12-31"), CIRCUIT_NAMES);
    assert.equal(takesCircuit(kind, "0".repeat(64), "2026-12-31.000G40R40M30E209185GR38E1W"), false);
  }
});

test("both circuits are taken until the date, then the older one is refused as an unknown one is, and its records stay", async (t) => {
  // START is 2026-11-20: the older circuit is stopped from the day after.
  const worker = await startWorker({ circuits: { added: { [G3_SECOND_NAME]: G3_SECOND }, stopped: { card_proof_rs4096: "2026-11-21" } } });
  t.after(() => worker.close());
  await worker.setVerifier("stand-in");
  await freshProofLog(worker);
  const root = await publishG3(worker);
  const withSecond = { circuit: G3_SECOND.verificationKeySha256 };

  const card = newCard();
  await mustSubmit(worker, await sub(worker, card, root, "threads:alice"), "threads first");
  await mustSubmit(worker, { ...await sub(worker, newCard(), root, "threads:bob"), ...withSecond }, "threads first");

  // A record's date is its challenge's: one issued before midnight is still good for the older circuit.
  await worker.setClock(tw("2026-11-20", "23:55:00"));
  const late = await sub(worker, newCard(), root, "threads:carol");
  await worker.setClock(tw("2026-11-21", "00:01:00"));
  await mustSubmit(worker, late, "threads first");

  await day(worker, 1);
  await wantError(worker, await sub(worker, card, root, "threads:alice"), 400, "proof", "the older circuit");
  await wantError(worker, { ...await sub(worker, card, root, "threads:alice"), circuit: "0".repeat(64) }, 400, "proof", "an unknown circuit");
  await wantError(worker, { ...await sub(worker, newCard(), root, "threads:dave"), issuer: "G2", circuit: CIRCUITS.card_proof_rs4096.verificationKeySha256 }, 400, "proof", "the older circuit under another issuer");
  // The card goes on with the newer circuit: its record with the older one still counts.
  await mustSubmit(worker, { ...await sub(worker, card, root, "threads:alice"), ...withSecond }, "threads refresh");

  const records = await checkProofLog(worker);
  assert.deepEqual(records.map((record) => record.circuit), [circuitOf("G3"), G3_SECOND.verificationKeySha256, circuitOf("G3"), G3_SECOND.verificationKeySha256]);
});
