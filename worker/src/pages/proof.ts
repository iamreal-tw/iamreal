// The page of a card: design/copy/proof-page.md. The markup is the Go
// backend's (e159ab9:server/pages/templates/proof.html, proof-missing.html,
// parts.html). This file only turns data into HTML, React written on the
// server (./react.ts); the Worker (src/visitor.ts) reads the address and the
// proof log.
import { type ReactElement, createElement as h } from "react";
import { formatDay } from "iamreal-protocol/date.ts";
import { isThreadsUsername, threadsProfileUrl } from "../face-list.ts";
export { isThreadsUsername };
import { SHORT_ID_LENGTH } from "iamreal-protocol/scoped-id.ts";
import type { CardsOfShortId, PageCard } from "../page-data.ts";
import type { DisplayStop } from "../display-policy.ts";
import { RECENT_DAYS } from "../views.ts";
import { ownerSettingsPath } from "./display-stops.ts";
import { type Html, html, thousands } from "./html.ts";
import { TICK_SVG, type Document, type Site } from "./layout.ts";
import { type CardImage } from "./card-image.ts";
import { faceCredit } from "./face-credit.ts";
import { fromReact, lines, raw } from "./react.ts";
import { type CardFace, ISLAND_FACE, claimSentence, proofCard } from "./proof-card.ts";
import { recordWords } from "./record-words.ts";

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

const declaredAccount = (card: PageCard): string | null => card.slots.find((s) => s.platform === PLATFORM)?.current ?? null;
export function visibleAccount(card: PageCard): string | null {
  const account = declaredAccount(card);
  return account !== null && !card.displayStops?.has(account) ? account : null;
}

const STOPPED = "本網站已停止顯示這個帳號";
const OWNER_STOPPED = "這個帳號設定不顯示在這張島民證明上。";
const NO_ACCOUNT = "這張島民證明現在沒有任何帳號";
const terms = (): ReactElement => h("a", { href: "/terms#display" }, "使用條款第四段");
const stoppedWords = (stop: DisplayStop): string => stop === "account_owner" ? OWNER_STOPPED : STOPPED;
export const currentStop = (card: PageCard): DisplayStop | undefined => {
  const account = declaredAccount(card);
  return account === null ? undefined : card.displayStops?.get(account);
};
export function currentRedacted(card: PageCard): boolean {
  const latest = card.history.find(row => row.platform === PLATFORM);
  return latest?.redacted === true && latest.kind !== "withdraw" && latest.after === null;
}

function hiddenTitle(card: PageCard): string {
  if (currentRedacted(card)) return "這個帳號名稱已停止公開。";
  const stop = currentStop(card);
  return stop === undefined ? NO_ACCOUNT : stoppedWords(stop);
}

function ownerStopCount(card: PageCard): ReactElement | null {
  const count = [...(card.displayStops?.values() ?? [])].filter((stop) => stop === "account_owner").length;
  return count === 0 ? null : h("p", { className: "small" }, `這張卡片宣告過的帳號中，有 ${thousands(count)} 個設定不顯示在這張島民證明上`);
}

/** The ordinal of a withdrawn card as the page writes it, above the title (proof-page.md, section 5); a card with an account has it on the card. */
const ordinalOf = (card: PageCard): string => `第 ${thousands(card.ordinal)} 張島民證明`;

/** The title of the link preview (proof-page.md, section 7). */
function titleOf(cards: readonly PageCard[]): string {
  if (cards.length > 1) return `這個網址對到 ${cards.length} 張自然人憑證`;
  const account = visibleAccount(cards[0]!);
  if (account !== null) return claimSentence(account);
  return hiddenTitle(cards[0]!);
}

/** Whether the last card proof of a card is more than RECENT_DAYS before today: the amber line under the card, on the page and on its image. */
const overThreeMonths = (card: PageCard, today: number): boolean => today - card.lastCardProof > RECENT_DAYS;

/**
 * The line right under the card when the last card proof is more than
 * RECENT_DAYS before today, by Taiwan's date: the days the home page's count
 * of recent cards looks back too (proof-page.md, section 1). None otherwise.
 */
function staleLine(card: PageCard, today: number): ReactElement | null {
  const days = today - card.lastCardProof;
  return overThreeMonths(card, today) ? h("p", { className: "stale" }, `上次用自然人憑證簽署是 ${days} 天前，超過建議的三個月`) : null;
}

/** The two facts checked on the day of the last card proof, each after a check mark (proof-page.md, section 3). */
const CHECKED_FACTS = ["本國國民的自然人憑證，有效", "在 Threads 只對應這個帳號"] as const;

/**
 * Section 3 of one card: the last card proof, the two facts checked that
 * day, every valid record of the card on Threads, newest first, and the
 * advice. On a card that gives its place to no account (section 5), the
 * line of the latest withdrawal comes under the last card proof instead,
 * and the checked facts and the advice are left out: the account the second
 * fact speaks of is gone.
 */
function lastCardProofAndRecord(card: PageCard, today: number): ReactElement {
  const rows = card.history.filter((row) => row.platform === PLATFORM);
  const giving = visibleAccount(card) !== null;
  // The account of the latest withdrawal on Threads, if there is one.
  const withdrawn = declaredAccount(card) === null && !currentRedacted(card) ? (rows.find((row) => row.kind === "withdraw")?.before ?? null) : null;
  const withdrawnStop = withdrawn === null ? undefined : card.displayStops?.get(withdrawn);
  return h("section", { className: "last" }, lines(
    "",
    h("p", { className: "when" }, `上次用自然人憑證簽署：${daysAgo(card.lastCardProof, today)}`, h("span", { className: "date" }, `（${formatDay(card.lastCardProof)}）`)),
    giving && h("p", { className: "checked" }, "那一天檢查過："),
    giving && h("ul", { className: "checks" }, lines("", ...CHECKED_FACTS.map((fact) => h("li", { key: fact }, raw(TICK_SVG), fact)), "")),
    withdrawn !== null && (withdrawnStop !== undefined
      ? h("p", { className: "small" }, `${stoppedWords(withdrawnStop)} `, terms())
      : h("p", { className: "small" }, `持卡人在那一天停用了這張島民證明，當時寫的是 Threads 的 @${withdrawn}。`)),
    h("h2", { className: "records" }, "這張島民證明的紀錄"),
    h("ol", { className: "log" }, lines("", ...rows.map((row, i) => h("li", { key: i },
      h("time", null, formatDay(row.date)),
      " ",
      h("span", null, recordWords(row, (name) => card.displayStops?.has(name) ? "〔已隱去的帳號〕" : `@${name}`)))), "")),
    giving && h("p", { className: "small advice" }, "建議每三個月用自然人憑證簽署一次島民證明"),
    "",
  ));
}

/** The button of proof-page.md section 4: to the home page, not into getting one (the home page says what it takes). */
const mineButton = (): ReactElement => h("p", null, h("a", { className: "button", href: "/" }, "我也要一張島民證明"));

/**
 * proof-page.md section 4, block 1: what this is, right under the card, for
 * whoever came from Threads not knowing.
 */
function whatThisIs(account: string): ReactElement {
  return h("section", { className: "what" }, lines(
    "",
    h("h2", null, "這是什麼？"),
    h("ul", null, lines(
      "",
      h("li", null, "島民證明是有人用一張自然人憑證", h("strong", null, "自願簽署"), "的證明，表示這個 Threads 帳號是台灣人，並非 Threads 或政府核發的認證。"),
      h("li", null, "島民證明", h("strong", null, `無法確認 @${account} 這個帳號屬於簽署人`), `，也不保證 @${account} 的言論、誠信、行為或交易安全。請勿僅憑這張證明交易或轉帳。`),
      h("li", null, "一張自然人憑證", h("strong", null, "只能對應一個 Threads 帳號"), "，最多只能改 5 次。"),
      "",
    )),
    mineButton(),
    "",
  ));
}

/**
 * proof-page.md section 4, block 2: at the bottom, under both columns on a
 * desktop. A short ID of several cards has it without the button (section
 * 6), when one of them has an account.
 */
function bottom(shortId: string, button: boolean, accounts: readonly string[]): ReactElement {
  const question = "這是你的 Threads 帳號，但這張島民證明不是你簽署的？";
  return h("section", { className: "bottom" }, lines(
    "",
    h("p", null, h("a", { className: "to-check", href: "/check" }, "完整的檢查方法")),
    h("p", { className: "small yours" }, "這是你的島民證明？", h("a", { href: "/proof", "data-count": "start_card_proof" }, "更新島民證明"), "・", h("a", { href: `/hang/${shortId}` }, "放到 Threads 個人檔案上")),
    ...accounts.map((account, i) => h("p", { key: account, className: "small" },
      h("span", { id: `owner-account-${i}` }, accounts.length === 1 ? question : `@${account} ${question}`),
      h("a", { className: "owner-settings-link", href: ownerSettingsPath(account), "aria-describedby": `owner-account-${i}` }, "看看你可以怎麼做"))),
    button && mineButton(),
    "",
  ));
}

/** proof-page.md section 4, block 3: the one line at the bottom of the other three cases (sections 5, 6 and 8), once on the page; no button. */
const about = (): ReactElement => h("section", { className: "about" }, lines(
  "",
  h("p", null, "島民證明是有人用一張自然人憑證自願簽署的證明，不是 Threads 或政府發的認證。　", h("a", { href: "/" }, "認識島民證明")),
  "",
));

/**
 * Sections 1 to 3 of one card, or section 5 for one that gives its place
 * to no account. On the page of one card with an account, `what` (section
 * 4, block 1) comes right under the card, before the profile. In this
 * order on a phone; on a desktop the card and what comes under it in the
 * left column, the profile and section 3 in the right (pages.css).
 * `nested` is one of several cards: its heading is not the page's. `faces`
 * has the face the card is drawn with. The card and the profile are the
 * pieces other pages share (`raw`).
 */
function cardSections(site: Site, card: PageCard, shortId: string, today: number, nested: boolean, what: ReactElement | null, faces: Faces): ReactElement {
  const account = visibleAccount(card);
  if (account !== null && !isThreadsUsername(account)) throw new Error("pages: a card has an account that is not a Threads username");
  if (account === null) {
    // The ordinal right above the title: a small line in the secondary colour.
    const stop = currentStop(card);
    const title = hiddenTitle(card);
    return h("div", { className: "first" }, lines(
      "",
      h("section", { className: "claim withdrawn" }, lines(
        "",
        h("p", { className: "ordinal" }, ordinalOf(card)),
        ownerStopCount(card),
        h(nested ? "h2" : "h1", { className: "title" }, title),
        stop !== undefined && h("p", null, terms()),
        "",
      )),
      lastCardProofAndRecord(card, today),
      "",
    ));
  }
  const face = faces.get(card.scopedId) ?? ISLAND_FACE;
  return h("div", { className: "first" }, lines(
    "",
    h("section", { className: "claim" }, lines(
      "",
      ownerStopCount(card),
      raw(proofCard({ account, checkedOn: card.lastCardProof, ordinal: card.ordinal }, { heading: nested ? "h2" : "h1", face })),
      staleLine(card, today),
      faceCredit(face),
      "",
    )),
    what,
    h("section", { className: "owner" }, lines(
      "",
      h("h2", { className: "ask" }, `@${account} 的個人檔案上，有沒有這個連結？`),
      h("p", { className: "backlink" }, `${site.host}/p/${shortId}`),
      raw(embed(account)),
      h("p", { className: "unless" }, `如果沒有這個連結，代表 @${account} 沒有承認這張證明。`),
      raw(profileLine(account)),
      "",
    )),
    lastCardProofAndRecord(card, today),
    "",
  ));
}

/** The face each card is drawn with, by scoped ID (src/visitor.ts asks for them, card-faces.ts); a card that is not there has the default one this code draws. */
export type Faces = ReadonlyMap<string, CardFace>;
const NO_FACES: Faces = new Map();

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

/**
 * The page of the short ID `shortId` (in its one spelling) for the cards it
 * resolves to: one or more, in ascending order of scoped ID. A short ID
 * that resolves to no card has the page of `proofMissing`. The page's own
 * address is written with the site's domain (`site.host`). `image` is the
 * link preview's image of the card when it has one (`cardImageOf`): its
 * path with its version, and its alt text. `faces` has the face each card
 * is drawn with (`Faces`).
 */
export async function proofPage(site: Site, shortId: string, { today, cards }: CardsOfShortId, image?: Document["image"], faces: Faces = NO_FACES): Promise<Document> {
  if (cards.length === 0) throw new Error("pages: no card for the short ID");
  // The account of the one card of the short ID; null when its place is withdrawn or there are several cards.
  const account = cards.length === 1 ? visibleAccount(cards[0]!) : null;
  let content: ReactElement;
  if (account !== null) {
    // The page as an entry: what this is under the card, the small links and the button at the bottom.
    content = lines(cardSections(site, cards[0]!, shortId, today, false, whatThisIs(account), faces), bottom(shortId, true, [account]));
  } else if (cards.length === 1) {
    content = lines(cardSections(site, cards[0]!, shortId, today, false, null, faces), about());
  } else {
    const starts = prefixes(cards.map((c) => c.scopedId));
    const accounts = [...new Set(cards.map(visibleAccount).filter((name) => name !== null))];
    content = lines(
      h("section", { className: "many" }, lines(
        "",
        h("h1", { className: "title" }, `這個網址對到 ${cards.length} 張自然人憑證`),
        h("p", { className: "small" }, "它們的島民編號開頭 10 個字元碰巧相同，彼此沒有關聯。"),
        "",
      )),
      ...cards.map((card, i) => h("article", { key: card.scopedId, className: "one-of-many" }, lines(
        "",
        h("p", { className: "prefix" }, "島民編號 ", h("span", { className: "id" }, starts[i]!), " 開頭"),
        cardSections(site, card, shortId, today, true, null, faces),
        "",
      ))),
      accounts.length > 0 && bottom(shortId, false, accounts),
      about(),
    );
  }
  return {
    title: titleOf(cards),
    ...(account === null ? {} : { description: `到 @${account} 的 Threads 個人檔案，看看有沒有這張證明的連結。` }),
    kind: "proof",
    noindex: true,
    content: await fromReact(content),
    ...(image === undefined ? {} : { image }),
  };
}

/**
 * The page of a short ID that resolves to no card (proof-page.md, section
 * 8). `typed` is what the visitor typed after /p/, written back on the page
 * as it is, escaped.
 */
export async function proofMissing(site: Site, typed: string): Promise<Document> {
  const content = await fromReact(lines(
    h("section", { className: "missing" }, lines(
      "",
      h("h1", { className: "title" }, "找不到這張島民證明"),
      h("p", null, h("span", { className: "typed" }, `${site.host}/p/${typed}`), " 沒有對到任何一張自然人憑證。請確認網址有沒有抄錯。"),
      h("p", null, "如果你是從某個帳號的個人檔案點進來的，請留意這張島民證明並不存在。"),
      h("p", null, h("a", { href: "/proof-log#q" }, "查一個 Threads 帳號")),
      "",
    )),
    about(),
  ));
  return { title: "找不到這張島民證明", kind: "proof-missing", noindex: true, content };
}
