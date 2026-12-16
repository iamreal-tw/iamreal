// design/copy/privacy/02-main.md, section 2: the six questions the page
// answers first (#1797), each a heading of the page and its paragraph; then
// the line to the two sections a designer and a sender of feedback read first.
import { CONTACT } from "./contact.ts";

/** A question of the main text, and its answer. */
export interface Question {
  readonly question: string;
  readonly answer: string;
}

export const MAIN: readonly Question[] = [
  {
    question: "簽署後，哪些資料會公開？",
    answer: "你填寫的 Threads 帳號名稱預設永久公開，任何人都能下載簽署紀錄，查到同一張卡片先後填過哪些帳號。停用島民證明後，原有紀錄仍會保留。",
  },
  {
    question: "簽署時，看得出我是誰嗎？",
    answer: "簽署時，我們不蒐集你的身分證字號，你的自然人憑證、公鑰、卡片簽章和 PIN 碼也都只在你的裝置上使用。即使是維護者，也無法單憑公開的證明紀錄查出持卡人的身分。",
  },
  {
    question: "簽署時會留下哪些連線紀錄？",
    answer: "送出的證明請求一旦計入次數，我們就會將 IP 位址保存 31 天。這段期間內，我們可連結同一台裝置上的簽署紀錄，我們或依法調閱的機關也可經由電信業者查出送出請求的網路線路。",
  },
  {
    question: "瀏覽網站時，誰看得到我的連線？",
    answer: "Cloudflare 代管本網站，看得到你的連線，資料可能存放在台灣以外。當頁面載入 Threads 個人檔案時，Threads 會知道你的 IP 位址，以及你查看的是哪個帳號。",
  },
  {
    question: "可以關閉使用統計嗎？",
    answer: "網站和 App 會自動傳送使用統計，幫助我們找出使用上遇到的問題。這項統計無法關閉。",
  },
  {
    question: "我可以怎麼行使個資權利？",
    answer: `你可以寫信到 ${CONTACT}，要求查詢、閱覽自己的個人資料或取得複本。你也可以要求補充或更正資料、停止蒐集、處理或利用，或要求刪除資料。`,
  },
];

/** The main text's last line, its two sections' headings links to them (sections 16 and 12). */
export const READ_FIRST = {
  text: "註冊設計師帳號或送回饋之前，請先看「設計師的帳號」和「送回饋時，誰會看到我提供的資料？」。",
  links: { 設計師的帳號: "#designers", "送回饋時，誰會看到我提供的資料？": "#feedback" },
} as const;
