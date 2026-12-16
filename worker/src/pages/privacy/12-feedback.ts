// design/copy/privacy/12-feedback.md, section 12.
import type { Section } from "./section.ts";

export const FEEDBACK: Section = {
  heading: "送回饋時，誰會看到我提供的資料？",
  id: "feedback",
  paragraphs: [
    "我們蒐集回饋文字、選填的截圖及電子郵件地址、收到回饋的時間，以及隨附的裝置與軟體資訊，用來排查問題、改進服務和回覆你。伺服器只用 IP 位址限制請求，不把 IP 位址與回饋一起保存。",
    "回饋不會自動附上可對應到一次簽署的編號。從錯誤畫面開啟回饋時，內文可能預填請求編號，你可在送出前刪除。若保留，我們可能用它在連線紀錄中找到該次送出的島民編號和帳號。透過 Cloudflare 最近 31 天的抽樣資料，我們也可能依 IP 位址和時間把回饋對應到同一個 IP 位址的送出紀錄。",
    "網站與 App 會在送出前移除截圖檔內的拍攝資訊，但不會辨識或遮蔽畫面裡的個人資料。你可先自行遮蔽。",
    "我們在管理後台查閱回饋及截圖。回饋不公開，收到後 90 天自動刪除。你可以來信要求提早刪除。處理回饋時，我們可能將文字、電子郵件地址、隨附的裝置與軟體資訊和收到的時間交給 Anthropic 的 Claude，不會傳送截圖。Anthropic 依其條款保存收到的資料。維護者電腦上的 Claude 對話及 Gmail 中的往來信件也不受這 90 天的期限限制。",
    "我們若根據回饋在 GitHub 開公開的問題單（issue），會先改寫成不含個人資料的內容，回饋原文和截圖不會上傳。　回饋的 API 文件（英文）",
  ],
  links: { "回饋的 API 文件（英文）": "https://github.com/iamreal-tw/iamreal/blob/main/docs/api/feedback.md" },
};
