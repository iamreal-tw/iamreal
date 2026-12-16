## 包進 app 的檔案

app 算證明要的檔案都在安裝檔裡，執行時不下載（ADR-0035）：

| app 裡的檔名 | 來源 |
|---|---|
| `card_proof_rs2048.dat`、`card_proof_rs4096.dat` | circom 產生的見證資料 |
| `card_proof_rs2048.proving.key.gz`、`card_proof_rs4096.proving.key.gz` | Spartan2 的兩把證明金鑰，由 `build-core.sh` 用 gzip 封裝 |
| `card-proof.json` | `design/copy/card-proof.json`：畫面上的每一句話 |
| `app.json` | `design/copy/app.json`：只在 app 上、不屬於過卡的字 |
| `GenRyuMin2TW-B.otf` | `design/fonts/GenRyuMin2TW-B.otf`：標題用的源流明體 TW 的子集 |
| `hang.json` | `design/motion/hang.json`：掛上去的示範的時間表，和網頁、Android 讀的是同一個檔，app 沒有另外抄一份 |
| `sense.json` | `design/motion/sense.json`：感應位置的示範的時間表（app 用其中 iPhone 的那一組） |
| `proof-og-image.png` | `design/screens/proof-og-image.png`：島民證明頁的連結預覽圖的例子，主畫面介紹的圖裡的那張卡。Xcode 打包時會重新壓縮 PNG，所以 `check-app.sh` 不逐位元組核對它，`Tests/BuildTests.swift` 改核對兩邊解開的像素 |
| `PrivacyInfo.xcprivacy` | `App/PrivacyInfo.xcprivacy`：privacy manifest（[privacy manifest](privacy-manifest.md)） |

過卡時，app 依憑證的發證金鑰選一組檔案。證明金鑰解到 app 暫存目錄裡已解除連結的檔案，以唯讀方式對映，流程和背景工作都結束時釋放。建置檢查和核心分別核對見證資料與解開的金鑰是否符合 `circuits/card-proof/artifacts.sha256`。
