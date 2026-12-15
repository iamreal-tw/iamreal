import assert from "node:assert/strict";
import { test } from "node:test";
import { block } from "../../worker/test/copy.ts";
import { subjectBoxes } from "../src/subject-boxes.ts";
import { readTopics } from "../src/work.ts";

test("unavailable, empty and stale topics give distinct guidance and no invented choices", () => {
  const [unavailable, empty, stale] = block("studio-topics.md", "分類提示");
  for (const [topics, message] of [[null, unavailable], [[], empty]] as const) {
    const page = subjectBoxes(["plants"], topics).text;
    assert.ok(page.includes(message!));
    assert.doesNotMatch(page, /name="subject"/);
  }
  const changed = subjectBoxes(["plants", "birds"], [{ code: "birds", name: "鳥 & 蝴蝶", description: "", position: 1 }]).text;
  assert.ok(changed.includes(stale!));
  assert.match(changed, /value="birds" checked> 鳥 &amp; 蝴蝶/);
  assert.doesNotMatch(changed, /value="plants"/);
});

test("each topic shows the maintainer's description under its name, tied to its checkbox, and one without stays a plain choice", () => {
  const page = subjectBoxes(["plants"], [
    { code: "plants", name: "植物", description: "花卉、樹木及其他植物", position: 1 },
    { code: "birds", name: "鳥類", description: "", position: 2 },
  ]).text;
  assert.match(page, /<input type="checkbox" aria-describedby="topic-note-plants" name="subject" value="plants" checked> 植物<\/label>\s*<p class="note topic-note" id="topic-note-plants">花卉、樹木及其他植物<\/p>/);
  assert.match(page, /<input type="checkbox" name="subject" value="birds"> 鳥類<\/label>/);
  assert.equal(page.match(/topic-note-/g)?.length, 2);
});

test("topics from a back end that sends no description are read as having none, and a malformed description is no reliable answer", async () => {
  const from = (topics: unknown) => readTopics({ topics: async () => topics });
  assert.deepEqual(await from([{ code: "plants", name: "植物", position: 1 }]), [{ code: "plants", name: "植物", description: "", position: 1 }]);
  assert.deepEqual(await from([{ code: "plants", name: "植物", description: "花卉", position: 1 }]), [{ code: "plants", name: "植物", description: "花卉", position: 1 }]);
  for (const description of ["一".repeat(41), "兩\n行", 7]) {
    assert.equal(await from([{ code: "plants", name: "植物", description, position: 1 }]), null);
  }
});
