import { threadsProfileUrl } from "../face-list.ts";
import { html } from "./html.ts";

const PINNED_POST = /^https:\/\/www\.threads\.com\/@iamreal\.tw\/post\/[A-Za-z0-9_-]+\/?$/;

export function ownerSettingsEntry(postUrl?: string) {
  const post = postUrl !== undefined && PINNED_POST.test(postUrl)
    ? html`@iamreal.tw 的<a href="${postUrl}" rel="noreferrer">置頂貼文</a>`
    : html`<a href="${threadsProfileUrl("iamreal.tw")}" rel="noreferrer">@iamreal.tw</a> 的置頂貼文`;
  return html`<p class="small">如果寫有你帳號的島民證明不是你簽署的，就表示別人用自然人憑證簽署時填了你的帳號。要設定顯示範圍，請用該帳號公開回覆 ${post}。不公開的帳號請先改為公開，設定生效後可以改回不公開。公文和報案證明請透過<a href="/feedback">意見回饋表單</a>提供。</p>`;
}
