// design/copy/privacy/02-summary.md, section 2.
import type { Section } from "./section.ts";

export const SUMMARY: Section = {
  heading: "重點摘要",
  paragraphs: [
    "· 連維護者也無法從證明紀錄查出持卡人是誰。自然人憑證、公鑰、簽章和 PIN 碼留在你的裝置上。我們不蒐集身分證字號。以上資料若由你自行附在回饋裡，我們仍會收到。只有持卡人能用卡片算出島民編號。\n· 宣告的 Threads 帳號會永久公開。任何人都能下載保存證明紀錄，並獨立驗證。\n· 宣告無法刪除，只能收回。收回後，原本的紀錄仍然公開。\n· 用自然人憑證簽署時，連線紀錄會保存 IP 位址 31 天。Cloudflare 後台也提供最近 31 天的抽樣連線資料。這段期間，我們或依法調閱的機關可經電信業者查出紀錄是從哪條網路線路送出。",
  ],
  boldPoints: true,
};
