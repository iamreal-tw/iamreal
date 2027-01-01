// design/copy/privacy/13-others-who-see.md, section 13.
import type { Section } from "./section.ts";

export const OTHERS_WHO_SEE: Section = {
  heading: "其他看得到資料的對象",
  paragraphs: [
    "· 所有人都可下載保存公開的驗證資料，包括證明紀錄、廢止清冊存檔、每天的指紋，以及程式碼。公開的指紋也另存一份在獨立的 GitHub 程式庫。",
    "· Cloudflare 代管服務並看得到連線。GitHub Actions 和 AWS 處理公開證明紀錄、帳號顯示設定檔及廢止清冊存檔的副本，見上方「Cloudflare」。",
    "· 內政部提供公開的廢止清冊。我們不向內政部傳送持卡人的資料。電腦上的內政部讀卡元件在裝置上經手自然人憑證、PIN 碼、待簽內容和簽章。網頁在同一台電腦上把 PIN 碼交給元件，不經過網路或伺服器。我們沒有檢查過元件會不會另行保存或傳送這些資料。",
    "· Threads 會收到瀏覽器載入個人檔案的請求，見上方「訪客：瀏覽島民證明時」。",
    "· Apple 和 Google 透過商店蒐集安裝、版本使用與當機資料。當機報告只來自同意分享的人，我們看得到報告，但不知道是誰。資料依 Apple 的隱私權政策和 Google 的隱私權政策處理。",
    "· Anthropic 可能收到回饋文字、截圖及隨附資料。Gmail 保存你寄來的信、我們回覆的信及往來的電子郵件地址。見上方「送回饋時，誰會看到我提供的資料？」。",
  ],
  links: { "Apple 的隱私權政策": "https://www.apple.com/legal/privacy/", "Google 的隱私權政策": "https://policies.google.com/privacy" },
};
