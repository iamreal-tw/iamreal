// What the visitors' pages read of the proof log, behind one interface
// (ADR-0026): the pages ask `PageData` and know nothing of where the answer
// comes from. Now it comes from the proof log's Durable Object, from the views
// it writes with each record (views.ts). If the pages' reads have to leave
// the object, this is the piece that is replaced; src/index.ts is the only
// place that says which one it is.
import type { Day } from "iamreal-protocol/date.ts";
import type { Kind } from "iamreal-protocol/record-rules.ts";
import { displayStopsOf } from "./display-stops.ts";
import type { DisplayStop } from "./display-policy.ts";
import { proofLogOf } from "./proof-log.ts";

/** The home page's two numbers (design/copy/home.md, 現在有幾張). */
export interface Counts {
  /** The cards that give their place on the platform to an account now. */
  readonly declared: number;
  /** Those among them whose last card proof is today or up to 90 days before, by Taiwan's date. */
  readonly recent: number;
}

/** What one valid record of a card did on one platform. */
export interface HistoryRow {
  /** The record's date. */
  readonly date: Day;
  readonly platform: string;
  /** The record rules' kind. */
  readonly kind: Kind;
  /** The slot had been declared before and had no account just before this record. */
  readonly afterWithdrawal: boolean;
  /** The name needed to describe this event is redacted. */
  readonly redacted?: true;
  /** The slot's last declared account just before the record; null for a first declaration. For a withdrawal it is the account withdrawn. */
  readonly before: string | null;
  /** The slot's account after the record; null after a withdrawal. */
  readonly after: string | null;
}

/** One card, as a page shows it. */
export interface PageCard {
  readonly redactedSeq?: number;
  readonly scopedId: string;
  /**
   * Its ordinal: the place of its first valid record among the first valid
   * records of every card of the proof log, from 1 (spec/record-rules.md,
   * "The ordinal").
   */
  readonly ordinal: number;
  /** The latest date among the card's valid records. */
  readonly lastCardProof: Day;
  /** One entry for every platform on which a valid record of the card has had a kind, in ascending order of platform. */
  readonly slots: readonly { readonly platform: string; readonly current: string | null }[];
  /** What the card's valid records did, the newest first; a record with a kind on several platforms has a row for each. */
  readonly history: readonly HistoryRow[];
  /** Visitor display decisions, by Threads username, including past declarations. */
  readonly displayStops?: ReadonlyMap<string, DisplayStop>;
}

/** The cards of a short ID, in ascending order of scoped ID, and the date they were read on. */
export interface CardsOfShortId {
  /** Today, by Taiwan's date, on the clock of whoever answered. */
  readonly today: Day;
  readonly cards: readonly PageCard[];
}

/** One card that gives its place on a platform to an account now. */
export interface AccountCard {
  readonly scopedId: string;
  /** Included for card faces when the proof log has filled its ordinals. */
  readonly ordinal?: number;
  /** The date of the record from which the card gives its place to the account: a first declaration, a switch, or declaring it again after a withdrawal. */
  readonly since: Day;
  /** The card's last card proof. */
  readonly lastCardProof: Day;
}

/** The cards that give their place to an account, by the date from which (the earliest first), and the date they were read on. */
export interface CardsOfAccount {
  /** Today, by Taiwan's date, on the clock of whoever answered. */
  readonly today: Day;
  readonly cards: readonly AccountCard[];
  readonly owner?: { readonly only: string | null; readonly date: string };
}

/** One valid record of a card, and what it did on one platform, as the proof log page lists it. */
export interface LogRow extends HistoryRow {
  /** The record's place in the proof log. */
  readonly seq: number;
  readonly scopedId: string;
}

/** The proof log page's numbers and a part of its list, read together. */
export interface LogPart {
  readonly counts: Counts;
  /** The latest first, by `seq`. */
  readonly rows: readonly LogRow[];
}

export interface PageData {
  /** The numbers of the home page for a platform. */
  counts(platform: string): Promise<Counts>;
  lastOrdinal(): Promise<number>;
  /** The cards whose scoped ID starts with this short ID (in its one spelling); none is an empty list. */
  cards(shortId: string): Promise<CardsOfShortId>;
  /** The cards whose account on a platform is this username now (in its one spelling); none is an empty list. */
  account(platform: string, username: string, withOrdinals?: boolean): Promise<CardsOfAccount>;
  /**
   * The numbers of the home page for a platform, and at most `n` of the
   * valid records that have a kind on it, the latest first; with `before`,
   * those before that `seq` only.
   */
  logPart(platform: string, before: number | null, n: number): Promise<LogPart>;
}

/** The page data that asks the proof log's Durable Object. */
export function pageDataOfProofLog(env: Env): PageData {
  const decisions = (declarations: readonly { scopedId: string; username: string }[]) =>
    declarations.length === 0 ? Promise.resolve([]) : displayStopsOf(env).decisions(declarations);
  return {
    lastOrdinal: () => proofLogOf(env).lastOrdinal(),
    counts: (platform) => proofLogOf(env).pageCounts(platform),
    cards: async (shortId) => {
      const found = await proofLogOf(env).pageCards(shortId);
      const accounts = found.cards.map(({ history }) => {
        const names = new Set<string>();
        for (const row of history) {
          if (row.platform !== "threads") continue;
          if (row.before !== null) names.add(row.before);
          if (row.after !== null) names.add(row.after);
        }
        return [...names];
      });
      const stops = await decisions(found.cards.flatMap(({ scopedId }, i) => accounts[i]!.map((username) => ({ scopedId, username }))));
      let next = 0;
      const cards = found.cards.map((card, i) => {
        const displayStops = new Map<string, DisplayStop>();
        for (const username of accounts[i]!) {
          const stop = stops[next++];
          if (stop) displayStops.set(username, stop);
        }
        return { ...card, displayStops };
      });
      return { ...found, cards };
    },
    account: async (platform, username, withOrdinals = false) => {
      const found = await proofLogOf(env).pageAccount(platform, username, withOrdinals);
      if (platform !== "threads") return found;
      const { owner, stops } = await displayStopsOf(env).account(username, found.cards.map(({ scopedId }) => scopedId));
      return { ...found, cards: found.cards.filter((_, i) => stops[i] === null), ...(owner === null ? {} : { owner }) };
    },
    logPart: (platform, before, n) => proofLogOf(env).pageLogPart(platform, before, n),
  };
}
