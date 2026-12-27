# ADR 索引

2026-11 起「名冊」改叫「證明紀錄」（英文 `roster` 改叫 `proof log`），ADR 的正文已經跟著改；之前的 issue、PR、提交訊息裡的「名冊」就是證明紀錄。

現在有效的結論，照主題排。施工前先看這一頁找到相關的 ADR，再讀 ADR 本身：理由、沒採用的做法和後果都在裡面。

## ADR 的寫法

- 正文只寫這幾項：現在的決定和它的界線、判斷修改有沒有越線的方法、理由、沒採用的做法（每項一句）、後果
- 規格（欄位、清單、步驟、表）和量測寫在 `spec/`、`docs/api/`、各目錄的 `docs/`，ADR 連到那些檔。修改沒有越線時，改那些檔就好，不改 ADR
- 決定改了，就直接改原本那一份：舊的做法列為沒採用的做法之一，改了什麼寫在 PR 的說明，正文不留日期和舊句子。只有新的主題才開新的一份
- 被取代的 ADR 併進取代它的那一份後刪掉：編號不重用，這一頁留一行寫併到哪一份，原文在 git
- 新增 ADR 時在這一頁加一行；結論變了，改它在這一頁的那一行
- 程式或其他文件和 ADR 對不上時，以 ADR 為準：施工時照 ADR 做；改不動，或不確定是哪一邊錯，開票回報

ADR-0001 併進 ADR-0012，ADR-0037、ADR-0040 併進 ADR-0036。原文在 git，編號不重用。

## 電路和證明

- 電路用 circom 自己寫，在 Spartan2（Hyrax、Tom-256）上證明；切換時和凍結的 Noir 電路逐案比對，結果存成 circom 電路的標準答案。[ADR-0012](0012-write-circuits-in-circom-on-spartan2.md)
- 每次過卡卡片簽兩次：場合字串和宣告碼。[ADR-0002](0002-card-signs-twice-per-card-proof.md)
- 每次過卡一份證明；兩段字的種類由電路檢查；題目不是電路的輸入。[ADR-0013](0013-one-proof-per-card-proof.md)
- 電路檢查憑證在 `current_time` 當下在效期內。[ADR-0008](0008-add-validity-check-to-certificate-circuit.md)
- 公鑰的位置由電路從憑證的結構推導，不由裝置提供。[ADR-0009](0009-derive-public-key-offset-from-structure.md)
- 金鑰用途只能是簽章。[ADR-0010](0010-check-key-usage-in-certificate-circuit.md)
- 只認國民的正卡；附卡、行動自然人憑證、外來人口的憑證過不了卡。[ADR-0011](0011-accept-only-citizen-primary-card-certificates.md)
- 每次證明都要卡片在場，不做通行證和保活證明。[ADR-0006](0006-every-proof-requires-the-card.md)
- 電路的原始碼在這個程式庫的 `circuits/`，不帶先前的歷史；從原始碼重編電路、重新產生金鑰，比對程式庫記的 SHA-256；CI 只在改到電路的 PR 上跑。[ADR-0038](0038-circuit-source-in-this-repository.md)

## 匿名編號和場合

- 場合字串 31 個位元組，公開的證明紀錄是 `iamreal:public:0`，測試的證明紀錄是 `iamreal-test:public:0`；第一個字元決定種類。[ADR-0007](0007-scope-string-format.md)
- 所有公開平台共用一個場合、一個匿名編號；同一張卡片宣告的帳號列在一起；一筆紀錄是整份帳號清單。[ADR-0017](0017-public-platforms-share-one-scope.md)
- 匿名編號、證明和公開輸入都公開在證明紀錄裡；對外承諾的精確說法在這一份。[ADR-0004](0004-scoped-ids-and-proofs-are-public.md)
- 匿名編號用 SHA-256 算出，上線後不改算法。[ADR-0012](0012-write-circuits-in-circom-on-spartan2.md)
- 對卡面喊水啦（`like`）：2026-12-03 拿掉，沒有上線；原本的設計在拿掉之前的提交裡。[ADR-0042](0042-like-scope-per-face-and-like-log.md)

## 紀錄規則

- 證明紀錄只記持卡人的宣告，不確認帳號擁有者是否承認；承認靠連回，由訪客自己看。[ADR-0003](0003-proof-log-records-declarations-only.md)
- 證明紀錄只存事件，現況由公開規則算出；不設到期日、不提供刪除。維護者不因懷疑濫用停用卡片；停止顯示只依帳號擁有者的設定。[ADR-0005](0005-proof-log-is-an-append-only-event-log.md)
- 更換每個平台終身 5 次，換帳號一律算一次；一張卡片一天最多過卡 3 次是後端的政策，不是紀錄規則。[ADR-0018](0018-five-switches-per-platform-for-life.md)
- 紀錄的日期：不晚於所用清冊發布日後 3 天，不早於證明紀錄裡最晚的有效日期前 4 天。[ADR-0015](0015-device-builds-revocation-tree.md)
- 一張卡片的紀錄，日期不早於它自己的上次過卡日。[ADR-0024](0024-card-dates-do-not-go-back.md)
- 上線後改規則，已經寫入的紀錄結果不變：逐筆相同才往回套用，否則用生效日；平台表只新增、只放寬。[ADR-0031](0031-rule-changes-keep-written-records.md)
- 規則有兩份實作（Go 和 TypeScript），改規則時規格、標準答案和兩份實作同一個 PR 改好。[ADR-0030](0030-go-reverifier-kept-without-end-date.md)

## 證明紀錄的格式和公開的檔案

- 每一筆紀錄只有一種寫法，照樣板重寫後逐位元組比對；寫法錯整份不成立，證明或規則不過只是那一筆無效。[ADR-0014](0014-one-spelling-per-record.md)
- 紀錄不串成鏈；每天公布一次指紋，另外公開雜湊清單。[ADR-0021](0021-proof-log-fingerprint-published-daily.md)
- 紀錄目錄、雜湊清單、指紋檔、遮蔽紀錄、卡片狀態檔、清冊存檔、清冊差異檔和宣告總覽放在 `data.iamreal.tw`，任何網站的頁面都能在瀏覽器裡讀。[指紋檔的 GitHub 程式庫](https://github.com/iamreal-tw/fingerprints)和[工作流程](https://github.com/iamreal-tw/fingerprints/blob/main/.github/workflows/copy-fingerprints.yml)已備妥，正式網站上線後啟用每日排程，每天替新的那一行蓋 OpenTimestamps 的時間戳記。給開發者的承諾分級（不會變、轉址或並存至少 6 個月、只增加、不承諾）只寫在 `docs/developers.md`，上線起生效。[ADR-0027](0027-public-files-on-data-subdomain.md)

## 獨立驗證

- 每一筆紀錄公布後由 Go 的獨立驗證指令驗一次，之後只確認雜湊沒有變；維護者每天在 GitHub Actions 跑；沒有通過時手動停止收過卡。[ADR-0025](0025-each-proof-reverified-once-by-a-second-implementation.md)
- Go 的獨立驗證工具不設期限地留著；證明的密碼學驗證兩邊共用 `spartan-verify` 和 Spartan2，對外照實寫。[ADR-0030](0030-go-reverifier-kept-without-end-date.md)

## 持卡人的裝置

- 保護持卡人、對抗伺服器的限制寫死在裝置上；新的限制列進這一份的表。app 在手機上記最近過卡的一張島民證明公開的內容，打開 app 不向後端拿，可以忘記。[ADR-0016](0016-device-protections-not-set-by-server.md)
- 廢止清冊的樹由裝置用 Rust 自己建，雜湊用七次方 Poseidon，每把發證金鑰一棵；裝置用的清冊最多舊 7 天。[ADR-0015](0015-device-builds-revocation-tree.md)
- 平台表由後端給；顯示名稱和帳號的寫法寫死在裝置上；裝置不認得的平台原樣保留。[ADR-0019](0019-platform-table-from-server-names-on-device.md)
- Android 和 iOS 共用一份 Rust 核心（`device-core/`）：`spec/` 的算法、裝置上的檢查、算證明，不做 I/O、不碰 PIN；畫面、NFC、流程、讀卡的指令在 Kotlin、Swift；桌機網頁版用核心編成的 wasm 算證明和建樹，裝置檢查維持 TypeScript。[ADR-0034](0034-apps-share-a-rust-device-core.md)
- 過卡用的電路、兩代的證明金鑰（ADR-0012）、它們的雜湊和紀錄規則都內建在 app 裡；後端用 `config` 公布每個平台的最低版本和起算日，太舊的 app 在要 PIN 之前自己停；用生效日的修改要等新版在兩個商店上架。[ADR-0035](0035-app-updates-and-minimum-version.md)

## 頁面和網址

- 島民證明的網址是 `iamreal.tw/p/` 加 10 個字元的短編號，一張卡片一張；`iamreal.tw/threads/@alice` 是查詢頁。[ADR-0020](0020-proof-url-uses-card-short-id.md)
- 頁面說「這張卡片宣告的帳號」，不說「同一個人的帳號」。[ADR-0017](0017-public-platforms-share-one-scope.md)
- 畫面和文字的原則不在 ADR，在 [`docs/design/principles.md`](../design/principles.md)。

## 後端和部署

- 後端全部放在 Cloudflare，用 TypeScript 重寫：一份證明紀錄一個 Durable Object，紀錄的正本在 R2，Worker 在自己的 Durable Object 裡同步驗證證明，驗證的 Container 留著當退路，清冊的樹由 Container 或 Worker 自己的 Durable Object 建。新的後端放 `worker/`，和裝置共用的 TypeScript 放 `protocol/`。[ADR-0023](0023-backend-runs-on-cloudflare.md)
- 限流分三層；被打時過卡先讓路；全站的總量上限擋在 `GET /api/v1/config`。[ADR-0026](0026-rate-limiting-in-three-layers.md)
- 測試網站是同一個 Worker 專案的另一個環境，只收真卡片，不定期清空。[ADR-0028](0028-test-site-is-a-second-environment.md)
- 正式網站只從 GitHub Actions 部署，推版本標籤、核准後才部署；部署權杖一個 Worker 一把；快取只有推到 `main` 的執行能存，部署碰不到快取。[ADR-0029](0029-production-deploys-only-from-github-actions.md)
- Android、iOS 的正式 app 和測試 app 只從 GitHub Actions 建置和上傳到商店，由維護者送審、發布；開發用 build 不上傳。正式 app 上線前連測試網站、上線起連正式網站；測試 app 和開發用 build 永遠連測試網站。Android 的簽章金鑰由 Google 產生。和商店的 app 逐檔比對上線後視情況提供，iOS 比不了。[ADR-0036](0036-apps-built-and-uploaded-only-from-github-actions.md)
- 紀錄目錄和清冊存檔每天抄一份副本到 Cloudflare 以外，其他的從證明紀錄重算；重建卡片狀態走「從證明紀錄重建」一個步驟；出事時照 `docs/playbooks/` 做。[ADR-0033](0033-off-site-copy-of-proof-log-and-crl-archive.md)

## 回饋和管理後台

- 網站和 app 送出的回饋存在不公開的 R2，收到後 90 天刪除；不帶能對回一次過卡的編號，送出回饋不進連線紀錄，IP 只用來限流、不存；回饋的原文和截圖不進 GitHub。維護者在管理後台（自己的網域，Cloudflare Access 加上 Worker 驗 JWT）標處理狀態、停止和恢復收過卡，也能在停止中更改原因，每次停止、恢復或更改停止原因公開一行；處理回饋的 AI 用 service token 進來，不能管理卡面。作品巡查不用這把權杖。[ADR-0041](0041-feedback-and-admin.md)

## 設計師後台

- 設計師用 email 驗證碼登入。署名使用列在有效島民證明上的 Threads 帳號，由維護者核對私訊。設計師後台有自己的網域、登入 cookie、寄信綁定和審核頁，拿不到證明紀錄與連線紀錄。後端拿不到設計師 email 和草稿。允許的往來逐項列在 ADR-0043。設計師可上架、整理、停止提供及恢復提供自己的作品，查看目前選用情況。島民證明顯示帳號時，任何人都能查到它目前的卡面，也能整批下載對照檔；外部服務在顯示島民證明時可以使用卡面。後端管理清單與圖檔，卡面外觀固定，公開清單只列目前上架的卡面。違規限制由維護者解除。兩個 Worker 都不持有可寫入程式庫的權杖。[ADR-0043](0043-designer-studio.md)

## 隱私和維護者看得到什麼

- 連線紀錄只記被算了一次的送出一筆和它的 IP，留 31 天並自動刪除；成功的記第幾筆，失敗的連內文一起記；對外講到個人資料保護法第 8 條要求的程度，並告知可查到送出的線路。[ADR-0022](0022-connection-log-keeps-ip-for-31-days.md)
- 使用統計只數事件：網站和過卡頁面不放 cookie（緊急挑戰頁除外）、沒有第三方分析程式；欄位照固定規格；不存 IP、不進連線紀錄，明細留 31 天，每天的總數永久保存，只有維護者看得到。[ADR-0032](0032-analytics-counts-events-not-people.md)
- 使用統計可以帶活不過一個月的隨機編號：造訪編號（一次造訪）、過卡裝置編號（31 天換）、嘗試編號（一次過卡）；31 天後，維護者手上沒有資料能把證明紀錄裡的一筆紀錄對回 IP、裝置或瀏覽器；永久保存的只有加總。[ADR-0039](0039-counts-carry-ids-that-live-under-a-month.md)
- 過卡停在哪一步和錯誤代碼當成使用統計送給後端，裡面沒有匿名編號。[ADR-0032](0032-analytics-counts-events-not-people.md)、[ADR-0016](0016-device-protections-not-set-by-server.md)
- 網站和過卡的頁面平常不放 cookie；唯一的例外是緊急時的挑戰頁。[ADR-0026](0026-rate-limiting-in-three-layers.md)
- 設計師後台在自己的網域上放登入用的 cookie。[ADR-0043](0043-designer-studio.md)

## 還沒定

施工時碰到這些，停下來問，不要自己定。

- 排程沒有跑時怎麼發現（ADR-0025、ADR-0027）：[#1107](https://github.com/iamreal-tw/iamreal/issues/1107)
- 頁面的資料撐不住時搬到 KV 還是 D1（ADR-0026）：[#1108](https://github.com/iamreal-tw/iamreal/issues/1108)
- 正式的證明紀錄開張當天，測試的證明紀錄怎麼處理（ADR-0028）：[#1109](https://github.com/iamreal-tw/iamreal/issues/1109)
- 其他服務的場合怎麼設計、要不要和公開的證明紀錄連起來（ADR-0007、ADR-0013）：[#1110](https://github.com/iamreal-tw/iamreal/issues/1110)
