// design/copy/privacy/05-connection-log.md, section 5.
import type { Section } from "./section.ts";

export const CONNECTION_LOG: Section = {
  heading: "連線紀錄",
  paragraphs: [
    "伺服器只會將已計入送出次數上限的證明請求寫入連線紀錄，保存 31 天後自動刪除。紀錄包含 IP 位址等連線資訊、送出結果及臨時裝置編號。成功時可對照公開證明紀錄。失敗時，送出的完整內容也由我們保存 31 天，不會公開，用來排查問題。這些連線紀錄只供我們的 Cloudflare 帳號擁有者查閱。這段期間，我們或依法調閱的機關可經電信業者查出紀錄是從哪條網路線路送出。",
    "我們只用 IP 位址限制請求、阻擋濫用及排查問題。IP 位址不會用來標記或移除公開紀錄。Cloudflare 後台另提供最近 31 天的抽樣連線資料，包含 IP 位址、網址和時間，也可能包含被限流的請求及公開檔案的下載。　連線紀錄的設計文件（ADR-0022）",
  ],
  links: { "連線紀錄的設計文件（ADR-0022）": "https://github.com/iamreal-tw/iamreal/blob/main/docs/adr/0022-connection-log-keeps-ip-for-31-days.md" },
};
