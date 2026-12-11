## 存進瀏覽器的東西

網頁在 `localStorage` 保存兩項資料：

- 每把發證金鑰用過的最高清冊編號：`iamreal.highest_crl_number.G2`、`iamreal.highest_crl_number.G3`，值是十進位的編號（`src/storage.ts`）
- 過卡裝置編號和產生它的日期：`iamreal.card_proof_device_id`，值是 `<32 個十六進位字元>.<YYYY-MM-DD>`（`src/counts.ts`，見[使用統計](counts.md)）。產生 31 天後換一個新的，寫在同一個位置，舊的不留

憑證、簽章、PIN、匿名編號、帳號名稱都不存。嘗試編號只在記憶體裡。

瀏覽器可依伺服器的回應標頭，把公開的壓縮證明金鑰留在 HTTP 快取。網頁每次都核對解壓後的長度和 SHA-256。解壓後的金鑰只在證明 Worker 的 WASM 記憶體裡，出證後終止該 Worker。無頭瀏覽器的測試在流程跑完後檢查：`localStorage` 只有清冊編號和過卡裝置編號，`sessionStorage`、IndexedDB、Cache Storage、cookie 都是空的。
