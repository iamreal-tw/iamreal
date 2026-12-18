// The terms a designer agrees to when a work is submitted (#748, #770):
// The paragraphs match "條款" in design/face-terms.md word for word
// (test/copy.test.ts). This file holds no code of the Worker's
// runtime, so that the pages and the tests read it on their own.

import { REVIEW_TERMS_SHA256, publicationEdition } from "../../worker/src/studio-listing.ts";

export const TERMS: readonly string[] = [
  "作品的權利仍屬於你或原權利人。你仍可在原有權利範圍內展示、販售或授權他人使用作品。",
  "你同意授權島民證明的營運者（以下稱「我們」）在全球以非專屬方式使用卡面，用途限於島民證明服務的開發、測試、營運、展示、分享、推廣及技術整合，以及供外部服務在顯示島民證明時使用。我們在上述用途內無須支付權利金。",
  "在上述用途內，我們可以透過網站、Android 與 iOS App、設計師後台、API、各社群平台、通訊軟體、官方帳號，以及日後新增且用於同一目的的媒介使用卡面。我們也可以把卡面用於島民證明卡、選卡面的畫面、連結預覽圖、截圖、應用程式商店的素材、廣告與行銷、媒體報導、教學、演講、展覽、不販售的宣傳印刷品及少量展示用的實體卡。",
  "為使卡面正常顯示並因應不同裝置及無障礙需求，我們可在必要範圍內裁切、縮放、壓縮、轉換格式、疊加帳號與其他文字、漸層及記號、裁切成圓角、製作預覽圖及縮圖，並加入反光、動畫等顯示效果。你同意在此範圍內不行使著作人格權。重大修改或改變作品原意，須另外取得你的同意。",
  "我們可在提供島民證明服務所需的範圍內，再授權主機服務商、內容傳遞網路（CDN）服務商、應用程式商店、社群平台、媒體、受我們委託製作宣傳素材的人及持卡人使用卡面。再授權不得超出原本約定的用途。外掛及其他外部服務可以在顯示島民證明時使用和顯示卡面，但須標示署名、連回該島民證明，且不得將卡面用於其他用途。島民證明的營運主體移轉時，本授權隨服務移轉，授權範圍不變。",
  "本授權不包括製作實體商品（前述不販售的宣傳印刷品及少量展示用的實體卡除外）、製作實體收藏卡或紀念卡、付費解鎖或販售卡面、進行聯名合作、製作周邊商品、將圖檔作為素材授權他人使用、販售原圖或訓練 AI 模型。這些用途須另外取得權利人的授權，報酬另行協商。",
  "你確認有權投稿和授權這件作品。這項確認也適用於共同創作、含有合法使用的素材或以 AI 輔助創作的作品。你也確認作品未侵害他人的著作權、商標、肖像、隱私等權利。我們可以請你說明權利來源。",
  "你送審後，我們會逐件審核作品、作品名稱和署名，通過後才上架。送審本身不會公開作品；作品被退回或你撤回送審時，我們也不會公開它。但作品在上架過程中途失敗時，部分資料和圖檔可能已經公開。我們可能使用 AI 協助審查投稿作品。AI 協助審查不包括使用作品訓練 AI 模型。卡面是否上架，由島民證明決定。卡面設計規範是上架的最低要求，符合規範不保證上架。",
  "卡面上架時，作品名稱、題材分類、設計師編號和以你的 Threads 帳號標示的署名會公開，任何人都能從公開網址下載圖檔。設計師頁面的網址及公開清單使用設計師編號，將同一設計師帳號上架的卡面連在一起。公開清單只列出目前上架的卡面，顯示目前的作品名稱和署名。停止提供卡面或刪除設計師帳號後，仍在架的卡面會繼續列在清單上。卡面被禁止使用時，本網站會從清單移除這張卡面。我們無法收回他人已下載的清單或圖檔。若你在 Threads 更改帳號名稱，請回設計師後台更新。持卡人選用你的卡面，不代表你為該帳號背書。",
  "你可以隨時停止提供自己的卡面，即使仍有人使用。停止提供後，其他持卡人不能再選用這張卡面。目前使用這張卡面的島民證明可以繼續顯示這張卡面；持卡人換成其他卡面後，就無法再選回。你可以恢復提供自己停止提供的卡面，恢復後持卡人可以再選用。我們也可以停止或恢復提供卡面；由我們停止提供的卡面，你無法自行恢復。停止提供和恢復提供都沿用本授權，不必重新確認。",
  "卡面停止提供或被禁止使用期間，本授權仍然有效，涵蓋既有的島民證明繼續顯示這張卡面、我們保存圖檔，以及日後恢復提供或解除禁止。停止提供後，我們不再將這張卡面用於新的宣傳。你刪除設計師帳號或帳號被我們停用時，你上架的卡面都會停止提供，已被禁止使用的卡面維持禁止。本授權繼續適用於既有的使用。",
  "我們查核疑慮或檢舉後，或依法律要求，可以禁止使用卡面。禁止期間，使用這張卡面的島民證明都改顯示預設卡面，持卡人原本的選擇會保留，其他持卡人也不能選用這張卡面。我們會停止從公開網址提供圖檔，並在私有儲存空間保留一份副本，僅供解除禁止時重新從公開網址提供。私有圖檔不會自動刪除。若其他卡面仍使用同一圖檔，圖檔仍可從原網址下載，快取中的副本也可能暫時仍可下載。你可以在設計師後台查看禁止使用的原因，並透過隱私權說明所列的聯絡信箱請我們重新查核。解除禁止後，持卡人沒有改選其他卡面的島民證明，會再次顯示這張卡面；這張卡面是否提供選用，維持禁止前的狀態。",
  "如果你要終止本授權，請透過隱私權說明所列的聯絡信箱提出，已刪除帳號時也一樣。我們確認你是權利人後，會在收到要求後 14 天內停止提供並禁止使用這張卡面，使用這張卡面的島民證明都改顯示預設卡面。授權終止後，這張卡面不會再恢復提供或解除禁止，我們也會刪除私有圖檔，法律要求保留時除外。",
  "停止提供、禁止使用或授權終止前已合法散布的內容，原則上不受影響，例如已分享的截圖、其他平台已儲存的連結預覽圖或他人已合法下載的圖檔。",
];

/**
 * Which terms these are: the SHA-256 of their text, the paragraphs joined.
 * Kept with every submission (accounts.ts, `submitWork`), so that when the
 * terms change it can still be told which ones a designer agreed to
 * (README.md, "送審"). test/copy.test.ts holds it to the text.
 */
export const TERMS_SHA256 = REVIEW_TERMS_SHA256;

export const hex = (bytes: ArrayBuffer): string => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

export type PublicationTerms = { readonly paragraphs: readonly string[]; readonly hash: string };

/** Only the test build supplies the next edition until the coordinated cutover.
 * Neither a request field nor the review edition can enable publication. */
export async function publicationTerms(settings: object): Promise<PublicationTerms | null> {
  const hash = publicationEdition(settings);
  if (!hash) return null;
  const { publicationText: paragraphs = TERMS } = settings as { publicationText?: readonly string[] };
  if (!paragraphs.length) return null;
  const bytes = new TextEncoder().encode(paragraphs.join(""));
  return hash === hex(await crypto.subtle.digest("SHA-256", bytes)) ? { paragraphs, hash } : null;
}
