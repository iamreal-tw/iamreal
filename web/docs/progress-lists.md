## 兩張清單和引擎的對應

讀取卡片（第 2 步）和進行中（第 5 步）逐項列出頁面正在做的事。引擎回報工作狀態時呼叫 `onProgress`（`src/flow.ts` 的 `Progress`），畫面把它對到清單的項目（`src/ui/messages.ts` 的 `READ_ITEMS`、`PROGRESS_ITEMS`）。事件只是回報，不改引擎檢查什麼、檢查的順序；流程停下之後不再有事件。

| 清單的項目 | 哪些事件都到了才算完成 | 引擎實際做的事 | 停在這裡的原因（`Stop`） |
|---|---|---|---|
| 連上內政部的元件 | `component` | 元件的視窗說準備好了（`hipki.ts`） | `card` `component_unreachable` |
| 找到讀卡機和卡片 | `certificates` | `GetUserCert` 回了憑證 | `card` `no_reader`、`no_card` |
| 讀取卡片上的憑證 | `certificates` | 同上 | `certificate` `no_certificate`；`card` `card_error`、`card_locked` |
| 檢查憑證 | `certificate` | `selectCertificate`：照電路的走法預先檢查、選出那一張 | `certificate` 的其他原因（含 `ambiguous_certificate`：兩張都通過） |
| 下載簽署島民證明需要的檔案 | `config`、`prepared`、`crl_started` | `GET /api/v1/config`（清冊可以多舊、平台表）；電路檔的 SHA-256；編譯瀏覽器的 WASM 引擎、串流驗證證明金鑰；嘗試從伺服器拿題目 | `server`（讀設定時，含平台表讀不懂）、`artifact`、`engine`（證明引擎啟動） |
| 確認這張卡片沒有被停用 | `crl`、`tree` | 清冊下載並驗過；建樹，序號不在樹裡 | `revocation`、`revoked`、`engine`（`operation: "tree"`） |
| （進行中）連線 | `challenge` | 讀卡時要的題目還能用就用它，否則再要一個（`HELD_CHALLENGE_MS`）；檢查題目；憑證和清冊用當下的日期再檢查 | `challenge_not_today`、`challenge_malformed`、`server`（要題目時）、`certificate` `expired`、`revocation` `crl_stale` |
| 卡片簽章 | `signed` | 卡片簽宣告碼，用憑證驗過 | `card`、`card_signature` |
| 準備證明所需的資料 | `witness` | 見證 Worker 完成計算並回傳 | `engine` |
| 產生證明 | `proved` | 算證明，公開輸入和裝置重建的相同 | `engine`、`proof_check` |
| 送出 | 流程成功，進入第 6 步或島民證明頁 | `POST /api/v1/records` | `server` 的送出錯誤 |

讀卡項目依序顯示。讀卡完成後，下載和檢查清冊各自顯示狀態，從 `crl_started` 開始顯示清冊檢查在進行中。下載數字取自解壓之前的證明金鑰串流（`onKeyDownload`）。下載列在整組檔案檢查完成時才打勾。最先發生的失敗寫在上表對應的項目下。尚在進行的金鑰下載、清冊請求和建樹會中止，已完成的工作仍顯示完成。

第 5 步從開始算證明到送出完成共用一個計時。送出失敗時停表，按下「再試一次」才繼續累計。三格依實際完成的工作亮起。進行中的累計時間超過 60 秒時換成等候較久的提示。報讀器即時播報項目的狀態與提示的變化。
