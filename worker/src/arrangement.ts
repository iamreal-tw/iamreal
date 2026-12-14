// An empty category code denotes the independent recommendation row.
export interface Order {
  code: string;
  name: string;
  topic: boolean;
  faces: string[];
  removed?: true;
}
export interface Arrangement {
  cards: { code: string; name: string; credit: string; official: boolean; available: boolean; listed: boolean }[];
  lists: Order[];
}
export type Conflict =
  | { kind: "topics" | "order" | "categories" | "name"; code: string; mine: string[]; latest: string[] }
  | { kind: "removed" | "code_taken"; code: string }
  | { kind: "review_removal" | "review_topic"; code: string; faces: string[] };

export function availableCodes(state: Arrangement): Set<string> {
  return new Set(state.cards.filter(f => f.available).map(f => f.code));
}

export function orders(state: Arrangement): Order[] {
  return state.lists.map(list => ({ ...list, faces: [...list.faces] }));
}

export const sameOrder = (a: string[], b: string[]) => a.length === b.length && a.every((code, i) => code === b[i]);

/** Restore hidden slots without counting them as positions in the editor. */
export function withHidden(visible: string[], original: string[], available: Set<string>): string[] {
  const result = [...visible];
  original.forEach((code, index) => {
    if (!available.has(code)) result.splice(index, 0, code);
  });
  return result;
}

function topics(lists: Order[], open: Set<string>): Map<string, string[]> {
  const byFace = new Map<string, string[]>();
  for (const { code, faces } of lists) {
    if (!open.has(code)) continue;
    for (const face of faces) {
      if (!byFace.has(face)) byFace.set(face, []);
      byFace.get(face)!.push(code);
    }
  }
  for (const codes of byFace.values()) codes.sort();
  return byFace;
}

/** Keep the latest positions outside the reordered categories, and insert a
 * draft category before its next surviving draft neighbour. */
function categoryOrder(draft: Order[], current: Order[], preferred: string[], shared: Set<string>): Order[] {
  const byCode = new Map(current.map(list => [list.code, list]));
  let index = 0;
  const result = current.filter(c => c.code).map(c => shared.has(c.code) ? byCode.get(preferred[index++]!)! : c);
  for (const [i, list] of draft.entries()) {
    if (!list.code || byCode.has(list.code) || list.removed) continue;
    const following = draft.slice(i + 1).find(c => c.code && byCode.has(c.code) && !c.removed);
    result.splice(following ? result.findIndex(c => c.code === following.code) : result.length, 0, list);
  }
  return [...result, byCode.get("")!];
}

/** Merge membership separately from order. A topic choice is a set per
 * face, whereas a curated placement or recommendation is independent. */
export function mergeArrangement(base: Order[], draft: Order[], current: Arrangement) {
  const before = new Map(base.map(list => [list.code, list]));
  const wanted = new Map(draft.map(list => [list.code, list]));
  const saved = new Map(current.lists.map(list => [list.code, list]));
  const open = new Set(current.lists.filter(c => c.topic).map(c => c.code));
  const originalTopics = topics(base, open);
  const myTopics = topics(draft, open);
  const latestTopics = topics(current.lists, open);
  const available = availableCodes(current);
  const conflicts: Conflict[] = [];
  const disputed = new Set<string>();
  for (const code of available) {
    const original = originalTopics.get(code) ?? [];
    const mine = myTopics.get(code) ?? [];
    const latest = latestTopics.get(code) ?? [];
    if (!sameOrder(original, mine) && !sameOrder(original, latest) && !sameOrder(mine, latest)) {
      conflicts.push({ kind: "topics", code, mine, latest });
      disputed.add(code);
    }
  }
  for (const list of draft) {
    const initial = before.get(list.code);
    if (!initial || saved.has(list.code) || list.removed) continue;
    const wasBefore = base.slice(0, base.indexOf(initial)).filter(c => saved.has(c.code)).map(c => c.code);
    const nowBefore = draft.slice(0, draft.indexOf(list)).filter(c => before.has(c.code) && saved.has(c.code)).map(c => c.code);
    const moved = wasBefore.length !== nowBefore.length || wasBefore.some(code => !nowBefore.includes(code));
    if (moved || initial.name !== list.name || !sameOrder(initial.faces, list.faces)) conflicts.push({ kind: "removed", code: list.code });
  }
  const shared = new Set(draft.filter(c => c.code && !c.removed && before.has(c.code) && saved.has(c.code)).map(c => c.code));
  const sharedOrder = (lists: Order[]) => lists.filter(c => shared.has(c.code)).map(c => c.code);
  const originalOrder = sharedOrder(base);
  const myOrder = sharedOrder(draft);
  const latestOrder = sharedOrder(current.lists);
  const locallyMoved = !sameOrder(originalOrder, myOrder);
  if (locallyMoved && !sameOrder(originalOrder, latestOrder) && !sameOrder(myOrder, latestOrder)) {
    conflicts.push({ kind: "categories", code: "", mine: myOrder, latest: latestOrder });
  }
  const existing = current.lists.map(list => {
    const { code, faces, topic } = list;
    const originalList = before.get(code);
    const localList = wanted.get(code);
    if (!originalList && localList) {
      if (localList.name !== list.name || !sameOrder(localList.faces, faces) || topic) {
        conflicts.push({ kind: "code_taken", code });
      }
      return list;
    }
    let name = list.name;
    if (localList && originalList && localList.name !== originalList.name) {
      name = localList.name;
      if (list.name !== originalList.name && list.name !== name) {
        conflicts.push({ kind: "name", code, mine: [name], latest: [list.name] });
      }
    }
    const initial = originalList?.faces ?? [];
    const local = localList?.faces ?? [];
    const edited = !sameOrder(initial, local);
    let removed = localList?.removed;
    if (removed && (originalList?.name !== list.name || originalList?.topic !== topic || !sameOrder(initial, faces))) {
      conflicts.push({ kind: "review_removal", code, faces: [...new Set([...initial, ...faces])] });
      removed = undefined;
    } else if (!removed && edited && originalList?.topic !== topic) {
      const changed = [...new Set([...initial, ...local])].filter(f => initial.includes(f) !== local.includes(f));
      if (changed.length) conflicts.push({ kind: "review_topic", code, faces: changed });
    }
    const mergedList = { code, name, topic, faces, ...(removed && { removed }) };
    const disputedHere = topic && [...local, ...faces].some(f => disputed.has(f));
    if (!disputedHere && !edited) return mergedList;
    const was = new Set(initial);
    const selected = new Set(local);
    const now = new Set(faces);
    const members = new Set([...local, ...faces].filter(face => {
      if (!available.has(face)) return false;
      if ((topic && disputed.has(face)) || was.has(face) !== selected.has(face)) return selected.has(face);
      return now.has(face);
    }));
    // Compare only common, visible members. Other edits (including a
    // listing or removal) do not count as a competing move.
    const common = (f: string) => members.has(f) && was.has(f) && selected.has(f) && now.has(f);
    const original = initial.filter(common);
    const mine = local.filter(common);
    const latest = faces.filter(common);
    const moved = !sameOrder(original, mine);
    if (moved && !sameOrder(original, latest) && !sameOrder(mine, latest)) {
      conflicts.push({ kind: "order", code, mine, latest });
    }
    // Reorder the shared slots only. An insertion positioned by the
    // maintainer keeps its slot, and new listings follow the draft.
    let next = 0;
    const placed = local.filter(f => members.has(f)).map(f => !moved && common(f) ? latest[next++]! : f);
    const result = [...new Set([...placed, ...faces.filter(f => members.has(f))])];
    return { ...mergedList, faces: withHidden(result, faces, available) };
  });
  const additions = draft.filter(c => !before.has(c.code)).map(c => ({ ...c, topic: false, faces: c.faces.filter(f => available.has(f)) }));
  const added = new Map(additions.map(c => [c.code, c]));
  const merged = categoryOrder(draft.map(c => added.get(c.code) ?? c).filter(c => saved.has(c.code) || added.has(c.code)),
    existing, locallyMoved ? myOrder : latestOrder, shared);
  return { current, draft: merged, conflicts };
}

/** The merged draft starts with the maintainer's choice. Taking the latest
 * changes just this face's topics or just the disputed relative order. */
export function resolveConflicts(draft: Order[], current: Arrangement, chosen: Conflict[]): Order[] {
  // Resolve order before placing returning topics, always in a stable
  // sequence regardless of which question was answered first.
  const accepted = [...chosen].sort((a, b) => a.kind.localeCompare(b.kind) || a.code.localeCompare(b.code));
  return accepted.reduce((next, item) => resolveConflict(next, current, item), draft);
}

function resolveConflict(draft: Order[], current: Arrangement, conflict: Conflict): Order[] {
  const available = availableCodes(current);
  if (conflict.kind === "categories") {
    const shared = new Set(conflict.latest);
    let index = 0;
    const byCode = new Map(draft.map(c => [c.code, c]));
    return draft.map(c => shared.has(c.code) ? byCode.get(conflict.latest[index++]!)! : c);
  }
  return draft.map(list => {
    const { code, faces } = list;
    if (conflict.kind === "name" && code === conflict.code) return { ...list, name: conflict.latest[0]! };
    if (conflict.kind === "order" && conflict.code === code) {
      const shared = new Set(conflict.latest.filter(f => faces.includes(f)));
      const order = [...shared];
      let next = 0;
      return { ...list, faces: faces.map(f => shared.has(f) ? order[next++]! : f) };
    }
    const saved = current.lists.find(c => c.code === code);
    if (conflict.kind === "review_topic" && code === conflict.code && saved) return { ...list, faces: saved.faces };
    if (conflict.kind === "topics" && saved?.topic) {
      const wanted = conflict.latest.includes(code);
      if (wanted === faces.includes(conflict.code)) return list;
      const original = saved.faces;
      const updated = faces.filter(f => f !== conflict.code && available.has(f));
      if (wanted) {
        // Anchor to a surviving neighbour, not an index that counts other
        // unresolved choices. Accepting them in any order must commute.
        const at = original.indexOf(conflict.code);
        const following = original.slice(at + 1).find(f => updated.includes(f));
        updated.splice(following ? updated.indexOf(following) : updated.length, 0, conflict.code);
      }
      return { ...list, faces: withHidden(updated, original, available) };
    }
    return list;
  });
}

export type SavedArrangement = ReturnType<typeof mergeArrangement> & {
  result: "done" | "conflict" | "category_not_empty" | "category_name" | "face_without_category" | "official_only";
  invalid: string[];
};
