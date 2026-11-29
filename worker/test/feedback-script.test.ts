// The feedback form's script (site/feedback.js; design/copy/feedback.md,
// ADR-0041): it is the file scripts/site-files.ts writes from
// protocol/src/families.ts, protocol/src/versions.ts and feedback/form.js.
// What it does in a real browser, against the Worker, from the page the
// Worker makes, is web/test/worker-card-proof.ts's to check.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { FEEDBACK_SCRIPT_FILE, feedbackScript } from "../scripts/site-files.ts";
import { WORKER_DIR } from "./build.ts";

test("site/feedback.js is the one scripts/site-files.ts writes from protocol/src/families.ts, protocol/src/versions.ts and feedback/form.js", () => {
  assert.equal(readFileSync(join(WORKER_DIR, "site", FEEDBACK_SCRIPT_FILE), "utf8"), feedbackScript(), "run `node --experimental-strip-types scripts/site-files.ts` after a change of any of them, and commit site/feedback.js");
});

test("it sends to this site's own address and nowhere else, and holds no sentence of its own: every one is the page's", () => {
  const script = readFileSync(join(WORKER_DIR, "feedback", "form.js"), "utf8").replace(/^\s*\/\/.*$/gm, "");
  assert.deepEqual([...script.matchAll(/fetch\(([^,]*),/g)].map((m) => m[1]), ['"/api/v1/feedback"']);
  assert.ok(!/https?:/.test(script), "no other site's address");
  assert.ok(!/[㐀-鿿　-〿＀-￯]/.test(script), "no Chinese: the words are on the page");
});
