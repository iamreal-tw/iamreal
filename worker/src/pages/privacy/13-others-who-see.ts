// design/copy/privacy/13-others-who-see.md, section 13.
import type { Section } from "./section.ts";

export const OTHERS_WHO_SEE: Section = {
  heading: "其他看得到資料的對象",
  paragraphs: [
    "· 所有人：證明紀錄、廢止清冊的存檔、每天的指紋和程式碼都公開。",
    "· Cloudflare：看得到所有連線，見上方「Cloudflare」。",
    "· 內政部：伺服器從內政部下載公開的廢止清冊。我們不會把任何持卡人的資料傳送給內政部，也沒有持卡人的姓名、身分證字號或自然人憑證可以傳送（你自己附在回饋裡的除外）。",
    "· 內政部的讀卡元件：在電腦上過卡時，讀取卡片上的自然人憑證和請卡片簽章，都透過你電腦上的內政部讀卡元件，和其他使用自然人憑證的網站相同。元件會經手你的自然人憑證、你輸入的 PIN 碼、要簽章的內容和卡片的簽章。這些都在你自己的電腦上：網頁把 PIN 碼交給元件時不經過網路，也不經過伺服器。我們沒有檢查過元件是否會留存或傳送這些資料。",
    "· Threads：我們不和 Threads 交換資料。島民證明的頁面會向 Threads 載入個人檔案，見上方「訪客：瀏覽島民證明時」。",
    "· Apple 和 Google：app 從 App Store、Google Play 安裝。商店自行蒐集安裝數、各版本的使用量和當機報告；當機報告只來自在手機設定中同意分享的人，我們看得到報告，但不知道是誰。這些資料依照 Apple 的隱私權政策和 Google 的隱私權政策處理。",
    "· Anthropic：我們處理回饋時，可能把回饋的文字，包括你填的電子郵件地址、送出時自動帶上的資料和收到的時間，傳送給 Anthropic 的 AI 工具 Claude，但不傳送你附上的截圖，見上方「回饋」。",
    "· 來信：你寄來的信、我們回覆你的回饋時往來的信件，以及你的電子郵件地址，都保存在我們的信箱（Gmail）中。",
  ],
  links: { "Apple 的隱私權政策": "https://www.apple.com/legal/privacy/", "Google 的隱私權政策": "https://policies.google.com/privacy" },
};
