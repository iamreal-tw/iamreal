import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeArrangement, orders, resolveConflict, type Arrangement } from "../src/arrangement.ts";

function sample(): Arrangement {
  return {
    cards: ["sun", "fox", "leaf"].map(code => ({ code, name: code, credit: "alice", official: false, available: true })),
    lists: [
      { code: "a", name: "A", topic: true, faces: ["sun", "fox", "leaf"] },
      { code: "b", name: "B", topic: true, faces: [] },
      { code: "c", name: "C", topic: true, faces: [] },
      { code: "", name: "", topic: false, faces: ["fox"] },
    ],
  };
}

test("use current names, append new members and keep hidden slots while sorting the visible faces", () => {
  const latest = sample();
  const base = orders(latest);
  const draft = orders(latest);
  draft[0]!.faces = ["leaf", "sun"];
  draft[3]!.faces.push("sun");
  latest.cards[0]!.name = "changed";
  latest.cards[1]!.available = false;
  latest.cards.push({ ...latest.cards[0]!, code: "new" });
  latest.lists[0]!.faces.push("new");
  const merged = mergeArrangement(base, draft, latest);
  assert.deepEqual(merged.conflicts, []);
  assert.deepEqual(merged.draft[0]!.faces, ["leaf", "fox", "sun", "new"]);
  assert.deepEqual(merged.draft[3]!.faces, ["fox", "sun"]);
  assert.equal(merged.current.cards[0]!.name, "changed");
  assert.deepEqual(mergeArrangement(base, base, latest).draft, orders(latest));
});

test("only divergent edits of one face's topics conflict, with a choice that preserves other work", () => {
  const latest = sample();
  const base = orders(latest);
  const draft = orders(latest);
  draft[0]!.faces = ["fox", "leaf"];
  draft[1]!.faces = ["sun", "leaf"];
  draft[3]!.faces = ["leaf"];
  latest.lists[0]!.faces = ["fox"];
  latest.lists[2]!.faces = ["sun", "leaf"];
  const merged = mergeArrangement(base, draft, latest);
  assert.deepEqual(merged.conflicts, [
    { kind: "topics", code: "sun", mine: ["b"], latest: ["c"] },
    { kind: "topics", code: "leaf", mine: ["a", "b"], latest: ["c"] },
  ]);
  assert.deepEqual(merged.draft, draft);
  const resolved = resolveConflict(merged.draft, latest, merged.conflicts[0]!);
  assert.deepEqual(resolved.map(c => c.faces), [["fox", "leaf"], ["leaf"], ["sun"], ["leaf"]]);
  assert.deepEqual(mergeArrangement(orders(latest), resolved, latest).draft, resolved);
});

test("non-overlapping changes and identical changes need no decision", () => {
  const latest = sample();
  const base = orders(latest);
  const draft = orders(latest);
  draft[1]!.faces = ["sun"];
  latest.lists[1]!.faces = ["sun"];
  latest.lists[2]!.faces = ["fox"];
  const merged = mergeArrangement(base, draft, latest);
  assert.deepEqual(merged.conflicts, []);
  assert.deepEqual(merged.draft, orders(latest));
});

test("a newer order wins on untouched lists, but competing sorts are explicit", () => {
  const latest = sample();
  const base = orders(latest);
  const draft = orders(latest);
  latest.lists[0]!.faces = ["sun", "leaf", "fox"];
  latest.lists[3]!.faces.unshift("leaf");
  draft[0]!.faces = ["leaf", "sun", "fox"];
  const result = mergeArrangement(base, draft, latest);
  assert.deepEqual(result.conflicts, [{ kind: "order", code: "a", mine: draft[0]!.faces, latest: latest.lists[0]!.faces }]);
  assert.deepEqual(result.draft[3]!.faces, ["leaf", "fox"]);
  assert.deepEqual(resolveConflict(result.draft, latest, result.conflicts[0]!), orders(latest));
});

test("a disappearing category cannot swallow an unrelated recommendation", () => {
  const latest = sample();
  const base = orders(latest);
  const draft = orders(latest);
  draft[1]!.faces.push("fox");
  draft[3]!.faces.push("sun");
  latest.lists.splice(1, 1);
  const result = mergeArrangement(base, draft, latest);
  assert.deepEqual(result.conflicts, [{ kind: "removed", code: "b" }]);
  assert.deepEqual(result.draft.at(-1)!.faces, ["fox", "sun"]);
});
