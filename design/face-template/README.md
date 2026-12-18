# 島民證明卡面的樣板

已有插畫或照片時，可以直接[試作卡面](https://studio.iamreal.tw/trial)。從頭創作時，可以依工具選用下方的樣板。卡面是島民證明卡最底下的一層，一張鋪滿整張卡的圖；卡上的字和 logo 由網站與 App 畫在它上面，位置每一張卡都相同。

## 樣板裡的檔案

三種檔案標出的字、logo、漸層和圓角範圍都在相同的位置，畫布都是 2022 × 1276 像素：實體的卡 85.60 × 53.98 mm（ISO/IEC 7810 ID-1），寬 85.60 mm 在 600 dpi 是 2022 像素，高照卡的比例 85.6 : 54 是 1276 像素。選一種你的工具開得了的檔案即可。

| 檔案 | 格式 | 常見的工具 |
|---|---|---|
| `face-template.psd` | 分層的 PSD | Photoshop、Clip Studio Paint、Procreate、Krita、Affinity、[GIMP](https://docs.gimp.org/2.10/en/gimp-introduction-history-2-10.html) |
| `face-template.svg` | SVG | Illustrator、Figma、Inkscape |
| `face-template-ink-short.png` | 透明底的 PNG 疊圖：墨色字，短的帳號 | 其他工具：放在最上層 |
| `face-template-ink-long.png` | 透明底的 PNG 疊圖：墨色字，30 個字元的帳號 | 同上 |
| `face-template-white-short.png` | 透明底的 PNG 疊圖：白色字，短的帳號 | 同上 |
| `face-template-white-long.png` | 透明底的 PNG 疊圖：白色字，30 個字元的帳號 | 同上 |

表上列的是常用這種格式的工具；樣板還沒有在每一種工具裡實際開過。我們不提供各家工具的原生檔（`.procreate`、`.clip`、`.fig`）。如果工具無法開啟樣板，請透過[意見回饋](https://iamreal.tw/feedback)告訴我們你使用的工具和檔案格式。

## 圖層

PSD 有兩組圖層：

- **創作**：把卡面放在「底圖」。
- **示意**：可以整組關閉。預設顯示墨色字的短帳號和圓角範圍。切換帳號或字色時，一次開啟一種字和 logo 的示意。預覽白色字時，可以一起開啟「白字漸層」。想直接看各段文字佔用的區域時，可以開啟「文字佔用範圍」。

SVG 的字和 logo 是向量外框。PNG 疊圖各含一種帳號長度和字色，另有圓角範圍。白色字的兩張也含漸層。

字和 logo 的位置沿用連結預覽圖的排法。島民證明頁上的字型依裝置而定，字寬可能略有差異。

## 審查標準和交稿

上傳作品後，可以在設計師後台的畫布預覽 mini 卡面，並依需要調整取景。

匯出時只保留鋪滿畫布的直角底圖。審查標準和圖檔規格見[卡面設計規範](../face-guidelines.md)。

## 給貢獻者：重新產生樣板

這裡的檔案由 `worker/scripts/face-template.ts` 產生，字和 logo 的位置取自後端畫連結預覽圖的同一份排法（`worker/src/pages/card-image.ts`）。卡上的字或位置改了之後，在 `worker/` 重跑：

```sh
node --experimental-strip-types scripts/face-template.ts
```

`worker/test/face-template.test.ts` 檢查這裡的檔案和腳本產生的檔案相同、圖層的名稱和順序，並逐塊比對字的位置是否和連結預覽圖上的卡相同。
