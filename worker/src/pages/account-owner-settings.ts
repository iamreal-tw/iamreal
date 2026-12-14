import { formatDay } from "iamreal-protocol/date.ts";
import { shortId } from "iamreal-protocol/scoped-id.ts";
import { threadsProfileUrl } from "../face-list.ts";
import { DENY, ONLY, RESTORE } from "../owner-messages.ts";
import type { CardsOfAccount } from "../page-data.ts";
import { noAccountCards } from "./account.tsx";
import { OFFICIAL_THREADS_ACCOUNT, OWNER_SETTINGS_TITLE } from "./display-stops.ts";
import { html } from "./html.ts";
import { publicSiteRoot, type Document, type Site } from "./layout.ts";
import { type Faces, prefixes } from "./proof.ts";
import { proofCard } from "./proof-card.ts";

/** Only visible candidates are listed. A known link stays in the browser. */
export async function accountOwnerSettingsPage(site: Site, account: string, { cards, owner }: CardsOfAccount, faces: Faces): Promise<Document> {
  const ids = prefixes(cards.map(({ scopedId }) => scopedId));
  const root = publicSiteRoot(site);
  const candidates = cards.map((card, i) => {
    const path = `/p/${shortId(card.scopedId)}`;
    return { card, labelId: ids[i]!, path, message: ONLY.replace("（連結）", new URL(path, root).href) };
  });
  const hasCandidates = candidates.length > 0;
  const linkLabel = hasCandidates ? "島民證明的連結或島民編號" : "貼上你要顯示的那張島民證明的網址";
  const linkDescription = hasCandidates ? "owner-link-hint owner-link-error" : "owner-link-error";

  const content = html`<h1 class="title" id="owner-settings-title">${OWNER_SETTINGS_TITLE}</h1>
<p class="settings-account">@${account}</p>
<div data-owner-settings>
${hasCandidates ? html`` : await noAccountCards(owner)}
<div data-owner-choices hidden>
<fieldset class="settings-scope" aria-labelledby="owner-settings-title">
<label><input type="radio" name="scope" value="none"> <span>不讓任何一張顯示我的帳號</span></label>
<label><input type="radio" name="scope" value="only"> <span>只讓這一張顯示我的帳號</span></label>
${owner === undefined ? html`` : html`<label><input type="radio" name="scope" value="clear"> <span>恢復顯示我的帳號</span></label>`}
</fieldset>
<fieldset class="settings-proofs" data-owner-proofs hidden>
${hasCandidates ? html`<legend>選擇你自己簽署的那張島民證明</legend>
<ul>
${candidates.map(({ card, labelId, path, message }) => html`<li>
${card.ordinal === undefined ? html`` : proofCard({ account, checkedOn: card.lastCardProof, ordinal: card.ordinal }, { heading: "h2", face: faces.get(card.scopedId), lazy: true })}
<label><input type="radio" name="proof" value="${labelId}" data-message="${message}"> <span>島民編號 <b class="id">${labelId}</b> 開頭<br><span class="small">上次用自然人憑證簽署：<time>${formatDay(card.lastCardProof)}</time></span></span></label>
<p><a href="${path}" aria-label="查看這張島民證明（${labelId}）">查看這張島民證明</a></p>
</li>`)}
</ul>` : html``}
<label class="settings-link">${linkLabel}
<input type="text" data-owner-link data-prefix="${root}p/" data-message="${ONLY}" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="${linkDescription}"></label>
${hasCandidates ? html`<p class="small" id="owner-link-hint">找不到你簽署的那一張？即使帳號已經隱去，也可以貼上那張島民證明的網址。</p>` : html``}
<p class="small" id="owner-link-error" role="status" hidden>請輸入本網站的島民證明連結或島民編號。</p>
</fieldset>
</div>
<div class="settings-result" data-owner-result>
<div data-owner-fallback>
<blockquote class="settings-message" data-owner-deny>${DENY}</blockquote>
${candidates.map(({ message }) => html`<blockquote class="settings-message">${message}</blockquote>`)}
<blockquote class="settings-message">${ONLY}</blockquote>
${owner === undefined ? html`` : html`<blockquote class="settings-message" data-owner-clear>${RESTORE}</blockquote>`}
</div>
<div class="settings-copy">
<blockquote class="settings-message" data-owner-message hidden></blockquote>
<div class="settings-copy-actions">
<button type="button" class="button" data-owner-copy data-copied="已複製" hidden>複製私訊文字</button>
<span class="settings-status" data-owner-status role="status"></span>
</div>
</div>
<p class="settings-confirmation">請用你的 Threads 帳號送出這段私訊，我們會確認訊息來自你的帳號後再設定。</p>
<p><a href="${threadsProfileUrl(OFFICIAL_THREADS_ACCOUNT)}" rel="noreferrer">到 Threads 私訊 @${OFFICIAL_THREADS_ACCOUNT}</a></p>
</div>
</div>`;
  return { title: OWNER_SETTINGS_TITLE, kind: "account-owner-settings", noindex: true, script: true, content };
}
