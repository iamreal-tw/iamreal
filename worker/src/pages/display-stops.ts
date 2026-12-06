import { html } from "./html.ts";

export function ownerSettingsEntry(postUrl: string | null) {
  const feedback = html`<a href="/feedback">意見回饋表單</a>`;
  if (postUrl === null) return html`<p class="small">如要設定本網站如何顯示寫有你帳號的島民證明，或提供公文或報案證明，請使用${feedback}。</p>`;
  return html`<p class="small">想設定本網站如何顯示寫有你帳號的島民證明？請用該帳號回覆 @iamreal.tw 的<a href="${postUrl}" rel="noreferrer">這則貼文</a>。無法回覆，或要提供公文或報案證明，請使用${feedback}。</p>`;
}
