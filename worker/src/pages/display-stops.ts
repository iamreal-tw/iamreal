import { threadsProfileUrl } from "../face-list.ts";
import { DENY, RESTORE } from "../owner-messages.ts";
import { html } from "./html.ts";

export const OFFICIAL_THREADS_ACCOUNT = "iamreal.tw";
export const OWNER_SETTINGS_TITLE = "你要讓哪些島民證明顯示你的 Threads 帳號？";
export const OWNER_SETTINGS_SUFFIX = "/settings";
export const ownerSettingsPath = (account: string): string => `/threads/@${account}${OWNER_SETTINGS_SUFFIX}`;

export const ownerRequests = html`<ul class="dots">
<li>不想讓任何一張島民證明顯示你的帳號，請私訊「${DENY}」。</li>
<li>只想讓某一張島民證明顯示你的帳號，請在私訊裡貼上那一張的網址。之後想換成另一張，再私訊一次並貼上新的網址。即使帳號已經隱去，也可以直接貼上那一張的網址。</li>
<li>之後想讓島民證明恢復顯示你的帳號，請用同一個帳號私訊「${RESTORE}」。</li>
</ul>`;
export const ownerConfirmation = "我們會確認私訊來自這個帳號，再依你的要求設定。查詢頁會顯示設定和日期。";
export const publishedSettings = "任何人都能下載列有你的帳號、設定和設定日期的檔案。如果你指定只讓一張島民證明顯示你的帳號，檔案也會列出你指定的是哪一張。恢復顯示後，我們會從檔案中移除這筆設定。";
export const publicRecords = "設定不會更改島民證明的公開紀錄。";

export function ownerSettingsEntry(account: string) {
  return html`<p>有人在簽署島民證明時填了你的 Threads 帳號嗎？請用這個帳號私訊 <a href="${threadsProfileUrl(OFFICIAL_THREADS_ACCOUNT)}" rel="noreferrer">@${OFFICIAL_THREADS_ACCOUNT}</a>。你可以先<a href="${ownerSettingsPath(account)}">準備私訊文字</a>。</p>
${ownerRequests}
<p>${ownerConfirmation}</p>
<p>${publishedSettings}${publicRecords}</p>
<p>要提供正式文件，請使用<a href="/feedback">意見回饋表單</a>。</p>`;
}
