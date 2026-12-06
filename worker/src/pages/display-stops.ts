import { threadsProfileUrl } from "../face-list.ts";
import { html } from "./html.ts";

export const ownerSettingsEntry = html`<p class="small">這是你的帳號，但這張島民證明不是你簽署的？請用這個帳號私訊 <a href="${threadsProfileUrl("iamreal.tw")}" rel="noreferrer">@iamreal.tw</a>，一則訊息寫完，例如：『我只允許我的帳號出現在這張島民證明上：（連結）』或『我不同意我的帳號出現在任何島民證明上』。要提供公文或報案證明，請使用<a href="/feedback">意見回饋表單</a>。</p>
<p class="small">設定生效後，任何人都能下載列有你的帳號和設定的公開檔案，其他程式可以依設定決定要顯示哪些島民證明。</p>`;
