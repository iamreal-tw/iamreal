import assert from "node:assert/strict";
import { test } from "node:test";
import { verifierCsv } from "../scripts/verifier-stats.ts";
import { parseDay } from "iamreal-protocol/date.ts";
import type { VerifierAttempt } from "../src/submit-timing.ts";
import { type SubmitBand, submitBand } from "../src/verifier-stats-data.ts";
import { startWorker } from "./harness.ts";

test("submission bands include 5 and 10 seconds in the shorter band", () => {
  assert.deepEqual([0, 5_000, 5_000.01, 10_000, 10_000.01].map(submitBand), [
    "submit_at_most_5s", "submit_at_most_5s", "submit_over_5s_at_most_10s", "submit_over_5s_at_most_10s", "submit_over_10s",
  ]);
});

test("the private verifier rows count each day's submissions and survive export retry", async (t) => {
  const worker = await startWorker();
  t.after(() => worker.close());
  const door = "/__test/verifier-stats";
  const add = async (date: string, ...submission: [issuer: "G2" | "G3", band: SubmitBand, cold: boolean, attempts: VerifierAttempt[]]) => {
    const response = await worker.fetch(door, { method: "POST", body: JSON.stringify([parseDay(date), ...submission]) });
    assert.equal(response.status, 204, await response.text());
  };
  const exportAt = async (time: string) => {
    await worker.setClock(new Date(time));
    await worker.runSchedule();
  };

  const attempt = (instance: string, reason: string): VerifierAttempt => ({ instance, stage: "verify", reason });
  await add("2030-01-01", "G2", "submit_at_most_5s", true, []);
  await Promise.all([
    add("2030-01-01", "G3", "submit_over_10s", false, [attempt("g3-1", "timeout"), attempt("g3-2", "timeout")]),
    add("2030-01-01", "G3", "submit_over_5s_at_most_10s", true, [attempt("g3-1", "timeout")]),
  ]);
  await add("2030-01-02", "G3", "submit_at_most_5s", false, []);

  assert.equal((await worker.fetch(door, { method: "PUT", body: "true" })).status, 204);
  await exportAt("2030-01-03T17:00:00Z");
  assert.ok(worker.logLines().some((line) => line.includes('"event":"verifier_stats_not_exported"')));
  assert.equal((await worker.fetch(door, { method: "PUT", body: "false" })).status, 204);
  await exportAt("2030-01-03T18:00:00Z");
  await exportAt("2030-01-03T19:00:00Z");

  const prefix = "count-totals/verifier/";
  const written = (await worker.connectionLog()).filter((file) => file.key.startsWith(prefix));
  const privateStore = new Map(written.map((file) => [file.key, file.text]));
  assert.deepEqual([...privateStore.keys()], ["2030-01-01", "2030-01-02", "2030-01-03"].map((date) => `${prefix}${date}.json`));
  assert.deepEqual(await worker.files(prefix), []);

  // A file from before #2069 has the containers' columns too. They are not read.
  privateStore.set(written[2]!.key, JSON.stringify({ ...written[2]!.entry, wakeups: 1, awake_g2_minutes: 2, awake_g3_minutes: 3, awake_both_minutes: 1 }));
  const csv = await verifierCsv({
    async keys(asked) {
      assert.equal(asked, prefix);
      return [...privateStore.keys(), "connection/do-not-read.json"];
    },
    async text(key) {
      assert.ok(privateStore.has(key));
      return privateStore.get(key)!;
    },
  }, "2030-01-01", "2030-01-03");
  assert.deepEqual(csv.trimEnd().split("\n"), [
    "date,submissions,submissions_g2,submissions_g3,cold_submissions,submit_at_most_5s,submit_over_5s_at_most_10s,submit_over_10s",
    "2030-01-01,3,1,2,2,1,1,1",
    "2030-01-02,1,0,1,0,1,0,0",
    "2030-01-03,0,0,0,0,0,0,0",
  ]);
  assert.deepEqual(Object.keys(written[2]!.entry), csv.split("\n")[0]!.split(","));
  assert.deepEqual((written[0]!.entry as { unavailable?: unknown }).unavailable, { "g3-1 verify timeout": 2, "g3-2 verify timeout": 1 });
});
