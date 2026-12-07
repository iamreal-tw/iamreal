// The terms a designer agrees to when a work is submitted (#748, #770):
// The paragraphs match "條款" in design/face-terms.md word for word
// (test/copy.test.ts). This file holds no code of the Worker's
// runtime, so that the pages and the tests read it on their own.

export const TERMS: readonly string[] = [
  "作品的權利仍屬於你或原權利人。你仍可在原有權利範圍內展示、販售或授權他人使用作品。",
  "你同意授權島民證明的營運者（以下稱「我們」）在全球以非專屬方式使用卡面，用途限於島民證明服務的開發、測試、營運、展示、分享、推廣及技術整合。我們在上述用途內無須支付權利金。使用管道包括網站、App、應用程式商店、社群平台及其他用於上述目的的媒體或服務。我們也可在島民證明卡、連結預覽圖及介紹島民證明的圖文中使用卡面。",
  "為使卡面正常顯示，我們可在必要範圍內疊加文字或漸層、裁切圓角、調整尺寸及製作縮圖。你同意在此範圍內不行使著作人格權。重大修改須另外取得你的同意。",
  "我們可在提供島民證明服務所需的範圍內，再授權主機服務商、應用程式商店、社群平台及持卡人使用卡面，例如為了提供服務而儲存、傳送、顯示卡面，或讓持卡人分享自己的島民證明。島民證明的營運主體移轉時，本授權隨服務移轉，授權範圍不變。",
  "本授權不包括製作實體商品、付費解鎖或販售卡面、進行聯名合作、製作周邊商品、將圖檔作為素材授權他人使用、販售原圖或訓練 AI 模型。這些用途須另外取得權利人的同意。",
  "你確認有權投稿和授權這件作品。卡面是否上架，由島民證明決定。卡面設計規範是上架的最低要求，符合規範不保證上架。",
  "卡面上架時，作品名稱、以你的 Threads 帳號標示的署名及所屬系列會公開，圖檔也可從公開網址下載。設計師頁面的網址及公開清單使用設計師編號，將同一設計師帳號上架的卡面連在一起。若你在 Threads 更改帳號名稱，請回設計師後台更新。持卡人選用你的卡面，不代表你為該帳號背書。",
  "本授權至卡面下架時終止。你可以隨時要求下架，我們會在收到要求後 14 天內處理。下架後，使用該卡面的島民證明會改用預設卡面。下架前已合法散布的內容不受影響，例如已分享的截圖、其他平台已儲存的連結預覽圖或他人已合法下載的圖檔。",
];

/**
 * Which terms these are: the SHA-256 of their text, the paragraphs joined.
 * Kept with every submission (accounts.ts, `submitWork`), so that when the
 * terms change it can still be told which ones a designer agreed to
 * (README.md, "送審"). test/copy.test.ts holds it to the text.
 */
export const TERMS_SHA256 = "d47c90ec17298a81a716eb900081327ce4411cb4d9d338ed31ed12ee023498fd";
