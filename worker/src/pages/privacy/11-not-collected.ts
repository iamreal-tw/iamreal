// design/copy/privacy/11-not-collected.md, section 11.
import type { Section } from "./section.ts";

export const NOT_COLLECTED: Section = {
  heading: "我們不蒐集的資料",
  paragraphs: [
    "· 身分證字號、姓名、出生日期\n· 自然人憑證本身，包括憑證序號和公鑰（伺服器只收到簽發它的是第幾代發證金鑰，見上方「持卡人：送出並公開的資料」）；卡片的簽章\n· PIN 碼\n· 你在 Threads 的登入資訊、密碼、私訊、追蹤名單。過卡不需要登入 Threads",
    "你自己寫在回饋裡的內容，以及你附上的截圖中出現的內容除外，見下方「回饋」。設計師填寫的 Threads 帳號、上傳的作品、系列名稱或既有帳號的署名含有本名時，我們會蒐集這個姓名，見下方「設計師的帳號」。",
  ],
};
