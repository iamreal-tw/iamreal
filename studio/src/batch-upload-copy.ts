// See design/copy/studio.md, "一次上傳多張卡面".
export const BATCH_UPLOAD_COPY = {
  drop: "將圖檔拖到這裡，或選擇圖檔。",
  submit: "上傳所選圖檔",
  select: "選取 {file}",
  remove: "移除",
  removeFile: "移除 {file}",
  confirm: "確認轉檔",
  confirmFile: "確認 {file} 的轉檔結果",
  ready: "可上傳，送出後會再檢查。",
  needsConfirmation: "確認轉檔結果後，這張圖會自動勾選。",
  checkingQuota: "正在查詢可上傳的名額。",
  quota: "還可新增 {drafts} 件草稿，今天還可上傳 {today} 次。",
  quotaUnavailable: "目前查不到可上傳的名額，請重新查詢。",
  chooseFewer: "選取的圖檔數量超過可上傳的名額，請取消勾選部分圖檔。",
  quotaBlocked: "目前沒有可用的上傳名額。",
  uploading: "正在上傳。",
  saved: "已建立草稿。",
  open: "開啟草稿",
  deleted: "這件草稿已刪除。",
  unknown: "尚未確認是否已建立草稿。請按「查詢結果」。",
  notSaved: "目前查不到這件草稿。",
  lookup: "查詢結果",
  retry: "重試上傳",
  refreshQuota: "重新查詢名額",
  summary: "已建立 {saved} 件草稿。",
  noneSaved: "這次沒有建立草稿。",
  wallUnavailable: "作品清單未能更新，你仍可在上傳結果按「開啟草稿」。",
} as const;

// See design/copy/studio.md, "整批選擇系列".
export const BATCH_SERIES_COPY = {
  add: "新增作品",
  addTo: "在「{series}」系列中新增作品",
  label: "這批作品的系列（選填）",
  existing: "如果你只有一個同名系列，新草稿會加入該系列。若有多個，請從清單選擇。",
  partial: "可在個別圖檔旁按「重試上傳」。",
} as const;
