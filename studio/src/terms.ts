// The terms a designer agrees to when a work is submitted (#748, #770):
// design/face-terms.md's, "條款", word for word, in paragraphs so that they
// can be read (test/copy.test.ts). This file holds no code of the Worker's
// runtime, so that the pages and the tests read it on their own.

export const TERMS: readonly string[] = [
  "卡面的著作權屬於設計師：設計師是這張卡面的著作人。設計師同意我們把這張卡面用在島民證明的網站和 app 上（包括島民證明卡、連結預覽圖和選卡面的畫面），以及介紹島民證明的圖文。",
  "卡面的名稱、設計師的署名、設計師編號和所屬的系列會和卡面一起公開。設計師編號是帳號建立時隨機產生的一組英文字母和數字，不是從電子郵件地址算出來的；同一個帳號上架的卡面都帶著同一個編號，任何人都看得出它們出自同一位設計師。設計師更改署名或刪除帳號之後，已經上架過的卡面仍然帶著這個編號。",
  "圖檔會存放在公開的網址上，任何人都下載得到，但其他人不能將圖檔另作他用。",
  "設計師可以隨時要求下架這張卡面；下架之後，用這張卡面的島民證明改為預設的卡面，但已經被其他平台存下的預覽圖，和別人已經下載的圖檔，不會跟著消失。",
  "設計師保證這是自己的作品，沒有侵害他人的權利。",
];

/**
 * Which terms these are: the SHA-256 of their text, the paragraphs joined.
 * Kept with every submission (accounts.ts, `submitWork`), so that when the
 * terms change it can still be told which ones a designer agreed to
 * (README.md, "送審"). test/copy.test.ts holds it to the text.
 */
export const TERMS_SHA256 = "ac31cd8bd376a5b9fed46e9e39bd8f3431306af858e08ce1a72426454b7c240b";
