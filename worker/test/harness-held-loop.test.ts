// The test harness after a test has held the event loop for longer than
// workerd keeps an idle connection (issue #1088): what it asks of the
// Worker through miniflare's proxy is answered all the same.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { after, before, describe, test } from "node:test";
import { type TestWorker, startWorker } from "./harness.ts";

/** Longer than workerd keeps an idle connection: one was closed after 16 s and not after 13 s when it was measured. */
const HELD_S = 20;

describe(`after a test held the event loop for ${HELD_S} seconds`, () => {
  let worker: TestWorker;
  before(async () => {
    worker = await startWorker();
    await worker.putFile("held/a", new Uint8Array([1]));
  });
  after(() => worker.close(), { timeout: 30_000 });

  // With a limit: a request that went out on a closed connection may also never be answered.
  test("the bucket's files are listed", { timeout: 60_000 }, async () => {
    // Leaves a connection of miniflare's pool idle, then waits for another program as mirror-faults.test.ts waits for go.
    assert.equal((await worker.files("held/")).length, 1);
    assert.equal(spawnSync("sleep", [String(HELD_S)]).status, 0);
    assert.deepEqual((await worker.files("held/")).map((f) => f.key), ["held/a"]);
  });
});
