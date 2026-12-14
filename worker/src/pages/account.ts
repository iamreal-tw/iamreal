// The page of a Threads account: design/copy/account-page.md. The markup was
// the Go backend's (e159ab9:server/pages/templates/account.html,
// account-not-a-name.html). This file only turns data into HTML; the Worker
// (src/visitor.ts) reads the address and the proof log.
import { Fragment, type ReactElement, type ReactNode, createElement as h } from "react";
import { formatDay } from "iamreal-protocol/date.ts";
import { shortId } from "iamreal-protocol/scoped-id.ts";
import type { CardsOfAccount } from "../page-data.ts";
import { ownerSettingsEntry } from "./display-stops.ts";
import { Html, html } from "./html.ts";
import type { Document } from "./layout.ts";
import { fromReact } from "./react.ts";
import { daysAgo, embed, isThreadsUsername, prefixes, profileLine } from "./proof.ts";

/**
 * The longest account, in characters, written at the full size on the first
 * screen of the page of an account (design/DESIGN.md, 字: 76 and 48 pixels,
 * about as many characters as fill the column on a desktop and the width of
 * a phone); a longer one is written one size smaller, so that it stays on
 * one line where it can. The page of a card writes its account on the card,
 * in the card's own sizes (proof-card.ts).
 */
const LONG_ACCOUNT = 12;

/** The account as the first screen of the page of an account writes it: the largest words, one size smaller when it is long. */
function accountName(account: string): ReactElement {
  return h("span", { className: account.length > LONG_ACCOUNT ? "account long" : "account" }, `@${account}`);
}

function noCards(owner: CardsOfAccount["owner"]): ReactElement {
  return owner === undefined
    ? h(Fragment, null, h("p", { className: "count" }, "現在沒有島民證明寫著這個帳號。"), "\n", h("p", { className: "small" }, "名稱要和 Threads 上的完全相同。"))
    : h("p", { className: "count" }, "目前沒有可顯示的島民證明。");
}

export function noAccountCards(owner: CardsOfAccount["owner"]): Promise<Html> {
  return fromReact(noCards(owner));
}

/** The heading and what the account's owner has set, if anything: the top of both layouts. */
function accountHeading(username: string, owner: CardsOfAccount["owner"]): ReactNode {
  return h(Fragment, null,
    h("h1", { className: "title" }, h("span", { className: "line" }, "Threads 的"), "\n", accountName(username)),
    owner === undefined ? null : h(Fragment, null, "\n", h("p", null, "這個帳號於 ", h("time", null, owner.date), ` ${owner.only === null ? "設定不顯示在任何島民證明上" : "設定只顯示在指定的一張島民證明上"}。`)),
    "\n");
}

/**
 * The page of the account `username` on Threads (in its one spelling): the
 * cards that give their place to it now (sections 1 to 3). Laid out as the
 * page of a card: the account and the count, then the profile, embedded
 * once and only when there is a card to compare it with, then the list,
 * which only grows; on a desktop the list in the right column (pages.css).
 * The account's own parts are React written on the server (./react.ts); the
 * profile and the line to the owner's settings are the pieces the page of a
 * card has too.
 */
export async function accountPage(username: string, { today, cards, owner }: CardsOfAccount): Promise<Document> {
  if (!isThreadsUsername(username)) throw new Error("pages: the account is not in the Threads format");
  let content: Html;
  if (cards.length === 0) {
    content = await fromReact(h("section", { className: "lookup" }, accountHeading(username, owner), noCards(owner)));
  } else {
    const starts = prefixes(cards.map((c) => c.scopedId));
    const claim = await fromReact(
      h("section", { className: "claim" },
        accountHeading(username, owner),
        h("p", { className: "count" }, `現在有 ${cards.length} 張島民證明寫著這個帳號。`),
        "\n",
        h("p", { className: "small" }, "本網站無法阻止有人填上別人的帳號，張數不代表支持或連署。")),
    );
    const list = await fromReact(
      h("section", { className: "card-list" },
        h("ul", { className: "cards" },
          cards.map((c, i) =>
            h("li", { key: c.scopedId },
              h("p", { className: "id-line" },
                h("span", null, "島民編號 ", h("span", { className: "id" }, starts[i]!), " 開頭"),
                " ",
                h("a", { href: `/p/${shortId(c.scopedId)}` }, "看這張島民證明")),
              h("p", { className: "meta" },
                h("span", null, `${formatDay(c.since)} 起`),
                " ",
                h("span", null, `上次用自然人憑證簽署：${daysAgo(c.lastCardProof, today)}（${formatDay(c.lastCardProof)}）`)))))),
    );
    content = html`<div class="first">
${claim}
<section class="owner">
<h2 class="ask">個人檔案上有哪一張的連結，才代表 @${username} 承認那一張。</h2>
${embed(username)}
${profileLine(username)}
</section>
${list}
</div>`;
  }
  return { title: `Threads 的 @${username}`, kind: "account", noindex: true, content: html`${content}<section class="bottom">${ownerSettingsEntry(username, owner !== undefined)}</section>` };
}

/** A name that cannot be a Threads username (section 4). It does not write the name, and has no link preview. */
export async function notAName(): Promise<Document> {
  const content = await fromReact(
    h("section", { className: "missing" },
      h("h1", { className: "title" }, "Threads 沒有這樣的帳號名稱"),
      "\n",
      h("p", null, "Threads 的帳號名稱只有英文字母、數字、句點和底線。"),
      "\n",
      h("p", null, h("a", { href: "/proof-log#q" }, "查一個 Threads 帳號"))),
  );
  return { title: "Threads 沒有這樣的帳號名稱", kind: "account-not-a-name", noindex: true, preview: false, content };
}
