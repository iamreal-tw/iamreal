import assert from "node:assert/strict";
import { test } from "node:test";
import { verifierCsv } from "../scripts/verifier-stats.ts";
import { submitBand } from "../src/verifier-stats-data.ts";
import { startWorker } from "./harness.ts";

test("submission bands include 5 and 10 seconds in the shorter band", () => {
  assert.deepEqual([0, 5_000, 5_000.01, 10_000, 10_000.01].map(submitBand), [
    "submit_at_most_5s", "submit_at_most_5s", "submit_over_5s_at_most_10s", "submit_over_5s_at_most_10s", "submit_over_10s",
  ]);
});

test("the private verifier rows count overlapping minutes across midnight and survive export retry", async (t) => {
  const worker = await startWorker();
  t.after(() => worker.close());
  const door = "/__test/verifier-stats";
  const observe = async (time: string, issuer: "G2" | "G3", woke = false) => {
    const at = Date.parse(time);
    const response = await worker.fetch(door, { method: "POST", body: JSON.stringify({ at, issuer, expires: at + 5 * 60_000, woke }) });
    assert.equal(response.status, 204, await response.text());
  };
  const exportAt = async (time: string) => {
    await worker.setClock(new Date(time));
    await worker.runSchedule();
  };

  // 16:00 UTC is midnight in Taiwan. G2's deadline is 00:01, G3's
  // is extended from 00:03 to 00:07. Repeating the extension adds no minutes.
  await observe("2030-01-01T15:56:30Z", "G2", true);
  await observe("2030-01-01T15:58:30Z", "G3", true);
  await Promise.all([
    observe("2030-01-01T16:02:30Z", "G3"),
    observe("2030-01-01T16:02:30Z", "G3"),
  ]);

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
    "date,submissions,submissions_g2,submissions_g3,cold_submissions,submit_at_most_5s,submit_over_5s_at_most_10s,submit_over_10s,wakeups,awake_g2_minutes,awake_g3_minutes,awake_both_minutes",
    "2030-01-01,0,0,0,0,0,0,0,2,3,1,1",
    "2030-01-02,0,0,0,0,0,0,0,0,2,8,2",
    "2030-01-03,0,0,0,0,0,0,0,0,0,0,0",
  ]);
  assert.deepEqual(Object.keys(written[0]!.entry), csv.split("\n")[0]!.split(","));
});
