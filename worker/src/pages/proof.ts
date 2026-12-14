// What the page of a card (./proof-page.tsx), the other pages and the API
// read from a card: which account it shows and why it hides one, the
// beginnings of scoped IDs, the embedded profile (design/copy/proof-page.md).
import { isThreadsUsername, threadsProfileUrl } from "../face-list.ts";
export { isThreadsUsername };
import { SHORT_ID_LENGTH } from "iamreal-protocol/scoped-id.ts";
import type { CardsOfShortId, PageCard } from "../page-data.ts";
import type { DisplayStop } from "../display-policy.ts";
import { RECENT_DAYS } from "../views.ts";
import { type Html, html } from "./html.ts";
import { type CardImage } from "./card-image.ts";
import { type CardFace, ISLAND_FACE } from "./proof-card.ts";

/** The one platform the pages show: the first version lists Threads only (proof-page.md). The other platforms of a test log are not shown. */
export const PLATFORM = "threads";

/** The length of a scoped ID's text form (spec/scoped-id.md). */
const SCOPED_ID_LENGTH = 52;

/**
 * The beginnings of scoped IDs the pages write for them: 10 characters (the
 * short ID), or as many more as it takes for no two of them to be the same
 * (GLOSSARY.md, 島民編號).
 */
export function prefixes(ids: readonly string[]): string[] {
  let n = SHORT_ID_LENGTH;
  while (n < SCOPED_ID_LENGTH && new Set(ids.map((id) => id.slice(0, n))).size < ids.length) n++;
  return ids.map((id) => id.slice(0, n));
}

/**
 * The profile of a Threads account, embedded with no script of Threads
 * (sandbox without allow-scripts), no referrer and no credentials. The
 * account must be a Threads username already checked; it is escaped all the
 * same.
 */
export function embed(account: string): Html {
  return html`<iframe class="threads-profile" src="https://www.threads.com/@${account}/embed/" title="Threads 個人檔案：@${account}" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" credentialless></iframe>`;
}

/**
 * The small line under the embedded profile on the page of a card and of an
 * account, with a link to the profile on Threads: the way to the profile
 * that does not depend on the embed (proof-page.md, section 2;
 * account-page.md). Always there: the page cannot tell whether the frame
 * shows the profile. The account must be a Threads username
 * already checked; it is escaped all the same.
 */
export function profileLine(account: string): Html {
  return html`<p class="small to-profile">看不到個人檔案？<a href="${threadsProfileUrl(account)}">到 Threads 上看</a></p>`;
}

/** How long ago a date was, as the pages write it: 今天 or N 天前, in whole days. A date after today (the clock stepped back) is written as today. */
export function daysAgo(day: number, today: number): string {
  return today - day <= 0 ? "今天" : `${today - day} 天前`;
}

export const declaredAccount = (card: PageCard): string | null => card.slots.find((s) => s.platform === PLATFORM)?.current ?? null;
export function visibleAccount(card: PageCard): string | null {
  const account = declaredAccount(card);
  return account !== null && !card.displayStops?.has(account) ? account : null;
}

/** The way a card's current account is kept from the pages, if it is. */
export const currentStop = (card: PageCard): DisplayStop | undefined => {
  const account = declaredAccount(card);
  return account === null ? undefined : card.displayStops?.get(account);
};
export function currentRedacted(card: PageCard): boolean {
  const latest = card.history.find(row => row.platform === PLATFORM);
  return latest?.redacted === true && latest.kind !== "withdraw" && latest.after === null;
}

/** Whether the last card proof of a card is more than RECENT_DAYS before today: the amber line under the card, on the page and on its image. */
export const overThreeMonths = (card: PageCard, today: number): boolean => today - card.lastCardProof > RECENT_DAYS;

/** The face each card is drawn with, by scoped ID (src/visitor.ts asks for them, card-faces.ts); a card that is not there has the default one this code draws. */
export type Faces = ReadonlyMap<string, CardFace>;
export const NO_FACES: Faces = new Map();

/**
 * What the link preview's image of the page of a short ID draws
 * (proof-page.md, section 7, 預覽圖): the card at the top of the page, for a
 * short ID that resolves to one card that gives its place on Threads to an
 * account now, with the amber line when the page has it under the card.
 * None for the others, whose page has the image of every page.
 */
export function cardImageOf({ today, cards }: CardsOfShortId, faces: Faces = NO_FACES): CardImage | null {
  if (cards.length !== 1) return null;
  const card = cards[0]!;
  const account = visibleAccount(card);
  if (account === null) return null;
  return { words: { account, checkedOn: card.lastCardProof, ordinal: card.ordinal }, face: faces.get(card.scopedId) ?? ISLAND_FACE, over: overThreeMonths(card, today) ? "three-months" : "none" };
}
