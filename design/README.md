# design

各客戶端共用的介面文字和視覺設計。

## 讓人檢查什麼

網頁、Android、iOS 對持卡人和訪客說的是同一句話、長得一樣。畫面上每一句給人看的話、每一個顏色和字級的數值、示範每一段的秒數都從這裡來，各客戶端不各寫一份。

## 內容

| 路徑 | 內容 |
|---|---|
| `copy/` | 畫面上的文字，一個流程一份；隱私權說明一段一個檔（`copy/privacy/README.md`） |
| [`faces/`](faces/README.md) | 台灣百合例圖和六張海報縮圖，均適用 Apache License 2.0。台灣百合例圖和網站提供的寬 1200 像素的圖檔相同（`worker/scripts/card-image-screens.ts` 用它畫 `screens/proof-og-image.png`） |
| [`readme/`](readme/README.md) | 根目錄 `README.md` 和 `README.en.md` 用的三張示意圖，和各圖的授權 |
| `face-contract.json` | 卡面的共同定義，供上架檢查、卡面繪圖、規範頁和樣板使用 |
| `face-template/` | 給畫卡面的人的樣板（PSD、SVG、PNG 疊圖）和說明（`face-template/README.md`） |
| `DESIGN.md` | 看起來怎麼樣，以及為什麼：兩層的視覺、顏色、字、插圖、線、版面、元件、動態、無障礙、不做的 |
| [卡面投稿及授權條款](face-terms.md) | 設計師投稿的條款、官方卡面原圖與縮圖的授權範圍，以及如何投稿 |
| `tokens.json` | 顏色、字級、間距的數值；key 是 CSS 變數的名稱 |
| `motion/` | 教操作的兩段示範的時間表：掛上去（`hang.json`）、感應位置（`sense.json`），和格式的說明（`motion/README.md`） |
| `screens/` | 每一頁、每一個畫面的截圖：清單、怎麼拍、哪些在版控裡 |
| [`store-badges/`](store-badges/README.md) | Apple、Google 官方的正體中文下載徽章，不改圖；出處和使用規範 |
| `ui/` | 三站共用的純 UI 元件（React、shadcn/ui、Tailwind），說明在 `ui/README.md` |
| `fonts/` | 標題用的源流明體 TW：固定字表（`charset.txt`）、照字表做的子集（網頁用切片的 WOFF2、app 用 OpenType）、授權（`OFL.txt`）、重新產生子集的腳本（`fonts/README.md`） |

原則在 `docs/design/principles.md`，用詞以根目錄的 `GLOSSARY.md` 為準。改這裡的文字或視覺之前先讀那兩份。三樣對不上時，文字以 `copy/` 為準，數值以 `tokens.json` 為準，截圖只是樣子。

## 怎麼單獨使用

這個目錄是文字檔、截圖、字型、時間表、卡面例圖、縮圖和給畫卡面的人的樣板，不引用其他目錄。`ui/` 是例外：它是程式，引用 React 和 shadcn/ui 的元件用到的兩個套件（`ui/README.md`）。程式只有 `fonts/subset.sh` 和它執行的 `fonts/subset.py`：字表改了之後由人手動跑 `fonts/subset.sh`，重新產生字型的子集；部署和建置都不跑它們（`fonts/README.md`）。樣板由後端的 `worker/scripts/face-template.ts` 產生，卡上的字和位置改了之後由人手動跑（`face-template/README.md`）。
