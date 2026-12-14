# 從證明紀錄重建

## 什麼時候用

卡片狀態檔和獨立驗證重算的結果不同、紀錄規則的版本號加了一號，或 Durable Object 的資料遺失時，依 [ADR-0033](../adr/0033-off-site-copy-of-proof-log-and-crl-archive.md#從證明紀錄重建) 重建。

## 動手前先確認什麼

1. **coding agent** 記下環境、重建原因、獨立驗證結果、指紋檔最後一行的日期、筆數與指紋。若重驗也指出紀錄檔損壞，先處理檔案異常。
2. **營運者** 確認預定操作的 Worker 版本和資料儲存桶。規則版本更新依 ADR-0031 確認生效日。目前的重建只套用單一版本，依日期選用規則版本的功能還沒做。

## 步驟

1. **營運者** 照[停止和恢復收過卡](../../worker/docs/pause-and-resume.md)在 Cloudflare 儀表板把 `CARD_PROOFS_PAUSED` 設為 `true`。重建認這個設定值。確認停收期間沒有部署把它蓋回 `false`，帶回已停收的確認。
2. **coding agent** 在測試網站以公開介面確認停收和指紋。正式用 `https://iamreal.tw`。

   ```sh
   site=https://test.iamreal.tw
   curl -fsS --max-time 30 "$site/api/v1/config" | jq '{paused, pause_reason}'
   curl -fsS --max-time 30 "$site/api/v1/fingerprint"
   ```

   確認 `paused` 為 `true` 後，把最後公布的筆數和指紋交回營運者。管理後台的停收開關也會讓 `paused` 為 `true`。觸發前由營運者另確認 Worker 的 `CARD_PROOFS_PAUSED` 確實為 `true`。
3. **營運者** 照[從證明紀錄重建的操作說明](../../worker/docs/rebuild.md#從證明紀錄重建)，在儀表板把 `REBUILD_PROOF_LOG` 設為新的公開名稱，回報名稱與觸發時間。
4. **coding agent** 查同一名稱的重建結果。

   ```sh
   curl -fsS --max-time 30 "$site/api/v1/rebuild"
   ```

   - **coding agent** 看到 `running` 時等待完成，記下 `records` 的進度。看到 `refused` 時記下 `reason`；筆數或指紋核對失敗會保留舊表。名稱沒換或進度停住時，留下 API 回應和最後進度，交給營運者查。
   - **營運者** 在後端未回報這次名稱的 `swapped` 時維持停收，依錯誤核對指紋檔和紀錄檔或查重建紀錄。排除原因後，用新名稱觸發重建。
5. **營運者** 確認重建結果的 `swapped`，並確認卡片狀態檔已寫回儲存桶。換表可能早於寫檔。記下實際寫出的 `proof-log/card-state/<日期>.jsonl`，日期是重建所用公布點的日期。對應環境的工作啟用時，可手動觸發 [`reverify`](../../.github/docs/reverify.md)，帶回執行連結。若在隔離環境操作，或排程已讀到下一個公布日，從程式庫根目錄執行下列指令。先依[安裝說明](../../cmd/iamreal-verify/README.md#安裝)建置 `iamreal-verify` 和 `spartan-verify`，準備驗證金鑰並設定 `spartan` 和 `keys`。在同一個 shell 設定 `kind`（`test` 或 `production`）、`data`（新環境的資料網域或保存同一公布點的本機目錄）與 `state_date`（重建所用的 `YYYY-MM-DD`）。

   ```sh
   ./iamreal-verify -spartan-verify "$spartan" -vk-dir "$keys" -proof-log "$kind" \
     -data "$data" -card-state "$state_date"
   ```
6. **coding agent** 對照這次重建和重驗的日期與公布筆數。確認獨立驗證以 0 結束，且摘要列出重建後的卡片狀態檔路徑和公布筆數，並顯示 `card(s) the same, 0 skipped`。早期檔案與較新公布的紀錄比對時可能跳過狀態已變的卡片。若有跳過，先維持停收，再以同一公布點的一整套資料重驗。若檔案還沒寫出、比對跳過卡片、檔案有差異或重驗沒跑完，把日期、執行連結和錯誤交回營運者。
7. **營運者** 在恢復收件前核對重建結果的 `unmatched_files`，管理後台「遮蔽帳號名稱」也會列出日期與物件鍵名。清單是重建時缺少指紋的日期檔，每次顯示時再扣掉指紋檔現在已有那一天的；重建和換日在同一輪完成時，換日公布的那一天不會出現在清單上。正式網站恢復收件前，進入 Cloudflare 儀表板的 R2，選正式資料桶，在 Objects 依完整鍵名找出每一檔。每次刪除前，從同一個桶下載當下的 `proof-log/fingerprints.jsonl`，逐一核對清單的鍵名、日期和指紋行。已有該日期的指紋行就保留檔案。只刪除現在仍沒有對應指紋行的檔案，再搜尋鍵名確認已刪。無法取得或核對當下的指紋檔時，維持停收。空物件重建後首次成功公布總覽時，會保留清單上的日期檔，供維護者核對。測試網站清空後留下的上一代日期檔可等到期。卡片狀態檔由儲存桶的生命週期規則刪除；有日期的 `summary/` 檔由後台在之後成功公布新日期的總覽時，按日期修剪，只保留最近七個日期。
8. **營運者** 重驗條件未過就維持停收。檔案未寫出時，查後端的寫檔結果，待寫出後再觸發重驗；逐張不符時，查後端與 Go 重算所用的資料、規則版本及第一筆差異，修正後重建並重驗。只有後端回報 `swapped` 且獨立驗證逐張比過，才能照操作說明手動恢復收過卡。

## 怎麼確認做完

- **coding agent** 留下本次重建的名稱、`swapped` 回應、重驗連結和逐張比對的輸出。重跑第 2 步的 `config` 查詢，確認 `paused` 為 `false`。

## 之後要開的 issue

- **coding agent** 起草，**營運者**為正式環境的事件開公開 issue。附重建原因、使用的規則版本、公布筆數、兩道核對的結果與恢復時間。測試結果交給營運者。
