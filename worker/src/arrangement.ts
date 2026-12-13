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
  const available = new Set(current.cards.filter(f => f.available).map(f => f.code));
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
    const preferLocal = moved || (!sameOrder(initial, local) && sameOrder(original, latest));
    const first = preferLocal ? local : faces;
    const rest = preferLocal ? faces : local;
    const result = [...new Set([...first, ...rest])].filter(f => members.has(f));
    return { code, faces: withHidden(result, faces, available) };
  });
  return { current, draft: merged, conflicts };
}

/** The merged draft starts with the maintainer's choice. Taking the latest
 * changes just this face's topics or just the disputed relative order. */
export function resolveConflict(draft: Order[], current: Arrangement, conflict: Conflict): Order[] {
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
      const at = current.lists[i]!.faces.indexOf(conflict.code);
      const updated = faces.filter(f => f !== conflict.code);
      if (wanted) updated.splice(at, 0, conflict.code);
      return { code, faces: updated };
    }
    return list;
  });
}

export type SavedArrangement = ReturnType<typeof mergeArrangement> & {
  result: "done" | "conflict" | "face_without_category" | "official_only";
  invalid: string[];
};
