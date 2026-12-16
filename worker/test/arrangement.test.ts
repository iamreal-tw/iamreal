import assert from "node:assert/strict";
import { test } from "node:test";
import { availableCodes, mergeArrangement, orders, resolveConflicts, withHidden, type Arrangement } from "../src/arrangement.ts";

function sample(): Arrangement {
  return {
    cards: ["sun", "fox", "leaf"].map(code => ({ code, name: code, credit: "@alice", official: false, available: true, listed: true, selectable: true })),
    lists: [
      { code: "a", name: "A", description: "", topic: true, faces: ["sun", "fox", "leaf"] },
      { code: "b", name: "B", description: "", topic: true, faces: [] },
      { code: "c", name: "C", description: "", topic: true, faces: [] },
      { code: "", name: "", description: "", topic: false, faces: ["fox"] },
    ],
    defaultFace: null,
    series: [],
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
  const resolved = resolveConflicts(merged.draft, latest, [merged.conflicts[0]!]);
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
  assert.deepEqual(resolveConflicts(result.draft, latest, result.conflicts), orders(latest));
});

test("taking the latest membership after a topic switch keeps the other moves in the category", () => {
  const latest = sample();
  latest.lists[0]!.faces = ["sun", "fox"];
  const base = orders(latest);
  const draft = orders(latest);
  draft[0]!.faces = ["fox", "sun", "leaf"];
  latest.lists[0]!.topic = false;
  const rebased = mergeArrangement(base, draft, latest);
  assert.deepEqual(rebased.conflicts, [{ kind: "review_topic", code: "a", faces: ["leaf"] }]);
  assert.deepEqual(resolveConflicts(rebased.draft, latest, rebased.conflicts)[0]!.faces, ["fox", "sun"]);
});

test("category order combines independent moves and limits choices to an incompatible block", () => {
  const latest = sample();
  latest.lists.splice(3, 0, { code: "d", name: "D", description: "", topic: false, faces: [] }, { code: "e", name: "E", description: "", topic: false, faces: [] });
  const base = orders(latest);
  const byCode = new Map(base.map(c => [c.code, c]));
  const inOrder = (codes: string[]) => codes.map(c => byCode.get(c)!);
  const codesOf = (lists: Arrangement["lists"]) => lists.map(c => c.code);
  const draft = inOrder(["b", "a", "c", "e", "d", ""]);

  latest.lists = inOrder(["a", "b", "d", "c", "e", ""]);
  const compatible = mergeArrangement(base, inOrder(["b", "a", "c", "d", "e", ""]), latest);
  assert.deepEqual(compatible.conflicts, []);
  assert.deepEqual(codesOf(compatible.draft), ["b", "a", "d", "c", "e", ""]);

  latest.lists = inOrder(["a", "c", "b", "d", "e", ""]);
  const incompatible = mergeArrangement(base, draft, latest);
  assert.deepEqual(incompatible.conflicts, [{ kind: "categories", code: "b", mine: ["b", "a", "c"], latest: ["a", "c", "b"] }]);
  assert.deepEqual(codesOf(resolveConflicts(incompatible.draft, latest, incompatible.conflicts)), ["a", "c", "b", "e", "d", ""]);

  latest.lists = inOrder(["b", "c", "a", "d", "e", ""]);
  const partlyCompatible = mergeArrangement(base, inOrder(["a", "b", "d", "c", "e", ""]), latest);
  assert.deepEqual(partlyCompatible.conflicts, [{ kind: "categories", code: "a", mine: ["a", "d", "c"], latest: ["c", "a", "d"] }]);
  assert.deepEqual(codesOf(partlyCompatible.draft), ["b", "a", "d", "c", "e", ""]);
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

test("a concurrent sort keeps a local insertion at the front and a new listing at the end", () => {
  const latest = sample();
  latest.lists[0]!.faces = ["sun", "fox"];
  const base = orders(latest);
  const draft = orders(latest);
  draft[0]!.faces.unshift("leaf");
  latest.cards.push({ ...latest.cards[0]!, code: "new" });
  latest.lists[0]!.faces = ["fox", "sun", "new"];
  assert.deepEqual(mergeArrangement(base, draft, latest).draft[0]!.faces, ["leaf", "fox", "sun", "new"]);
});

test("taking the latest topics in reverse order restores exactly the latest order", () => {
  const latest = sample();
  const base = orders(latest);
  const draft = orders(latest);
  const faces = latest.lists[0]!.faces;
  draft[0]!.faces = [];
  draft[1]!.faces = faces;
  latest.lists[0]!.faces = [];
  latest.lists[2]!.faces = faces;
  const merged = mergeArrangement(base, draft, latest);
  assert.equal(merged.conflicts.length, 3);
  const restored = resolveConflicts(merged.draft, latest, merged.conflicts.reverse());
  assert.deepEqual(restored, orders(latest));
});

test("a hidden slot uses the saved position even after shortening the draft", () => {
  const current = sample();
  current.cards[2]!.available = false;
  const original = current.lists[0]!.faces;
  const visible = availableCodes(current);
  assert.deepEqual(withHidden(["fox"], original, visible), ["fox", "leaf"]);
  assert.deepEqual(withHidden(["sun", "fox"], original, visible), original);
});

test("taking both the new order and new topics is independent of decision order", () => {
  const latest = sample();
  latest.cards.push({ ...latest.cards[0]!, code: "bird" });
  latest.lists[0]!.faces = ["sun", "bird", "fox", "leaf"];
  const base = orders(latest);
  const draft = orders(latest);
  draft[0]!.faces = ["leaf", "fox", "sun"];
  draft[1]!.faces = ["bird"];
  latest.lists[0]!.faces = ["fox", "bird", "sun", "leaf"];
  latest.lists[2]!.faces.push("bird");
  const result = mergeArrangement(base, draft, latest);
  assert.deepEqual(result.conflicts.map(c => c.kind), ["topics", "order"]);
  for (const choices of [result.conflicts, [...result.conflicts].reverse()]) {
    assert.deepEqual(resolveConflicts(result.draft, latest, choices), orders(latest));
  }
});

test("a category's name and description merge field by field, and a clash is one choice that keeps the other field", () => {
  const latest = sample();
  const base = orders(latest);
  const draft = orders(latest);
  draft[0]!.description = "花卉、樹木及其他植物";
  latest.lists[0]!.name = "植物";
  const merged = mergeArrangement(base, draft, latest);
  assert.deepEqual(merged.conflicts, []);
  assert.deepEqual([merged.draft[0]!.name, merged.draft[0]!.description], ["植物", "花卉、樹木及其他植物"]);

  const clash = orders(latest);
  clash[1]!.name = "動物";
  clash[1]!.description = "寵物";
  latest.lists[1]!.description = "野生動物";
  const decided = mergeArrangement(base, clash, latest);
  assert.deepEqual(decided.conflicts, [{ kind: "name", code: "b", mine: ["動物", "寵物"], latest: ["動物", "野生動物"] }]);
  assert.deepEqual([decided.draft[1]!.name, decided.draft[1]!.description], ["動物", "寵物"]);
  const taken = resolveConflicts(decided.draft, latest, decided.conflicts)[1]!;
  assert.deepEqual([taken.name, taken.description], ["動物", "野生動物"], "taking the latest text does not undo the draft's new name");
});
