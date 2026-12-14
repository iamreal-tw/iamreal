# 設計師後台截圖清單

`web/test/worker-studio.ts` 拍的（`studio/README.md`「瀏覽器裡走一次」），頁面上方的網域因此是 `127.0.0.1`。手機寬 375px，檔名末尾的數字表示視窗寬度（px）。設計師是測試編的。

| 截圖 | 畫面 | 版本 |
|---|---|---|
| `studio-login-desktop.png`、`studio-login-phone.png` | 登入 | 實作版 |
| `studio-signup-desktop.png`、`studio-signup-phone.png` | 註冊，填好了 | 實作版 |
| `studio-code-desktop.png`、`studio-code-phone.png` | 輸入驗證碼 | 實作版 |
| `studio-registered-desktop.png`、`studio-registered-phone.png` | 完成註冊後，還沒有作品 | 實作版 |
| `studio-work-faint-desktop.png`、`studio-work-faint-phone.png` | 一件作品，剛上傳，有字讀不清楚。圖是官方卡面的百合 | 實作版 |
| `studio-work-desktop.png`、`studio-work-phone.png` | 同一件作品，換成墨色的字，檢查過了 | 實作版 |
| `studio-work-1024.png`、`studio-work-1440.png`、`studio-work-1920.png` | 編輯畫布，鍵盤焦點在「下一步」 | 實作版 |
| `studio-contrast-preview-1024.png`、`studio-contrast-preview-1440.png`、`studio-contrast-preview-1920.png` | 用方向鍵暫看白字與深漸層，草稿仍選用墨色字 | 實作版 |
| `studio-contrast-pass-1024.png`、`studio-contrast-pass-1440.png`、`studio-contrast-pass-1920.png` | 兩個固定帳號的對比都達到門檻，摘要收合 | 實作版 |
| `studio-contrast-jump-1024.png`、`studio-contrast-jump-1440.png`、`studio-contrast-jump-1920.png` | 選取未達門檻的日期對比，切到長帳號預覽並加粗日期紅框 | 實作版 |
| `studio-contrast-checking-1024.png`、`studio-contrast-checking-1440.png`、`studio-contrast-checking-1920.png` | 連續改選外觀，等待最新的對比結果 | 實作版 |
| `studio-contrast-measurement-error-1024.png`、`studio-contrast-measurement-error-1440.png`、`studio-contrast-measurement-error-1920.png` | 換圖時未能取得完整的對比結果，保留原圖 | 實作版 |
| `studio-contrast-no-solution-1024.png`、`studio-contrast-no-solution-1440.png`、`studio-contrast-no-solution-1920.png` | 五種組合都未通過，短帳號預覽標出需要修改的區域 | 實作版 |
| `studio-replace-confirm-1024.png`、`studio-replace-confirm-1440.png`、`studio-replace-confirm-1920.png` | 確認轉檔結果後才換圖 | 實作版 |
| `studio-replace-pair-1024.png`、`studio-replace-pair-1440.png`、`studio-replace-pair-1920.png` | 以相同帳號、字色與縮放並排比較換圖前後 | 實作版 |
| `studio-replace-crops-1024.png`、`studio-replace-crops-1440.png`、`studio-replace-crops-1920.png` | 並排比較選卡縮圖與留言小卡的裁切 | 實作版 |
| `studio-replace-lost-1024.png`、`studio-replace-lost-1440.png`、`studio-replace-lost-1920.png` | 還原後未收到結果，提示重新整理 | 實作版 |
| `studio-replace-lost-replacement-1024.png`、`studio-replace-lost-replacement-1440.png`、`studio-replace-lost-replacement-1920.png` | 換圖後未收到結果，提示重新整理 | 實作版 |
| `studio-replace-plain-conflict-1024.png`、`studio-replace-plain-conflict-1440.png`、`studio-replace-plain-conflict-1920.png` | 停用 JavaScript，舊分頁換圖時提示作品已變更 | 實作版 |
| `studio-replace-stale-1024.png`、`studio-replace-stale-1440.png`、`studio-replace-stale-1920.png` | 另一分頁已換圖，拒絕還原舊版 | 實作版 |
| `studio-replace-restored-1024.png`、`studio-replace-restored-1440.png`、`studio-replace-restored-1920.png` | 還原上一張圖，重新顯示對比結果 | 實作版 |
| `studio-details-1024.png`、`studio-details-1440.png`、`studio-details-1920.png` | 送審前的作品資料，尚未填寫名稱和分類 | 實作版 |
| `studio-missing-1024.png`、`studio-missing-1440.png`、`studio-missing-1920.png` | 投稿條款、兩項確認與送審前的缺項提示 | 實作版 |
| `studio-save-error-1024.png`、`studio-save-error-1440.png`、`studio-save-error-1920.png` | 自動儲存失敗，可以重試 | 實作版 |
| `studio-conflict-1024.png`、`studio-conflict-1440.png`、`studio-conflict-1920.png` | 另一個分頁已經儲存新版的作品 | 實作版 |
| `studio-works-desktop.png`、`studio-works-phone.png` | 登入之後，有一件作品 | 實作版 |
| `studio-upload-selection-1024.png`、`studio-upload-selection-1440.png`、`studio-upload-selection-1920.png` | 六張圖的縮圖、尺寸、轉檔和檢查結果，焦點在第二張的「確認轉檔」 | 實作版 |
| `studio-upload-series-choose-1024.png`、`studio-upload-series-choose-1440.png`、`studio-upload-series-choose-1920.png` | 從夜色系列新增作品，焦點在預選夜色的系列欄位 | 實作版 |
| `studio-upload-series-partial-1024.png`、`studio-upload-series-partial-1440.png`、`studio-upload-series-partial-1920.png` | 夜色系列已有兩件草稿，第三張圖上傳失敗 | 實作版 |
| `studio-upload-series-wall-1024.png`、`studio-upload-series-wall-1440.png`、`studio-upload-series-wall-1920.png` | 將一件作品移出夜色，返回時定位到該作品 | 實作版 |
| `studio-upload-results-1024.png`、`studio-upload-results-1440.png`、`studio-upload-results-1920.png` | 批次上傳後，保留逐張結果並在作品管理顯示新增的草稿 | 實作版 |
| `studio-upload-no-room-1024.png`、`studio-upload-no-room-1440.png`、`studio-upload-no-room-1920.png` | 另一分頁用完剩餘上傳額度，這次未建立草稿 | 實作版 |
| `studio-upload-failed-1024.png`、`studio-upload-failed-1440.png`、`studio-upload-failed-1920.png` | 未收到上傳回覆，提示重新整理 | 實作版 |
| `studio-submit-desktop.png`、`studio-submit-phone.png` | 送審：投稿的條款 | 實作版 |
| `studio-publish-details-1024.png`、`studio-publish-details-1440.png`、`studio-publish-details-1920.png` | 自行發布前的作品資料、署名、系列和分類 | 實作版 |
| `studio-publish-missing-1024.png`、`studio-publish-missing-1440.png`、`studio-publish-missing-1920.png` | 發布前尚未填寫名稱和分類的提示 | 實作版 |
| `studio-publish-noscript-1024.png`、`studio-publish-noscript-1440.png`、`studio-publish-noscript-1920.png` | 未啟用 JavaScript 時的提示與停用的發布按鈕 | 實作版 |
| `studio-publish-rights-1024.png`、`studio-publish-rights-1440.png`、`studio-publish-rights-1920.png` | 發布前的權利摘要、投稿條款與兩個未勾選的確認框 | 實作版 |
| `studio-publish-refused-1024.png`、`studio-publish-refused-1440.png`、`studio-publish-refused-1920.png` | 作品未通過檢查，可返回作品資料重新確認授權 | 實作版 |
| `studio-publish-failed-1024.png`、`studio-publish-failed-1440.png`、`studio-publish-failed-1920.png` | 發布未收到明確回覆，提示重新整理 | 實作版 |
| `studio-publish-unavailable-1024.png`、`studio-publish-unavailable-1440.png`、`studio-publish-unavailable-1920.png` | 重新開啟作品仍查不到狀態，停用該作品的異動 | 實作版 |
| `studio-publish-rollback-1024.png`、`studio-publish-rollback-1440.png`、`studio-publish-rollback-1920.png` | 暫時切回送審，刪帳前提示停止提供的途徑 | 實作版 |
| `studio-account-delete-1024.png`、`studio-account-delete-1440.png`、`studio-account-delete-1920.png` | 送審期間，刪帳前提示無法復原及停止提供的途徑 | 實作版 |
| `studio-account-delete-waiting-1024.png`、`studio-account-delete-waiting-1440.png`、`studio-account-delete-waiting-1920.png` | 尚未確認 Threads 帳號，刪帳前說明影響 | 實作版 |
| `studio-publish-delete-1024.png`、`studio-publish-delete-1440.png`、`studio-publish-delete-1920.png` | 刪除帳號前的影響和停止提供指引 | 實作版 |
| `studio-publish-delete-error-1024.png`、`studio-publish-delete-error-1440.png`、`studio-publish-delete-error-1920.png` | 尚未勾選刪除帳號，保留停止提供指引 | 實作版 |
| `studio-publish-renew-1024.png`、`studio-publish-renew-1440.png`、`studio-publish-renew-1920.png` | 舊操作未寫入，重新開啟作品後須確認新條款 | 實作版 |
| `studio-publish-mail-1024.png`、`studio-publish-mail-1440.png`、`studio-publish-mail-1920.png` | 上架結果已確認，通知信寄送失敗 | 實作版 |
| `studio-publish-listed-1024.png`、`studio-publish-listed-1440.png`、`studio-publish-listed-1920.png` | 已上架的作品，鍵盤焦點在公開卡面連結 | 實作版 |
| `studio-series-entry-1024.png`、`studio-series-entry-1440.png`、`studio-series-entry-1920.png` | 上架作品的整理系列入口 | 實作版 |
| `studio-series-form-1024.png`、`studio-series-form-1440.png`、`studio-series-form-1920.png` | 選擇系列和整組改名的影響 | 實作版 |
| `studio-series-invalid-1024.png`、`studio-series-invalid-1440.png`、`studio-series-invalid-1920.png` | 系列名稱不合規則，焦點回到欄位 | 實作版 |
| `studio-series-failed-1024.png`、`studio-series-failed-1440.png`、`studio-series-failed-1920.png` | 整理系列未收到回覆，提示重新整理 | 實作版 |
| `studio-series-unavailable-1024.png`、`studio-series-unavailable-1440.png`、`studio-series-unavailable-1920.png` | 重新整理後暫時查不到系列變更，停用異動 | 實作版 |
| `studio-series-joined-1024.png`、`studio-series-joined-1440.png`、`studio-series-joined-1920.png` | 新建系列後回到已加入的作品 | 實作版 |
| `studio-series-duplicate-1024.png`、`studio-series-duplicate-1440.png`、`studio-series-duplicate-1920.png` | 整組改名遇到同名系列 | 實作版 |
| `studio-series-renamed-1024.png`、`studio-series-renamed-1440.png`、`studio-series-renamed-1920.png` | 整組改名後的作品詳情 | 實作版 |
| `studio-series-wall-1024.png`、`studio-series-wall-1440.png`、`studio-series-wall-1920.png` | 作品牆依新系列名稱分組 | 實作版 |
| `studio-series-leave-1024.png`、`studio-series-leave-1440.png`、`studio-series-leave-1920.png` | 移出系列後的作品詳情 | 實作版 |
| `studio-series-stale-1024.png`、`studio-series-stale-1440.png`、`studio-series-stale-1920.png` | 版本過期時回到作品確認 | 實作版 |
| `studio-rename-entry-1024.png`、`studio-rename-entry-1440.png`、`studio-rename-entry-1920.png` | 在架作品的修改名稱入口 | 實作版 |
| `studio-rename-form-1024.png`、`studio-rename-form-1440.png`、`studio-rename-form-1920.png` | 核對原名與舊名公開提示 | 實作版 |
| `studio-rename-invalid-1024.png`、`studio-rename-invalid-1440.png`、`studio-rename-invalid-1920.png` | 名稱不符規則時的提示與焦點 | 實作版 |
| `studio-rename-failed-1024.png`、`studio-rename-failed-1440.png`、`studio-rename-failed-1920.png` | 改名未收到明確回覆，提示重新整理 | 實作版 |
| `studio-rename-done-1024.png`、`studio-rename-done-1440.png`、`studio-rename-done-1920.png` | 回到同一件作品查看新名稱 | 實作版 |
| `studio-rename-stale-1024.png`、`studio-rename-stale-1440.png`、`studio-rename-stale-1920.png` | 過期表單無法覆蓋新名稱 | 實作版 |
| `studio-topics-entry-1024.png`、`studio-topics-entry-1440.png`、`studio-topics-entry-1920.png` | 在架作品的開放投稿題材和調整入口 | 實作版 |
| `studio-topics-form-1024.png`、`studio-topics-form-1440.png`、`studio-topics-form-1920.png` | 核對目前選擇，複選開放投稿的題材 | 實作版 |
| `studio-topics-required-1024.png`、`studio-topics-required-1440.png`、`studio-topics-required-1920.png` | 未勾選題材時提示至少選一項 | 實作版 |
| `studio-topics-saved-1024.png`、`studio-topics-saved-1440.png`、`studio-topics-saved-1920.png` | 儲存後回到原作品，焦點回到調整題材 | 實作版 |
| `studio-topics-stale-1024.png`、`studio-topics-stale-1440.png`、`studio-topics-stale-1920.png` | 過期表單重新顯示目前選擇 | 實作版 |
| `studio-topics-empty-1024.png`、`studio-topics-empty-1440.png`、`studio-topics-empty-1920.png` | 沒有開放投稿的題材時暫停儲存 | 實作版 |
| `studio-topics-failed-1024.png`、`studio-topics-failed-1440.png`、`studio-topics-failed-1920.png` | 調整題材未收到回覆，提示重新整理 | 實作版 |
| `studio-topics-unavailable-1024.png`、`studio-topics-unavailable-1440.png`、`studio-topics-unavailable-1920.png` | 重新整理後暫時查不到作品狀態，停用異動 | 實作版 |
| `studio-work-in-review-desktop.png`、`studio-work-in-review-phone.png` | 一件作品，送審中 | 實作版 |
| `studio-work-returned-desktop.png`、`studio-work-returned-phone.png` | 同一件作品，被退回 | 實作版 |
| `studio-works-listed-desktop.png`、`studio-works-listed-phone.png` | 登入之後，有一件已上架的作品 | 實作版 |
| `studio-work-listed-desktop.png`、`studio-work-listed-phone.png` | 一件作品，已上架 | 實作版 |
| `studio-review-approved-desktop.png`、`studio-review-approved-phone.png` | 維護者的審核頁：有一件作品已通過、還沒上架 | 實作版 |
| `studio-review-works-desktop.png`、`studio-review-works-phone.png` | 維護者的審核頁：待審的作品 | 實作版 |
| `studio-review-work-desktop.png`、`studio-review-work-phone.png` | 維護者的審核頁：審一件作品 | 實作版 |
| `studio-review-designers-desktop.png`、`studio-review-designers-phone.png` | 維護者的審核頁：設計師 | 實作版 |
