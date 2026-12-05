## 內建的檔案

電路檔、驗證金鑰、參數檔包進安裝檔（ADR-0035），在 `assets/` 底下：

| 檔案 | 從哪裡來 |
|---|---|
| `card_proof_rs2048.json`、`card_proof_rs4096.json` | `web/circuits/`（進版控的那兩份） |
| `card_proof_rs2048.vk`、`card_proof_rs4096.vk` | `verifier/vk/` |
| `bn254_g1_compressed_2p18.dat`（8 MiB）、`bn254_g2.dat` | `device-core/fetch-crs.sh` 從 Aztec 的 CDN 下載到 `device-core/vendor/crs/`，和 `web/scripts/fetch-crs.mjs` 抓的是同樣的檔案 |

`bundled.sha256` 和 `device-core/crs.sha256` 列出每一個的 SHA-256，數字和 `web/circuits/README.md`、`web/src/prover/artifacts.ts` 相同。建置時每個檔案先核對再複製（`bundleFiles`），做出安裝檔後再核對一次裡面的檔案（`checkApk`）。app 用它們之前，核心還會照寫死在 `device-core/` 的 SHA-256 再核對一次（ADR-0035）：卡片簽好之後一次，算證明之前再一次。

`design/` 的六個檔建置時原樣複製進安裝檔的資源（`copyDesign`，清單是 `app/build.gradle.kts` 的 `designResources`），app 的程式裡沒有給人看的句子：

| 資源 | 來源 |
|---|---|
| `raw/card_proof_copy.json` | `design/copy/card-proof.json`：過卡畫面上的每一句話 |
| `raw/app_copy.json` | `design/copy/app.json`：只在 app 上、不屬於過卡的字 |
| `raw/hang_motion.json` | `design/motion/hang.json`：第 6 步示範的時間表（[第 6 步的示範](step-6-demo.md)） |
| `raw/sense_motion.json` | `design/motion/sense.json`：「感應卡片」示範的時間表（[「感應卡片」的示範](tap-demo.md)） |
| `raw/home_card.png` | `design/screens/proof-og-image.png`：主畫面介紹的圖裡那張島民證明卡（`@alice` 的例子） |
| `font/genryumin2tw_b.otf` | `design/fonts/GenRyuMin2TW-B.otf`：標題用的源流明體 TW 的子集 |

做出安裝檔後 `checkApk`、`checkBundle` 確認每一個都在 `res/` 裡，而且和程式庫裡的逐位元組相同。release 的 APK 把資源換成短的名稱（例如 `res/c7.otf`），所以照內容找，不照路徑。
