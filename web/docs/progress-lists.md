## 兩張清單和引擎的對應

讀取卡片（第 2 步）和進行中（第 5 步）逐項列出頁面正在做的事。引擎每做完一件事呼叫 `onProgress`（`src/flow.ts` 的 `Progress`），畫面把它對到清單的項目（`src/ui/messages.ts` 的 `READ_ITEMS`、`PROGRESS_ITEMS`）。事件只是回報，不改引擎檢查什麼、檢查的順序；流程停下之後不再有事件。

| 清單的項目 | 哪些事件都到了才算完成 | 引擎實際做的事 | 停在這裡的原因（`Stop`） |
|---|---|---|---|
| 連上內政部的元件 | `component` | 元件的視窗說準備好了（`hipki.ts`） | `card` `component_unreachable` |
| 找到讀卡機和卡片 | `certificates` | `GetUserCert` 回了憑證 | `card` `no_reader`、`no_card` |
| 讀取卡片上的憑證 | `certificates` | 同上 | `certificate` `no_certificate`；`card` `card_error`、`card_locked` |
| 檢查憑證 | `certificate` | `selectCertificate`：照電路的走法預先檢查、選出那一張 | `certificate` 的其他原因（含 `ambiguous_certificate`：兩張都通過） |
| 連上島民證明的伺服器 | `config`、`circuit`、`engine` | `GET /api/v1/config`（清冊可以多舊、平台表）；電路檔的 SHA-256；編譯瀏覽器的 WASM 引擎、串流驗證證明金鑰 | `server`（讀設定時，含平台表讀不懂）、`artifact`、`engine` |
| 下載內政部的廢止清冊，確認憑證沒有被廢止 | `crl`、`tree` | 清冊下載並驗過；建樹，序號不在樹裡 | `revocation`、`revoked` |
| （進行中）連上島民證明的伺服器 | `challenge` | 讀卡時要的題目還能用就用它，否則再要一個（`HELD_CHALLENGE_MS`）；檢查題目；憑證和清冊用當下的日期再檢查 | `challenge_not_today`、`challenge_malformed`、`server`（要題目時）、`certificate` `expired`、`revocation` `crl_stale` |
| 卡片簽章 | `signed` | 卡片簽宣告碼，用憑證驗過 | `card`、`card_signature` |
| 正在這台裝置計算，產生零知識證明，大約 10 到 30 秒 | `proved` | 算證明，公開輸入和裝置重建的相同 | `engine`、`proof_check` |
| 送出 | （第 6 步，全部收回時打開島民證明頁） | `POST /api/v1/records` | `server` 的送出錯誤 |

讀卡之後，設定、電路檔、證明引擎、清冊、建樹同時進行，事件的先後不定；清單照上表的順序顯示：一項的事件都到了，而且它上面每一項都完成，才顯示「完成」；第一個還沒完成的那項顯示「進行中……」。停下來時：讀取卡片照上表把原因寫在對應的那一項下面（表上沒有的原因寫在第一個還沒完成的項目下）；進行中是依序做的，寫在第一個還沒完成的項目下面。停住的那項上面還沒完成的項目（例如清冊先出錯時，伺服器那一項還沒完成）不顯示狀態，下面的也不顯示。完成的項目前面是墨色的勾（`style.css` 畫的，不是圖示）；完成的畫面沒有勾。
