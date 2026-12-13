// An empty category code denotes the independent recommendation row.
// Only codes and order travel back on save. Names, availability and
// permissions always come from the current Faces snapshot.
export interface Order {
  code: string;
  faces: string[];
}
export interface Arrangement {
  cards: { code: string; name: string; credit: string; official: boolean; available: boolean }[];
  lists: (Order & { name: string; topic: boolean })[];
}
export type Conflict =
  | { kind: "topics" | "order"; code: string; mine: string[]; latest: string[] }
  | { kind: "removed"; code: string };

export function availableCodes(state: Arrangement): Set<string> {
  return new Set(state.cards.filter(f => f.available).map(f => f.code));
}

export function orders(state: Arrangement): Order[] {
  return state.lists.map(({ code, faces }) => ({ code, faces: [...faces] }));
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

/** Merge membership separately from order. A topic choice is a set per
 * face, whereas a curated placement or recommendation is independent. */
export function mergeArrangement(base: Order[], draft: Order[], current: Arrangement) {
  const before = new Map(base.map(list => [list.code, list.faces]));
  const wanted = new Map(draft.map(list => [list.code, list.faces]));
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
    if (!current.lists.some(c => c.code === list.code) && !sameOrder(before.get(list.code)!, list.faces)) {
      conflicts.push({ kind: "removed", code: list.code });
    }
  }
  const merged = current.lists.map(({ code, faces, topic }) => {
    const initial = before.get(code) ?? [];
    const local = wanted.get(code) ?? [];
    const disputedHere = topic && [...local, ...faces].some(f => disputed.has(f));
    if (!disputedHere && sameOrder(initial, local)) return { code, faces: [...faces] };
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
    return { code, faces: withHidden(result, faces, available) };
  });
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
  return draft.map((list, i) => {
    const { code, faces } = list;
    if (conflict.kind === "order" && conflict.code === code) {
      const shared = new Set(conflict.latest.filter(f => faces.includes(f)));
      const order = [...shared];
      let next = 0;
      return { code, faces: faces.map(f => shared.has(f) ? order[next++]! : f) };
    }
    if (conflict.kind === "topics" && current.lists[i]!.topic) {
      const wanted = conflict.latest.includes(code);
      if (wanted === faces.includes(conflict.code)) return list;
      const original = current.lists[i]!.faces;
      const updated = faces.filter(f => f !== conflict.code && available.has(f));
      if (wanted) {
        // Anchor to a surviving neighbour, not an index that counts other
        // unresolved choices. Accepting them in any order must commute.
        const at = original.indexOf(conflict.code);
        const following = original.slice(at + 1).find(f => updated.includes(f));
        updated.splice(following ? updated.indexOf(following) : updated.length, 0, conflict.code);
      }
      return { code, faces: withHidden(updated, original, available) };
    }
    return list;
  });
}

export type SavedArrangement = ReturnType<typeof mergeArrangement> & {
  result: "done" | "conflict" | "face_without_category" | "official_only";
  invalid: string[];
};
