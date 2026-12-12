// The terms a designer agrees to when a work is submitted (#748, #770):
// The paragraphs match "條款" in design/face-terms.md word for word
// (test/copy.test.ts). This file holds no code of the Worker's
// runtime, so that the pages and the tests read it on their own.

export const TERMS: readonly string[] = [
  "作品的權利仍屬於你或原權利人。你仍可在原有權利範圍內展示、販售或授權他人使用作品。",
  "你同意授權島民證明的營運者（以下稱「我們」）在全球以非專屬方式使用卡面，用途限於島民證明服務的開發、測試、營運、展示、分享、推廣及技術整合。我們在上述用途內無須支付權利金。",
  "在上述用途內，我們可以透過網站、Android 與 iOS App、設計師後台、API、各社群平台、通訊軟體、官方帳號，以及日後新增且用於同一目的的媒介使用卡面。我們也可以把卡面用於島民證明卡、選卡面的畫面、連結預覽圖、截圖、應用程式商店的素材、廣告與行銷、媒體報導、教學、演講、展覽、不販售的宣傳印刷品及少量展示用的實體卡。",
  "為使卡面正常顯示並因應不同裝置及無障礙需求，我們可在必要範圍內裁切、縮放、壓縮、轉換格式、疊加帳號與其他文字、漸層及記號、裁切成圓角、製作預覽圖及縮圖，並加入反光、動畫等顯示效果。你同意在此範圍內不行使著作人格權。重大修改或改變作品原意，須另外取得你的同意。",
  "我們可在提供島民證明服務所需的範圍內，再授權主機服務商、內容傳遞網路（CDN）服務商、應用程式商店、社群平台、媒體、受我們委託製作宣傳素材的人及持卡人使用卡面。再授權不得超出原本約定的用途。島民證明的營運主體移轉時，本授權隨服務移轉，授權範圍不變。",
  "本授權不包括製作實體商品（前述不販售的宣傳印刷品及少量展示用的實體卡除外）、製作實體收藏卡或紀念卡、付費解鎖或販售卡面、進行聯名合作、製作周邊商品、將圖檔作為素材授權他人使用、販售原圖或訓練 AI 模型。這些用途須另外取得權利人的授權，報酬另行協商。",
  "你確認有權投稿和授權這件作品。這項確認也適用於共同創作、含有合法使用的素材或以 AI 輔助創作的作品。你也確認作品未侵害他人的著作權、商標、肖像、隱私等權利。我們可以請你說明權利來源。",
  "我們可能使用 AI 協助審查投稿作品。AI 協助審查不包括使用作品訓練 AI 模型。卡面是否上架，由島民證明決定。卡面設計規範是上架的最低要求，符合規範不保證上架。",
  "卡面上架時，作品名稱、以你的 Threads 帳號標示的署名及所屬系列會公開，圖檔也可從公開網址下載。設計師頁面的網址及公開清單使用設計師編號，將同一設計師帳號上架的卡面連在一起。若你在 Threads 更改帳號名稱，請回設計師後台更新。持卡人選用你的卡面，不代表你為該帳號背書。",
  "本授權至卡面下架時終止。你可以隨時要求下架，我們會在收到要求後 14 天內處理。下架後，我們不再將這張卡面用於新的宣傳，使用該卡面的島民證明會改用預設卡面。",
  "下架前已合法散布的內容原則上不受影響，例如已分享的截圖、其他平台已儲存的連結預覽圖或他人已合法下載的圖檔。因侵權、個人資料相關問題或法律要求而下架時，我們會依實際情況處理。",
];

/**
 * Which terms these are: the SHA-256 of their text, the paragraphs joined.
 * Kept with every submission (accounts.ts, `submitWork`), so that when the
 * terms change it can still be told which ones a designer agreed to
 * (README.md, "送審"). test/copy.test.ts holds it to the text.
 */
const REVIEW_TERMS_SHA256 = "e72cc348bb61cdeafc88b415115905b37fd2cc8e5a552986abe88e00322082d8";

export const TERMS_SHA256 = REVIEW_TERMS_SHA256;

export type PublicationTerms = { readonly paragraphs: readonly string[]; readonly hash: string };

/** Only the test build supplies the next edition until the coordinated cutover.
 * Neither a request field nor the review edition can enable publication. */
export async function publicationTerms(settings: object): Promise<PublicationTerms | null> {
  const { SELF_PUBLISH_TERMS_SHA256: hash, publicationText: paragraphs = TERMS } = settings as {
    SELF_PUBLISH_TERMS_SHA256?: string; publicationText?: readonly string[];
  };
  if (!hash || hash === REVIEW_TERMS_SHA256 || !paragraphs?.length) return null;
  const bytes = new TextEncoder().encode(paragraphs.join(""));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return hash === Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("") ? { paragraphs, hash } : null;
}
