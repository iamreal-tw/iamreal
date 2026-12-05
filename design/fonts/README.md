# design/fonts

標題用的源流明體 TW（GenRyuMin2 TW），粗（B）一個字重，收固定字表裡的字。為什麼用它、怎麼用，見 `design/DESIGN.md`「字」。

| 檔 | 內容 |
|---|---|
| `charset.txt` | 固定字表：子集收的每一個字，一行一個。出處寫在檔案開頭 |
| `GenRyuMin2TW-B.otf` | 字表的每一個字都收在這一個檔裡，和來源一樣是 OpenType（CFF）。兩個 app 用：Android 的系統讀不了 WOFF2：AOSP 的 FreeType 建置時沒有開 Brotli，也沒有編解 WOFF2 的 `sfwoff2.c`（[`external/freetype/Android.bp`](https://android.googlesource.com/platform/external/freetype/+/refs/heads/main/Android.bp)） |
| `web/GenRyuMin2TW-B.NNN.woff2` | 同一份字表切成的片，網頁用 |
| `web/GenRyuMin2TW-B.css` | 每一片一條 `@font-face`，`unicode-range` 寫那一片的字：瀏覽器只下載頁面上用到的字所在的片 |
| `OFL.txt` | 授權（SIL Open Font License 1.1），源流明體的程式庫附的那一份 |
| `subset.sh`、`subset.py` | 從字表重新產生 `GenRyuMin2TW-B.otf` 和 `web/` 的腳本 |

## 從哪裡來

[ButTaiwan/genryu-font](https://github.com/ButTaiwan/genryu-font) 的 v2.100（2024-08-22），`otf/TW/GenRyuMin2TW-B.otf`，釘在那一版的 commit `b973b7bd3210a8651131046d9e0cfb9e1aa51b36`。腳本下載後先核對 SHA-256（`5e7d2c11…12d5da`）才讀。

## 字表收什麼

`charset.txt` 分四段：

1. 教育部《常用國字標準字體表》的 4,808 字，出處和比對過的兩份轉錄寫在檔案開頭；兩份轉錄只差一個字，兩份用的字都收
2. 可列印的 ASCII（U+0020 到 U+007E）：帳號名稱、日期、數字不寫在 `design/copy/`
3. 標點和全形符號：U+2010 到 U+205E、U+3000 到 U+303F、U+FF01 到 U+FF5E 裡源流明體有的字
4. `design/copy/` 用到、不在上面三段的字

字型的 name 表保留 13（授權說明）、14（授權網址）：OFL 要每一份散佈的字型都帶著授權。

## 網頁的切片

照 Google Fonts 繁體中文的切法：[googlefonts/nam-files](https://github.com/googlefonts/nam-files) 的 `slices/traditional-chinese_default.txt`（Apache 2.0），釘在 commit `80f8e537a43ff6754810666709740dc18de8a17f`，腳本下載後先核對 SHA-256（`7fed53a1…6c8f8e`）。那份檔照字的使用頻率把字分成 120 組，腳本把每一組和字表取交集，交集是空的組不產生切片。檔名的 `NNN` 是那一組的優先序，`001` 是最常用的字那一組；`000` 是字表裡、那份檔沒有分到任何一組的字。

一頁只下載它的標題用到的字所在的那幾片。2026-12-02 量測的結果：首頁、島民證明頁各 5 片，各約 235 KB；`/how` 7 片，約 350 KB；三頁都看共 8 片，約 406 KB。片和片之間不重複，合起來就是字表。

## 改了 `design/copy/` 之後

多數時候什麼都不用做：字表是固定的，改了文字也不必重做字型。

`design/copy/` 用到字表裡沒有的字時，`worker/` 的 `pnpm test`（`test/font.test.ts`）會不通過，並列出缺的字和它們寫在哪個檔。那時把字加進 `charset.txt` 第 4 段，再跑下面兩行。缺的字是源流明體本身沒有的，`subset.sh` 會停下來：這種字不加進字表，加進 `test/font.test.ts` 的 `NOT_IN_TYPEFACE`，頁面用系統的字型顯示。

```sh
design/fonts/subset.sh                                       # 要 curl、shasum、uv
cd worker && node --experimental-strip-types scripts/site-files.ts   # 拷一份到 worker/site/fonts/
```

腳本用 `fonttools` 4.68.0 和 `brotli` 1.2.1（`uv run --with`，釘精確的版本），不動程式庫的 `package.json` 和 lockfile。同一份字表跑兩次，寫出來的檔都逐位元組相同。加字只會改到那個字所在的那一片、`web/GenRyuMin2TW-B.css` 和 `GenRyuMin2TW-B.otf`；字表、產生的檔要一起提交。合併 main 發生衝突時，字表保留兩邊的字，合併完重跑腳本。部署和建置都不跑它：字型是提交進版控的這一份。

`worker/` 的 `pnpm test`（`test/font.test.ts`）檢查：`design/copy/` 的每一個字和可列印的 ASCII 都在字表裡（源流明體本身沒有的幾個符號除外，列在 `NOT_IN_TYPEFACE`）；`GenRyuMin2TW-B.otf` 收的字恰好是字表；每一片收的字恰好是它的 `unicode-range`，片和片不重複，合起來恰好是字表；每個檔都帶著 name 表的 13 和 14；訪客頁面的那一份和這裡的逐位元組相同。

## 誰用它

- 訪客的頁面：`worker/site/fonts/` 是 `web/` 的拷貝，從網站自己的網域載入；`worker/site/pages.css` 用 `@import` 載入那裡的 `GenRyuMin2TW-B.css`（[Static Assets](../../worker/docs/pages-and-files.md#static-assets)）
- 過卡的網頁：`web/src/ui/style.css` 用 `@import` 引用 `web/GenRyuMin2TW-B.css`；建置時，`web/GenRyuMin2TW-B.css` 併進頁面自己的樣式表，切片打包進頁面自己的檔案
- Android、iOS：`GenRyuMin2TW-B.otf` 建置時原樣包進安裝檔（[內建的檔案](../../android/docs/bundled-files.md)、[包進 app 的檔案](../../ios/docs/bundled-files.md)），兩邊的檢查核對包進去的和這裡的逐位元組相同。`GenRyuMin2TW-B.otf` 約 2.1 MB，比只收 `design/copy/` 的字時大 1.7 MB
