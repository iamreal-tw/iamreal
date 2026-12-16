// Test driver for the local Worker's redaction and its resulting public card state.
import assert from "node:assert/strict";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "../../../worker/test/access.ts";
import type { TestWorker } from "./worker-site.ts";

export async function threadsState(worker: TestWorker, shortId: string) {
  const views = await worker.proofLog.views();
  const cards = views.view_cards!.filter(row => row.short_id === shortId);
  assert.equal(cards.length, 1, "the fixture identifies one card");
  const { scope_string, scoped_id } = cards[0]!;
  const response = await worker.fetch("/api/v1/card-state", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope_string, scoped_id }),
  });
  assert.equal(response.status, 200);
  const body = await response.json() as { platforms: { threads: { current: unknown; switch_count: number } } };
  const kind = views.view_history!.filter(row => row.scoped_id === scoped_id && row.platform === "threads").at(-1)?.kind;
  return { ...body.platforms.threads, kind, scopedId: String(scoped_id) };
}

const testKeys = new WeakMap<TestWorker, Awaited<ReturnType<typeof signingKey>>>();

export async function redactThreads(worker: TestWorker, shortId: string, now: Date) {
  const before = await threadsState(worker, shortId);
  assert.equal(typeof before.current, "string");
  let key = testKeys.get(worker);
  if (!key) {
    key = await signingKey("card-proof-test-redaction");
    testKeys.set(worker, key);
    await worker.setAccessCerts(certsOf(key));
  }
  const origin = "https://" + ADMIN.host;
  const headers = { Origin: origin, "Cf-Access-Jwt-Assertion": await accessJwt(key, maintainerClaims(now)) };
  const post = (step: string, extra: Record<string, string> = {}) => worker.fetch(origin + "/admin/redactions/" + step, {
    method: "POST", headers, body: new URLSearchParams({ scoped_id: before.scopedId, username: String(before.current), reason: "law", ...extra }),
  });
  const preview = await post("preview");
  const html = await preview.text();
  assert.equal(preview.status, 200, html);
  const confirmation = /name="confirmation" value="([a-f0-9]{64})"/.exec(html)?.[1];
  assert.ok(confirmation);
  const response = await post("confirm", { confirmation });
  assert.equal(response.status, 200, await response.text());
  const after = await threadsState(worker, shortId);
  assert.ok(after.current && typeof after.current === "object" && "commitment" in after.current);
  assert.equal(after.switch_count, before.switch_count);
}
