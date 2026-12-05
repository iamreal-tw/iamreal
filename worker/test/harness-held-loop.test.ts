// The test harness after a test has held the event loop for longer than
// workerd keeps an idle connection (issue #1088): what it asks of the
// Worker through miniflare's proxy is answered all the same.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { after, before, describe, test } from "node:test";
import { makeCrl } from "./crls.ts";
import { type TestWorker, startWorker } from "./harness.ts";

/** Longer than workerd keeps an idle connection: one was closed after 16 s and not after 13 s when it was measured. */
const HELD_S = 20;

describe("after a test held the event loop for 20 seconds", () => {
  let worker: TestWorker;
  before(async () => {
    worker = await startWorker();
    worker.moica.serve("G2", makeCrl({ issuer: "G2", number: 1n, thisUpdate: new Date("2026-11-19T15:59:59Z"), serials: [] }));
    worker.moica.serve("G3", makeCrl({ issuer: "G3", number: 1n, thisUpdate: new Date("2026-11-19T16:00:00Z"), serials: [] }));
    await worker.putFile("held/a", new Uint8Array([1]));
  });
  after(() => worker.close());

  // Each leaves a connection of miniflare's pool idle, then waits for another program as mirror-faults.test.ts waits for go.
  const hold = async (): Promise<void> => {
    assert.equal((await worker.files("held/")).length, 1);
    assert.equal(spawnSync("sleep", [String(HELD_S)]).status, 0);
  };

  test("the bucket's files are listed", async () => {
    await hold();
    assert.deepEqual((await worker.files("held/")).map((f) => f.key), ["held/a"]);
  });

  test("the hourly round runs", async () => {
    await hold();
    assert.equal((await worker.runSchedule()).outcome, "ok");
  });
});
