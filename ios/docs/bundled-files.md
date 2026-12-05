## 包進 app 的檔案

app 算證明要的檔案都在安裝檔裡，執行時不下載（ADR-0035）：

| app 裡的檔名 | 來源 |
|---|---|
| `card_proof_rs2048.json`、`card_proof_rs4096.json` | `web/circuits/`（版控裡的檔，和網頁版同一份） |
| `card_proof_rs2048.vk`、`card_proof_rs4096.vk` | `verifier/vk/`（後端和獨立驗證的人用的那兩把） |
| `bn254_g1_compressed_2p18.dat`、`bn254_g2.dat` | 參數檔。`device-core/fetch-crs.sh` 下載，核對 `device-core/crs.sha256`，和網頁版的 `web/scripts/fetch-crs.mjs` 是同樣的兩個檔 |
| `card-proof.json` | `design/copy/card-proof.json`：畫面上的每一句話 |
| `app.json` | `design/copy/app.json`：只在 app 上、不屬於過卡的字 |
| `GenRyuMin2TW-B.otf` | `design/fonts/GenRyuMin2TW-B.otf`：標題用的源流明體 TW 的子集 |
| `hang.json` | `design/motion/hang.json`：掛上去的示範的時間表，和網頁、Android 讀的是同一個檔，app 沒有另外抄一份 |
| `sense.json` | `design/motion/sense.json`：感應位置的示範的時間表（app 用其中 iPhone 的那一組） |
| `proof-og-image.png` | `design/screens/proof-og-image.png`：島民證明頁的連結預覽圖的例子，主畫面介紹的圖裡的那張卡。Xcode 打包時會重新壓縮 PNG，所以 `check-app.sh` 不逐位元組核對它，`Tests/BuildTests.swift` 改核對兩邊解開的像素 |
| `PrivacyInfo.xcprivacy` | `App/PrivacyInfo.xcprivacy`：privacy manifest（[privacy manifest](privacy-manifest.md)） |

Xcode 專案直接引用這些位置，不另存一份。核心在用之前還會自己核對電路檔、驗證金鑰、參數檔的 SHA-256（`idc_session_check_artifacts`，算證明時再核對一次）。
