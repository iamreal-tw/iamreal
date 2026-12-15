# 營運處置手冊

依 [ADR-0033](../adr/0033-off-site-copy-of-proof-log-and-crl-archive.md) 處理證明紀錄和清冊存檔的異常，也處理內政部清冊本身的異常。每份依序寫「什麼時候用」、「動手前先確認什麼」、「步驟」、「怎麼確認做完」、「之後要開的 issue」。

- [從副本換回一個紀錄檔或清冊檔](restore-one-file.md)
- [更正遮蔽錯誤，恢復原本的帳號名稱](restore-redacted-account.md)
- [抄副本的排程失敗](offsite-copy-failure.md)
- [同一個清冊編號有兩份不同的清冊](crl-number-conflict.md)

每一步都標明誰做。**coding agent** 可以讀公開的檔案和 Actions 紀錄、跑唯讀的驗證指令、比對結果、起草 issue。**營運者**處理 Cloudflare 儀表板、副本服務商後台、權杖、上傳、刪除、可能產生費用的操作，以及發布事件說明。走到營運者的步驟時，coding agent 暫停，交代環境、要做的事和要帶回的結果。交接時可以提供檔案路徑、日期、雜湊、錯誤訊息和執行連結，權杖及帳號憑證留在營運者手上（[ADR-0029](../adr/0029-production-deploys-only-from-github-actions.md)）。

唯讀範例使用測試網站。正式事件用 `https://data.iamreal.tw/`，並把驗證指令的 `-proof-log test` 改為 `-proof-log production`。測試和正式的檔案分開存放。獨立保存的指紋取自 [iamreal-tw/fingerprints](https://github.com/iamreal-tw/fingerprints)，測試用 `ots-trial`，正式用 `main`。核對同一環境的公布日期、筆數及指紋並記下 commit。

## 上線前

照 [ADR-0033](../adr/0033-off-site-copy-of-proof-log-and-crl-archive.md#處理的步驟寫成文件) 做三項：[清冊鎖 #103](https://github.com/iamreal-tw/iamreal/issues/103)、[隔離復原 #110](https://github.com/iamreal-tw/iamreal/issues/110)、[正式首跑 #111](https://github.com/iamreal-tw/iamreal/issues/111)。正式的抄副本、獨立驗證和獨立指紋排程須先啟用，核對正式首跑涵蓋同一次公布才開放收件。

## 重建與搬遷

- [從證明紀錄重建](rebuild-from-proof-log.md)
- [搬到別的地方](migrate-provider.md)
- [帳號拿不回來](recover-lost-account.md)
