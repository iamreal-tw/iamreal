import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { minuteWithRoom, startWorker, type TestWorker } from "./harness.ts";

let worker: TestWorker;
before(async () => {
  worker = await startWorker({ rateLimits: { RATE_RECORDS: 1 } });
});
after(() => worker?.close());

// The small bodies match the #823 reproductions. The large bodies are repeated because the truncation is intermittent.
test("an admin POST on the local host gets a complete 404 before the next request (#827)", { timeout: 30_000 }, async () => {
  for (const size of [31_000, 900_000, 900_000, 900_000]) {
    const res = await worker.fetch("/admin/faces/list", { method: "POST", body: "x".repeat(size) });
    assert.equal(res.status, 404, `${size} bytes`);
    assert.equal(await res.text(), "not found\n");
    assert.equal((await worker.fetch("/api/v1/config")).status, 200);
  }
});

test("a rate-limited POST gets a complete 429 before the next request (#827)", { timeout: 30_000 }, async () => {
  await minuteWithRoom();
  const headers = { "CF-Connecting-IP": "198.51.100.1" };
  const first = await worker.fetch("/api/v1/records", { method: "POST", headers, body: "{" });
  assert.equal(first.status, 400);
  for (const size of [30_000, 900_000, 900_000, 900_000]) {
    const res = await worker.fetch("/api/v1/records", { method: "POST", headers, body: "x".repeat(size) });
    assert.equal(res.status, 429, `${size} bytes`);
    assert.equal(await res.text(), '{"error":"rate_limited"}');
    assert.equal((await worker.fetch("/api/v1/config")).status, 200);
  }
});
