# 從證明紀錄重建

## 什麼時候用

卡片狀態檔和獨立驗證重算的結果不同、紀錄規則的版本號加了一號，或 Durable Object 的資料遺失時，依 [ADR-0033](../adr/0033-off-site-copy-of-proof-log-and-crl-archive.md#從證明紀錄重建) 重建。

## 動手前先確認什麼

1. **coding agent** 記下環境、重建原因、獨立驗證結果、指紋檔最後一行的日期、筆數與指紋。若重驗也指出紀錄檔損壞，先處理檔案異常。
2. **營運者** 確認預定操作的 Worker 版本和資料儲存桶。規則版本更新依 ADR-0031 確認生效日。按紀錄日期選用多個規則版本的操作，等 [#107](https://github.com/iamreal-tw/iamreal/issues/107) 尚未實作的版本切換補齊後再補。

## 步驟

1. **營運者** 照[停止和恢復收過卡](../../worker/docs/pause-and-resume.md)在 Cloudflare 儀表板把 `CARD_PROOFS_PAUSED` 設為 `true`。重建認這個設定值。確認停收期間沒有部署把它蓋回 `false`，帶回已停收的確認。
2. **coding agent** 在測試網站以公開介面確認停收和指紋。正式用 `https://iamreal.tw`。

   ```sh
   site=https://test.iamreal.tw
   curl -fsS --max-time 30 "$site/api/v1/config" | jq '{paused, pause_reason}'
   curl -fsS --max-time 30 "$site/api/v1/fingerprint"
   ```

   確認 `paused` 為 `true` 後，把最後公布的筆數和指紋交回營運者。
3. **營運者** 照[從證明紀錄重建的操作說明](../../worker/docs/rebuild.md#從證明紀錄重建)，在儀表板把 `REBUILD_PROOF_LOG` 設為新的公開名稱，回報名稱與觸發時間。
4. **coding agent** 查同一名稱的重建結果。

   ```sh
   curl -fsS --max-time 30 "$site/api/v1/rebuild"
   ```

   - **coding agent** 看到 `running` 時等待完成，記下 `records` 的進度。看到 `refused` 時記下 `reason`；筆數或指紋核對失敗會保留舊表。名稱沒換或進度停住時，留下 API 回應和最後進度，交給營運者查。
   - **營運者** 在後端未回報這次名稱的 `swapped` 時維持停收，依錯誤核對指紋檔和紀錄檔或查重建紀錄。排除原因後，用新名稱觸發重建。
5. **營運者** 確認重建後的卡片狀態檔已寫出，再手動觸發 [`reverify`](../../.github/docs/reverify.md)。帶回卡片狀態檔日期與執行連結。
6. **coding agent** 對照這次重建和重驗的日期與公布筆數。確認重驗有針對重建後的卡片狀態檔逐張比對，摘要有 `card(s) the same, 0 skipped`，並且驗證通過。若檔案還沒寫出、比對跳過卡片、檔案有差異或重驗沒跑完，把日期、執行連結和錯誤交回營運者。
7. **營運者** 重驗條件未過就維持停收。檔案未寫出時，查後端的寫檔結果，待寫出後再觸發重驗；逐張不符時，查後端與 Go 重算所用的資料、規則版本及第一筆差異，修正後重建並重驗。只有後端回報 `swapped` 且獨立驗證逐張比過，才能照操作說明手動恢復收過卡。

## 怎麼確認做完

- **coding agent** 留下本次重建的名稱、`swapped` 回應、重驗連結和逐張比對的輸出。重跑第 2 步的 `config` 查詢，確認 `paused` 為 `false`。

## 之後要開的 issue

- **coding agent** 起草，**營運者**為正式環境的事件開公開 issue。附重建原因、使用的規則版本、公布筆數、兩道核對的結果與恢復時間。測試結果交給營運者。
