// Which circuits a new record may use (src/record-circuits.ts), and what
// `POST /api/v1/records` answers while an issuer has two and after the older
// one is stopped: the two rows of G3 in the table. The proofs are the stand-in verifier's (test/records.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { CIRCUITS, CIRCUIT_NAMES, currentCircuit } from "iamreal-protocol/circuits.ts";
import { formatDay, parseDay } from "iamreal-protocol/date.ts";
import { minAppVerdict } from "iamreal-protocol/min-app.ts";
import { MIN_APP } from "../src/min-app.ts";
import { CIRCUITS_STOPPED, circuitsTaken, takesCircuit } from "../src/record-circuits.ts";
import { recordVerifies } from "../src/record-proof.ts";
import { testIssuers } from "./crls.ts";
import { startWorker } from "./harness.ts";
import { checkProofLog, circuitOf, day, freshProofLog, mustSubmit, newCard, publishG3, sub, tw, wantError } from "./records.ts";

test("the dates that stop a circuit are dates, and a proof log that stops none takes every circuit", () => {
  for (const kind of ["production", "test"] as const) {
    for (const [name, date] of Object.entries(CIRCUITS_STOPPED[kind])) {
      const parsed = parseDay(date);
      assert.ok(parsed !== null && formatDay(parsed) === date, `${kind} ${name}: ${date}`);
    }
    if (Object.keys(CIRCUITS_STOPPED[kind]).length === 0) assert.deepEqual(circuitsTaken(kind, "2049-12-31"), CIRCUIT_NAMES);
    assert.equal(takesCircuit(kind, "0".repeat(64), "2026-12-31.000G40R40M30E209185GR38E1W"), false);
  }
});

test("the production log takes the last circuit of each issuer only from 2027-01-03, and an app below the minimum app version stops from that day (#2159)", () => {
  assert.deepEqual(circuitsTaken("production", "2027-01-02"), CIRCUIT_NAMES);
  assert.deepEqual(circuitsTaken("production", "2027-01-03"), ["card_proof_rs2048_v2", "card_proof_rs4096_v2"]);
  for (const issuer of ["G2", "G3"] as const) assert.ok(circuitsTaken("production", "2049-12-31").includes(currentCircuit(issuer)), issuer);
  const older = CIRCUITS.card_proof_rs4096.verificationKeySha256;
  assert.equal(takesCircuit("production", older, "2027-01-02.000G40R40M30E209185GR38E1W"), true);
  assert.equal(takesCircuit("production", older, "2027-01-03.000G40R40M30E209185GR38E1W"), false);
  assert.equal(takesCircuit("production", circuitOf("G3"), "2027-01-03.000G40R40M30E209185GR38E1W"), true);
  // An app that has only a stopped circuit stops before the PIN from the same day (ADR-0035).
  const config = { min_app: MIN_APP.production };
  const at = (day: string): number => Date.parse(`${day}T00:00:00+08:00`);
  for (const [app, first] of [["android", 15], ["ios", 19]] as const) {
    for (const stopped of Object.values(CIRCUITS_STOPPED.production)) assert.equal(MIN_APP.production[app].from, stopped, app);
    assert.equal(minAppVerdict(config, app, first - 1, at("2027-01-02"))?.kind, "ok_until", app);
    assert.equal(minAppVerdict(config, app, first - 1, at("2027-01-03"))?.kind, "stop", app);
    assert.equal(minAppVerdict(config, app, first, at("2027-01-03"))?.kind, "ok", app);
  }
});

test("both circuits are taken until the date, then the older one is refused as an unknown one is, and its records stay", async (t) => {
  // START is 2026-11-20: the older circuit is stopped from the day after.
  assert.equal(currentCircuit("G3"), "card_proof_rs4096_v2");
  const worker = await startWorker({ circuits: { stopped: { card_proof_rs4096: "2026-11-21" } } });
  t.after(() => worker.close());
  await worker.setVerifier("stand-in");
  await freshProofLog(worker);
  const root = await publishG3(worker);
  // A device that has not been updated, and one that has (`sub` sends the last circuit's).
  const older = CIRCUITS.card_proof_rs4096.verificationKeySha256;
  const withOlder = { circuit: older };
  assert.notEqual(older, circuitOf("G3"));

  const card = newCard();
  await mustSubmit(worker, { ...await sub(worker, card, root, "threads:alice"), ...withOlder }, "threads first");
  await mustSubmit(worker, await sub(worker, newCard(), root, "threads:bob"), "threads first");

  // A record's date is its challenge's: one issued before midnight is still good for the older circuit.
  await worker.setClock(tw("2026-11-20", "23:55:00"));
  const late = { ...await sub(worker, newCard(), root, "threads:carol"), ...withOlder };
  await worker.setClock(tw("2026-11-21", "00:01:00"));
  await mustSubmit(worker, late, "threads first");

  await day(worker, 1);
  await wantError(worker, { ...await sub(worker, card, root, "threads:alice"), ...withOlder }, 400, "proof", "the older circuit");
  await wantError(worker, { ...await sub(worker, card, root, "threads:alice"), circuit: "0".repeat(64) }, 400, "proof", "an unknown circuit");
  await wantError(worker, { ...await sub(worker, newCard(), root, "threads:dave"), issuer: "G2", ...withOlder }, 400, "proof", "the older circuit under another issuer");
  // The card goes on with the newer circuit: its record with the older one still counts.
  await mustSubmit(worker, await sub(worker, card, root, "threads:alice"), "threads refresh");

  const records = await checkProofLog(worker);
  assert.deepEqual(records.map((record) => record.circuit), [older, circuitOf("G3"), older, circuitOf("G3")]);
  // Stopping takes no row from the table: a published record of the older circuit is verified with its own key as before.
  const asked: string[] = [];
  for (const record of records) assert.equal(await recordVerifies(record, testIssuers(), { async verify(name) { asked.push(name); return true; } }), true);
  assert.deepEqual(asked, ["card_proof_rs4096", "card_proof_rs4096_v2", "card_proof_rs4096", "card_proof_rs4096_v2"]);
});
