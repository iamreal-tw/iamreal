// The maintainer's look at the feedback (scripts/feedback.ts; README.md,
// "回饋"), against a bucket of a few objects in memory: every feedback of the
// days asked, oldest first, with its key; nothing of other days, of other
// prefixes, or under a feedback's own key.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Store } from "../scripts/connection-log.ts";
import { FEEDBACK_PREFIX, feedbackOf } from "../scripts/feedback.ts";
import { WORKER_DIR } from "./build.ts";

const objects: Readonly<Record<string, string>> = {
  "feedback/2026-11-28/2026-11-28T23:59:59Z-00000000000000ff.json": '{"received":"2026-11-28T23:59:59Z","message":"前一天"}',
  "feedback/2026-11-29/2026-11-29T08:00:00Z-0000000000000002.json": '{"received":"2026-11-29T08:00:00Z","message":"後來的"}',
  "feedback/2026-11-29/2026-11-29T01:00:00Z-0000000000000001.json": '{"received":"2026-11-29T01:00:00Z","message":"先來的"}',
  "feedback/2026-11-29/2026-11-29T01:00:00Z-0000000000000001/1.png": "not a feedback",
  "connection/2026-11-29/2026-11-29T01:00:00Z-0123456789abcdef.json": '{"request_id":"0123456789abcdef"}',
  "feedback/2026-11-30/2026-11-30T00:00:00Z-0000000000000003.json": '{"received":"2026-11-30T00:00:00Z","message":"之後"}',
};
const store: Store = {
  keys: async (prefix) => Object.keys(objects).filter((k) => k.startsWith(prefix)),
  text: async (key) => objects[key] ?? null,
};

test("the feedback of the days asked, oldest first, with their keys; not what is under a feedback's key", async () => {
  const found = await feedbackOf(store, "2026-11-28", "2026-11-29");
  assert.deepEqual(
    found.map((f) => (f.feedback as { message: string }).message),
    ["前一天", "先來的", "後來的"],
  );
  assert.equal(found[1]!.key, "feedback/2026-11-29/2026-11-29T01:00:00Z-0000000000000001.json");
});

test("an object that is not JSON stops it, saying which", async () => {
  const bad: Store = { keys: async () => ["feedback/2026-11-29/x.json"], text: async () => "not json" };
  await assert.rejects(feedbackOf(bad, "2026-11-29", "2026-11-29"), /feedback\/2026-11-29\/x\.json is not a feedback/);
});

test("its prefix is src/feedback.ts's", () => {
  assert.match(readFileSync(join(WORKER_DIR, "src", "feedback.ts"), "utf8"), new RegExp(`export const FEEDBACK_PREFIX = "${FEEDBACK_PREFIX}";`));
});
