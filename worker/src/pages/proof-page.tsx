// The page of a card: design/copy/proof-page.md. The markup is the Go
// backend's (e159ab9:server/pages/templates/proof.html, proof-missing.html,
// parts.html). This file only turns data into HTML, React written on the
// server (./react.ts); the Worker (src/visitor.ts) reads the address and the
// proof log. What a card shows and hides is read in ./proof.ts.
import type { ReactElement } from "react";
import { buttonVariants } from "iamreal-ui/button.tsx";
import { formatDay } from "iamreal-protocol/date.ts";
import type { CardsOfShortId, PageCard } from "../page-data.ts";
import type { DisplayStop } from "../display-policy.ts";
import { ownerSettingsPath } from "./display-stops.ts";
import { thousands } from "./html.ts";
import { TICK_SVG, type Document, type Site } from "./layout.ts";
import { faceCredit } from "./face-credit.tsx";
import { ISLAND_FACE, claimSentence, proofCard } from "./proof-card.ts";
import { type Faces, NO_FACES, PLATFORM, currentRedacted, currentStop, daysAgo, declaredAccount, embed, isThreadsUsername, overThreeMonths, prefixes, profileLine, visibleAccount } from "./proof.ts";
import { fromReact, raw } from "./react.ts";
import { recordWords } from "./record-words.ts";

const STOPPED = "本網站已停止顯示這個帳號";
const OWNER_STOPPED = "這個帳號設定不顯示在這張島民證明上。";
const NO_ACCOUNT = "這張島民證明現在沒有任何帳號";
const TERMS = <a href="/terms#display">使用條款「帳號顯示設定」</a>;
const stoppedWords = (stop: DisplayStop): string => stop === "account_owner" ? OWNER_STOPPED : STOPPED;

function hiddenTitle(card: PageCard): string {
  if (currentRedacted(card)) return "這個帳號名稱已停止公開。";
  const stop = currentStop(card);
  return stop === undefined ? NO_ACCOUNT : stoppedWords(stop);
}

function OwnerStopCount({ card }: { card: PageCard }): ReactElement | null {
  const count = [...(card.displayStops?.values() ?? [])].filter((stop) => stop === "account_owner").length;
  return count === 0 ? null : <p className="small">這張卡片宣告過的帳號中，有 {thousands(count)} 個設定不顯示在這張島民證明上</p>;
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


/**
 * The line right under the card when the last card proof is more than
 * RECENT_DAYS before today, by Taiwan's date: the days the home page's count
 * of recent cards looks back too (proof-page.md, section 1). None otherwise.
 */
function StaleLine({ card, today }: { card: PageCard; today: number }): ReactElement | null {
  return overThreeMonths(card, today) ? <p className="stale">上次用自然人憑證簽署是 {today - card.lastCardProof} 天前，超過建議的三個月</p> : null;
}

/** The two facts checked on the day of the last card proof, each after a check mark (proof-page.md, section 3). */
const CHECKED_FACTS = ["本國國民的自然人憑證，有效", "在 Threads 只對應這個帳號"] as const;

/**
 * Section 3 of one card: the last card proof, the two facts checked that
 * day, every valid record of the card on Threads, newest first, and the
 * advice. On a card that gives its place to no account (section 5), the
 * line of the latest withdrawal comes under the last card proof instead,
 * and the checked facts and the advice are left out: the account the second
 * fact speaks of is gone. An account no longer shown is written 〔已隱去的帳號〕.
 */
function LastCardProofAndRecord({ card, today }: { card: PageCard; today: number }): ReactElement {
  const rows = card.history.filter((row) => row.platform === PLATFORM);
  const giving = visibleAccount(card) !== null;
  // The account of the latest withdrawal on Threads, if there is one.
  const withdrawn = declaredAccount(card) === null && !currentRedacted(card) ? (rows.find((row) => row.kind === "withdraw")?.before ?? null) : null;
  const withdrawnStop = withdrawn === null ? undefined : card.displayStops?.get(withdrawn);
  return (
    <section className="last">
      <p className="when">上次用自然人憑證簽署：{daysAgo(card.lastCardProof, today)}<span className="date">（{formatDay(card.lastCardProof)}）</span></p>
      {giving && (
        <>
          <p className="checked">那一天檢查過：</p>
          <ul className="checks">
            {CHECKED_FACTS.map((fact) => <li key={fact}>{raw(TICK_SVG)}{fact}</li>)}
          </ul>
        </>
      )}
      {withdrawn !== null && (withdrawnStop !== undefined
        ? <p className="small">{stoppedWords(withdrawnStop)} {TERMS}</p>
        : <p className="small">持卡人在那一天停用了這張島民證明，當時寫的是 Threads 的 @{withdrawn}。</p>)}
      <h2 className="records">這張島民證明的紀錄</h2>
      <ol className="log">
        {rows.map((row, i) => (
          <li key={i}><time>{formatDay(row.date)}</time> <span>{recordWords(row, (name) => card.displayStops?.has(name) ? "〔已隱去的帳號〕" : `@${name}`)}</span></li>
        ))}
      </ol>
      {giving && <p className="small advice">建議每三個月用自然人憑證簽署一次島民證明</p>}
    </section>
  );
}

/** The button of proof-page.md section 4: to the home page, not into getting one (the home page says what it takes). A link with the look of the shared main button (design/ui). */
const MINE_BUTTON = <p className="mine"><a className={buttonVariants({ size: "lg" })} href="/">我也要一張島民證明</a></p>;

/**
 * proof-page.md section 4, block 1: what this is, right under the card, for
 * whoever came from Threads not knowing.
 */
function WhatThisIs({ account }: { account: string }): ReactElement {
  return (
    <section className="what">
      <h2>這是什麼？</h2>
      <ul>
        <li>島民證明是有人用一張自然人憑證<strong>自願簽署</strong>的證明，表示這個 Threads 帳號是台灣人，並非 Threads 或政府核發的認證。</li>
        <li>島民證明<strong>無法確認 @{account} 這個帳號屬於簽署人</strong>，也不保證 @{account} 的言論、誠信、行為或交易安全。請勿僅憑這張證明交易或轉帳。</li>
        <li>一張自然人憑證<strong>只能對應一個 Threads 帳號</strong>，最多只能改 5 次。</li>
      </ul>
      {MINE_BUTTON}
    </section>
  );
}

/**
 * proof-page.md section 4, block 2: at the bottom, under both columns on a
 * desktop. A short ID of several cards has it without the button (section
 * 6), when one of them has an account.
 */
function Bottom({ shortId, button, accounts }: { shortId: string; button: boolean; accounts: readonly string[] }): ReactElement {
  const question = "這是你的 Threads 帳號，但這張島民證明不是你簽署的？";
  return (
    <section className="bottom">
      <p><a className="to-check" href="/check">完整的檢查方法</a></p>
      <p className="small yours">這是你的島民證明？<a href="/proof" data-count="start_card_proof">更新島民證明</a>・<a href={`/hang/${shortId}`}>放到 Threads 個人檔案上</a></p>
      {accounts.map((account, i) => (
        <p key={account} className="small"><span id={`owner-account-${i}`}>{accounts.length === 1 ? question : `@${account} ${question}`}</span><a className="owner-settings-link" href={ownerSettingsPath(account)} aria-describedby={`owner-account-${i}`}>看看你可以怎麼做</a></p>
      ))}
      {button && MINE_BUTTON}
    </section>
  );
}

/** proof-page.md section 4, block 3: the one line at the bottom of the other three cases (sections 5, 6 and 8), once on the page; no button. */
const ABOUT = (
  <section className="about">
    <p>島民證明是有人用一張自然人憑證自願簽署的證明，不是 Threads 或政府發的認證。　<a href="/">認識島民證明</a></p>
  </section>
);

/**
 * Sections 1 to 3 of one card, or section 5 for one that gives its place
 * to no account. On the page of one card with an account, `what` (section
 * 4, block 1) comes right under the card, before the profile. In this
 * order on a phone; on a desktop the card and what comes under it in the
 * left column, the profile and section 3 in the right (pages.css).
 * `nested` is one of several cards: its heading is not the page's. `faces`
 * has the face the card is drawn with. The card and the embedded profile
 * are the pieces other pages share, made with `html` (`raw`).
 */
function CardSections({ site, card, shortId, today, nested, what, faces }: { site: Site; card: PageCard; shortId: string; today: number; nested: boolean; what?: ReactElement; faces: Faces }): ReactElement {
  const account = visibleAccount(card);
  if (account !== null && !isThreadsUsername(account)) throw new Error("pages: a card has an account that is not a Threads username");
  if (account === null) {
    // The ordinal right above the title: a small line in the secondary colour.
    const title = hiddenTitle(card);
    return (
      <div className="first">
        <section className="claim withdrawn">
          <p className="ordinal">{ordinalOf(card)}</p>
          <OwnerStopCount card={card} />
          {nested ? <h2 className="title">{title}</h2> : <h1 className="title">{title}</h1>}
          {currentStop(card) !== undefined && <p>{TERMS}</p>}
        </section>
        <LastCardProofAndRecord card={card} today={today} />
      </div>
    );
  }
  const face = faces.get(card.scopedId) ?? ISLAND_FACE;
  return (
    <div className="first">
      <section className="claim">
        <OwnerStopCount card={card} />
        {raw(proofCard({ account, checkedOn: card.lastCardProof, ordinal: card.ordinal }, { heading: nested ? "h2" : "h1", face }))}
        <StaleLine card={card} today={today} />
        {faceCredit(face)}
      </section>
      {what}
      <section className="owner">
        <h2 className="ask">@{account} 的個人檔案上，有沒有這個連結？</h2>
        <p className="backlink">{site.host}/p/{shortId}</p>
        {raw(embed(account))}
        <p className="unless">如果沒有這個連結，代表 @{account} 沒有承認這張證明。</p>
        {raw(profileLine(account))}
      </section>
      <LastCardProofAndRecord card={card} today={today} />
    </div>
  );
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
    content = (
      <>
        <CardSections site={site} card={cards[0]!} shortId={shortId} today={today} nested={false} what={<WhatThisIs account={account} />} faces={faces} />
        <Bottom shortId={shortId} button accounts={[account]} />
      </>
    );
  } else if (cards.length === 1) {
    content = <><CardSections site={site} card={cards[0]!} shortId={shortId} today={today} nested={false} faces={faces} />{ABOUT}</>;
  } else {
    const starts = prefixes(cards.map((c) => c.scopedId));
    const accounts = [...new Set(cards.map(visibleAccount).filter((name) => name !== null))];
    content = (
      <>
        <section className="many">
          <h1 className="title">這個網址對到 {cards.length} 張自然人憑證</h1>
          <p className="small">它們的島民編號開頭 10 個字元碰巧相同，彼此沒有關聯。</p>
        </section>
        {cards.map((card, i) => (
          <article key={card.scopedId} className="one-of-many">
            <p className="prefix">島民編號 <span className="id">{starts[i]!}</span> 開頭</p>
            <CardSections site={site} card={card} shortId={shortId} today={today} nested faces={faces} />
          </article>
        ))}
        {accounts.length > 0 && <Bottom shortId={shortId} button={false} accounts={accounts} />}
        {ABOUT}
      </>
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
  const content = await fromReact(
    <>
      <section className="missing">
        <h1 className="title">找不到這張島民證明</h1>
        <p><span className="typed">{site.host}/p/{typed}</span> 沒有對到任何一張自然人憑證。請確認網址有沒有抄錯。</p>
        <p>如果你是從某個帳號的個人檔案點進來的，請留意這張島民證明並不存在。</p>
        <p><a href="/proof-log#q">查一個 Threads 帳號</a></p>
      </section>
      {ABOUT}
    </>,
  );
  return { title: "找不到這張島民證明", kind: "proof-missing", noindex: true, content };
}
