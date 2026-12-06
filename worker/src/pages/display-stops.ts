import { threadsProfileUrl } from "../face-list.ts";
import { html } from "./html.ts";

export const ownerSettingsEntry = html`<p class="small">想設定本網站如何顯示寫有你帳號的島民證明？請用該帳號回覆 <a href="${threadsProfileUrl("iamreal.tw")}" rel="noreferrer">@iamreal.tw</a> 的置頂貼文。無法回覆，或要提供公文或報案證明，請使用<a href="/feedback">意見回饋表單</a>。</p>`;
