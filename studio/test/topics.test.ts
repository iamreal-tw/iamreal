import assert from "node:assert/strict";
import { test } from "node:test";
import { block } from "../../worker/test/copy.ts";
import { subjectBoxes } from "../src/subject-boxes.ts";

test("unavailable, empty and stale topics give distinct guidance and no invented choices", () => {
  const [unavailable, empty, stale] = block("studio-topics.md", "分類提示");
  for (const [topics, message] of [[null, unavailable], [[], empty]] as const) {
    const page = subjectBoxes(["plants"], topics).text;
    assert.ok(page.includes(message!));
    assert.doesNotMatch(page, /name="subject"/);
  }
  const changed = subjectBoxes(["plants", "birds"], [{ code: "birds", name: "鳥 & 蝴蝶", position: 1 }]).text;
  assert.ok(changed.includes(stale!));
  assert.match(changed, /value="birds" checked> 鳥 &amp; 蝴蝶/);
  assert.doesNotMatch(changed, /value="plants"/);
});
