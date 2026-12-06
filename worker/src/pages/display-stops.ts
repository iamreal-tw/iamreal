import { threadsProfileUrl } from "../face-list.ts";
import { html } from "./html.ts";

export const ownerSettingsEntry = html`<p class="small">這是你的帳號，但這張島民證明不是你簽署的？請用這個帳號私訊 <a href="${threadsProfileUrl("iamreal.tw")}" rel="noreferrer">@iamreal.tw</a>。要提供公文或報案證明，請使用<a href="/feedback">意見回饋表單</a>。</p>`;
