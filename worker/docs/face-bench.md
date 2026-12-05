## 卡面工作台

```sh
pnpm face-bench --dir <候選圖的目錄>   # 可加 --port 61880
```

挑卡面用的本機工具（[`scripts/face-bench.ts`](../scripts/face-bench.ts)）。畫圖工具產生的圖還不是卡面：卡上有名稱、第幾張、日期、那一句和帳號，圖要排上這些字才看得出能不能用。工作台把目錄裡每一張 PNG 排成網站會畫的那張卡，用的是網站自己的程式：

| 看到的 | 用什麼畫 |
|---|---|
| 卡、沒有字的小卡 | `proofCard`、`cardFace`（`src/pages/proof-card.ts`）和網站的樣式表 `site/pages.css` |
| 連結預覽圖 | `cardImagePng`（`src/pages/card-image.ts`），後端實際畫的那一張 |
| 字讀不讀得到 | `faceContrast`（`src/face-check.ts`），上架時跑的同一個檢查：六塊字各自最低的對比，墨色字和白色字都量 |

- `/` 是比較牆：每一張候選圖一張卡，下面是 220 寬和 58 寬沒有字的小卡（只畫卡面的一塊，和網站相同）；可以換四種長度的帳號
- `/one?f=<檔名>` 是一張候選圖：幾種大小的卡、四種帳號、連結預覽圖、對比的表
- 圖不是卡的比例時，取中間裁成卡的比例。圖旁邊可以放 `<檔名>.json` 指定 `{"ink": "dark" 或 "light", "shade": true 或 false}`；沒有的話，字用對比比較高的那一種顏色，白色字加字後面的漸層（墨色字沒有漸層，`shade` 對它沒有作用）
- 只聽 `127.0.0.1`，不在部署的 Worker 裡，不寫任何檔案，不碰儲存桶和卡面清單。上架照舊走管理後台（[卡面的清單](face-list.md#卡面的清單)）
- 候選圖不放進這個程式庫

測試在 [`test/face-bench.test.ts`](../test/face-bench.test.ts)。
