// design/copy/privacy/06-cloudflare.md, section 6.
import type { Section } from "./section.ts";

export const CLOUDFLARE: Section = {
  heading: "Cloudflare",
  paragraphs: [
    "Cloudflare 代管本網站及設計師後台，看得到所有連線，資料可能存放在台灣以外。Cloudflare 依它的隱私權政策保存內部紀錄，期限由 Cloudflare 決定。Cloudflare 後台供我們查閱的是抽樣資料。",
    "我們透過 GitHub Actions 將公開的證明紀錄、帳號顯示設定檔和廢止清冊存檔複製至 Amazon Web Services（AWS）。正式網站的副本自上線起保存。回饋的其他保存位置見下方「送回饋時，誰會看到我提供的資料？」。",
  ],
  links: { 它的隱私權政策: "https://www.cloudflare.com/privacypolicy/" },
};
