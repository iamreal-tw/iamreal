// The words of the two lists a maintainer decides on and of their dialog
// (design/copy/studio.md, "設計師帳號處理", "審核頁：沒有改動"), for the
// server’s pages and the browser’s script (review-ui/decisions.tsx) alike: this
// file touches no binding.
const TAIWAN_MS = 8 * 60 * 60 * 1000;

/** A time as the pages write it: Taiwan's (UTC+8, no summer time), to the minute. */
export const minuteOf = (time: number): string => new Date(time + TAIWAN_MS).toISOString().slice(0, 16).replace("T", " ");

export const DECISION_COPY = {
  change: "確認更換 Threads 帳號",
  reject: "確定要拒絕這筆申請嗎？",
  disable: "確定要停用這個設計師帳號嗎？",
  busy: "處理中…",
  unknown: "無法確認處理結果，請先重新查詢。",
  retry: "重新查詢",
  unread: "目前無法讀取清單，請重新查詢。",
  refreshed: "已重新查詢，請核對最新清單。",
  confirmed: "已確認 Threads 帳號。",
  rejected: "已拒絕申請，這組代碼已失效。",
  disabled: "已停用設計師帳號。",
  previous: "上次核對的內容",
  close: "關閉",
};

/** What a page of 沒有改動 says (design/copy/studio.md, "審核頁：沒有改動"). */
export const REVIEW_PROBLEMS = {
  registration_changed: "這筆申請已處理、代碼已更換或過期，或 Threads 帳號已由另一個設計師帳號確認。請回到清單重新查看。",
  registration_not_mailed: "Threads 帳號已確認，但通知信沒有寄出。",
  change_unavailable: "設計師後台目前無法確認新帳號是否已寫入公開清單。設計師可在後台重試同一個 Threads 帳號。",
  change_no_proof: "新帳號沒有有效的島民證明，本次更換未完成。",
  not_listed: "設計師帳號資料已變更，或帳號已不在清單中。",
  not_confirmed: "請先勾選「確定停用這個帳號」。",
  not_in_review: "這件作品已經不在待審的清單裡。",
  changed: "打開這件作品的頁面之後，作品有了變動。請回到清單重新查看。",
  withdrawn: "設計師已經撤回這件作品",
  return_not_mailed: "作品已經退回，但通知信沒有寄出。設計師登入後，可以在作品的頁面讀到理由。",
  not_approved: "這件作品已經不在「已通過審核、待核對的作品」的清單裡。",
  not_answered: "作品已通過審核，但目前無法確認是否已上架。請回到清單查詢上架結果。",
  list_not_mailed: "作品已經上架，但通知信沒有寄出。設計師登入後，可以在作品的頁面看到可以分享的連結。",
  threads_missing: "作品已通過審核。設計師的 Threads 帳號確認後，就可以上架。",
  not_kept: "作品已經上架，但設計師的帳號在上架的同時停用了，所以設計師後台沒有這件作品的紀錄，也沒有寄信。要下架這張卡面，請到管理後台。",
  close_unconfirmed: "帳號沒有停用，請再試一次。",
} as const;
export type ReviewProblem = keyof typeof REVIEW_PROBLEMS;

export const REVIEW_CSS = `
.review:has(#review-list) { max-width: 70rem; }
.decisions { list-style: none; padding: 0; margin: 16px 0; border-top: 1px solid var(--line); }
.decisions > li, .decisions .facts { display: grid; gap: 12px; align-items: center; }
.decisions > li { padding: 16px 0; border-bottom: 1px solid var(--line); grid-template-columns: minmax(0, 1fr) auto; }
.decisions .facts { grid-template-columns: 1.2fr 1fr 1.15fr; }
.decisions p, .decisions h2, #decision .facts p, #decision .facts h2 { margin: 0; }
.review .facts strong, #decision .facts strong { font: bold 17px var(--font-mono); letter-spacing: .06em; }
#decision .note { color: var(--mute); font-size: var(--tool-size-small); }
.decisions form, .decision-actions { display: flex; gap: 8px; justify-content: end; }
.decisions .decision-result { grid-column: 1 / -1; border-left: 3px solid var(--you); padding: 8px 12px; }
.decisions .previous { background: var(--soft); padding: 12px; }
.decisions .previous > strong, .decisions .previous .facts { grid-column: 1 / -1; }
.decisions .previous .decision-result, .decisions .lookup .decision-result { grid-column: 1; }
.decisions .decision-result:focus { outline: 2px solid var(--ink); }
#decision { color: var(--ink); }
#decision > h2 { font-size: var(--tool-size-title); line-height: 1.5; margin: 0; }
#decision > .facts { margin: 16px 0; padding: 12px; background: var(--soft); }
#decision .facts p, #decision form p { margin-top: 8px; }
#decision .check { margin-top: 12px; }
#decision .decision-actions { margin-top: 20px; }
#decision [role=status]:empty { display: none; }
#decision button:disabled, .decisions button:disabled { opacity: .65; cursor: wait; }
@media (width < 1080px) {
  .decisions .facts { grid-template-columns: 1fr; gap: 4px; }
}
@media (width < 760px) {
  .decisions > li { grid-template-columns: minmax(0, 1fr); }
  .decisions form > button, .decision-actions > button { flex: 1; }
}
`;
