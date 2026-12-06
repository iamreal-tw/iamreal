// Where a maintainer looks at feedback: the filters of the list, and the
// overview's table. Each has its feedback in an order, and the page of one
// feedback that was opened from it goes to the one before and the one after
// in that order (#931, "回饋"). A view is in an address or a form as
// `show=`, one of the words here, so that nothing sent can lead a maintainer
// to another address than these. No binding is read here.
import { type Listed, STATES, type State } from "./feedback-store.ts";

/** What each state is called (worker/docs/admin.md, "處理狀態"). */
export const STATE_NAMES: Readonly<Record<State, string>> = { new: "新的", pending: "待處理", wontfix: "不處理", done: "處理完" };

export interface View {
  /** Its word in `show=`. */
  readonly show: string;
  readonly name: string;
  /** The states it has. */
  readonly states: readonly State[];
}

/** The filters of the list. The first, DEFAULT_FILTER, is the one with no `?show=`. */
export const FILTERS: readonly View[] = [
  { show: "open", name: "新的和待處理", states: ["new", "pending"] },
  ...STATES.map((s) => ({ show: s, name: STATE_NAMES[s], states: [s] })),
  { show: "all", name: "全部", states: STATES },
];

/** The filter of the list with no `?show=`: 新的和待處理 (ADR-0041). */
export const DEFAULT_FILTER = FILTERS[0]!;

/** The overview's table: the same feedback as DEFAULT_FILTER, in an order of its own. */
export const OVERVIEW: View = { show: "overview", name: "總覽", states: DEFAULT_FILTER.states };

/** The view of `show=`, DEFAULT_FILTER for none; null if there is no such view. */
export const viewOf = (show: string | null): View | null => (show === null ? DEFAULT_FILTER : ([...FILTERS, OVERVIEW].find((v) => v.show === show) ?? null));

/** The feedback of a view, in its order: oldest first in the list; on the overview the new ones, then the pending, the newest of each first. `listed` is oldest first. */
export const inView = (view: View, listed: readonly Listed[]): Listed[] =>
  view === OVERVIEW ? view.states.flatMap((state) => listed.filter((l) => l.marks.state === state).reverse()) : listed.filter((l) => view.states.includes(l.marks.state));

/** The address of a view; of the list, the page that starts after the feedback named `after`, if one is given; with `more` in its query. */
export function viewAddress(view: View, after: string | null = null, more: Readonly<Record<string, string>> = {}): string {
  const query = new URLSearchParams({ ...(view !== OVERVIEW && view !== DEFAULT_FILTER && { show: view.show }), ...(view !== OVERVIEW && after !== null && { after }), ...more });
  return `${view === OVERVIEW ? "/admin/" : "/admin/feedback"}${query.size > 0 ? `?${query}` : ""}`;
}

/** The address of one feedback's page, opened from a view. */
export const feedbackAddress = (name: string, view: View): string => `/admin/feedback/${name}${view === DEFAULT_FILTER ? "" : `?show=${view.show}`}`;

/** The names of the feedback before and after the one of `name` in a view, null for none. */
export interface Around {
  readonly before: string | null;
  readonly after: string | null;
}

/**
 * What is around the feedback of `name` in a view. One that is not in the
 * view any more, since it was marked, has its place in the list by when it
 * was received, which its name starts with; on the overview it has none.
 */
export function aroundIn(view: View, listed: readonly Listed[], name: string): Around {
  const names = inView(view, listed).map((l) => l.name);
  const at = names.indexOf(name);
  if (at !== -1) return { before: names[at - 1] ?? null, after: names[at + 1] ?? null };
  if (view === OVERVIEW) return { before: null, after: null };
  return { before: names.filter((n) => n < name).at(-1) ?? null, after: names.find((n) => n > name) ?? null };
}
