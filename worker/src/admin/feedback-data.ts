// The data of the feedback workspace (#1542, #1683): what pages.ts makes of
// a feedback and of the list, and puts in the page (`data-workspace`) for the
// browser to draw (feedback-workspace.tsx). Types only, and the states' order:
// the Worker reads this file, not the elements.
// The states and marks as feedback-store.ts has them; written again here so
// that the browser's program reads nothing of a module that reads a bucket.
// pages.ts hands the store's to these, and a store's that differ do not fit.
export const STATES = ["new", "pending", "wontfix", "done"] as const;
export type State = (typeof STATES)[number];
export interface Marks {
  readonly state: State;
  readonly issues: readonly number[];
  readonly replied: boolean;
}

/** A row of the list. */
export interface RowData {
  readonly name: string;
  /** Its page, opened from the list as it is. */
  readonly href: string;
  readonly state: State;
  /** The opening of its text; null if it was deleted meanwhile. */
  readonly opening: string | null;
  /** When it was received, the client, the screenshots and so on, in one line. */
  readonly facts: string;
  /** When it was received, in Taiwan, for the name of its box. */
  readonly received: string;
}

/** The list as it is shown beside a feedback, or alone. */
export interface ListData {
  /** The list's own address: its filter and its page, with no feedback. */
  readonly address: string;
  /** What a mark from the list sends of where it is (`show`, and `before` or `after`), so that it is led back there. */
  readonly where: Readonly<Record<string, string>>;
  readonly filters: readonly { readonly name: string; readonly href: string; readonly current: boolean }[];
  /** The line that says what was just marked. */
  readonly marked: string | null;
  /** The filter and how many it has. */
  readonly count: string;
  /** Null if the list could not be read. */
  readonly rows: readonly RowData[] | null;
  /** The address to read it again. */
  readonly retry: string;
  readonly first: string | null;
  readonly next: string | null;
  /** The feedback shown beside it. */
  readonly selected: string | null;
}

/** The face a feedback is about, and the other feedback on the same face. */
export interface ReportData {
  /** Undefined when the face list could not be read, null when the code is not in it. */
  readonly face: { readonly href: string; readonly name: string; readonly listed: boolean; readonly details: string } | null | undefined;
  /** The address of the face's patrol case; null when it has none, undefined when the cases could not be read. */
  readonly patrol: string | null | undefined;
  /** Each one's link, its words, and what follows the link: its state, and whether it says the same; null when they could not be read. */
  readonly related: readonly { readonly href: string; readonly label: string; readonly after: string }[] | null;
  readonly next: string | null;
  readonly retry: string;
}

/** One feedback. */
export interface CaseData {
  readonly kind: "case";
  readonly name: string;
  readonly back: { readonly href: string; readonly label: string };
  readonly before: string | null;
  readonly after: string | null;
  readonly title: string;
  readonly marks: Marks;
  /** Its issues and their addresses, which the Worker writes (as it writes the other addresses of the admin). */
  readonly issues: readonly { readonly n: number; readonly href: string }[];
  /** When it is deleted, and whether it is in the filter. */
  readonly due: readonly string[];
  readonly message: string;
  readonly email: string | null;
  readonly device: readonly (readonly [string, string])[];
  /** The numbers of its screenshots. */
  readonly screenshots: readonly number[];
  readonly report: ReportData | null;
}

/** A feedback that could not be read. */
export interface UnavailableData {
  readonly kind: "unavailable";
  readonly name: string;
  readonly back: string;
  readonly retry: string;
}

export interface WorkspaceData {
  readonly list: ListData;
  readonly detail: CaseData | UnavailableData | null;
  readonly stateNames: Readonly<Record<State, string>>;
}
