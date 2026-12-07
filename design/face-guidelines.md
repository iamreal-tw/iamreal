# 卡面設計規範

最後更新：2026-12-06

## 審查標準

圖要鋪滿整張卡，圖上不放文字。卡上的字和記號要清楚，和後面的圖的對比至少要 {{contrastMinimumRatio}}:1。卡面不能讓人誤以為帳號屬於特定真人或組織，也不能放盾牌、勾或鎖頭等看起來像保證的圖案。我們不收攻擊特定個人或團體的卡面。

1. {#canvas} 畫布。用橫式 {{cardWidthMm}} : {{cardHeightMm}} 的比例畫滿整張卡。顯示時，卡的四個角會切成圓角，圓角的半徑是卡寬的 {{cardCornerPercent}}%。請不要把重要的內容畫在角落。
2. {#text-contrast} 字讀得清楚。整張卡的字用同一種顏色，請選白色或墨色。用短帳號和 30 個字元的帳號各試一次。每個字和它後面的圖，對比至少要 {{contrastMinimumRatio}}:1。白色字後面加了漸層時，用加了漸層的圖來量字的對比。卡上文字的對比門檻是 {{contrastMinimumRatio}}:1，低於 WCAG 2 AA 級對一般大小的字要求的 4.5:1。
3. {#mark-visibility} 記號看得清楚。左上角的記號由台灣島和紅色的卡片組成。請讓記號和後面的圖分得清楚。記號裡的台灣島和它後面的圖，對比至少要 {{contrastMinimumRatio}}:1。
4. {#impersonation} 卡面不能讓人誤以為帳號屬於特定真人或組織。認得出的真人（畫成漫畫或草稿也算）、像照片的人像、以組織標誌為主角的圖都不收。即使取得授權也不收，因為卡上的帳號是由選卡面的人填寫的。可以畫原創角色或畫風明顯的人物。明顯是別人的角色不收。
5. {#implied-assurance} 卡面不能看起來像一種保證。盾牌、勾號、鎖頭、獎章等看起來像保證的圖案都不收。卡面上不放任何文字，包括「已認證」這類的字。
6. {#targeted-attacks} 卡面不能攻擊特定個人或團體。

徵稿以台灣的題材為方向，例如動物、植物、名產、點心、風景。其他題材也可以投稿。

沒有字的小卡只顯示樣板上紅框裡的部分。如果希望縮成小卡時還看得見主角，可以把主角畫在紅框裡。

## 字後面的漸層

白色字後面的漸層有「{{shadeOptions}}」{{shadeLevelCount}}檔可以選，預設為「{{shadeDefaultLabel}}」。漸層在左下和上方。淡、標準、深三檔的形狀相同，只差在深淺。墨色字後面沒有漸層。島民證明卡上的漸層加在字和卡面之間，交稿時不用把漸層畫進圖檔。

同一張台灣百合卡面配白色字，{{shadeLevelCount}}檔的效果如下。

![不加](/guidelines/none.png)
![淡](/guidelines/light.png)
![標準](/guidelines/standard.png)
![深](/guidelines/deep.png)

## 符合標準的範例

台灣百合是島民證明提供的卡面。花畫在右側，左上角的記號和左下的字都看得清楚。

![台灣百合卡面，搭配墨色字](/guidelines/lily.png)

## 不符合標準的範例

對比不足時，請先調整字的顏色、漸層或圖檔，再送審。送審的卡面如果放了看起來像保證的圖案，會被退回。

![示意：大面積的淺灰色塊讓白色字讀不清楚](/guidelines/low-contrast.svg)
![示意：畫在卡面中央的大盾牌看起來像認證標誌](/guidelines/assurance.svg)

## 圖檔規格和樣板

交稿的圖檔是一張寬 {{submissionWidthPx}}、高 {{submissionHeightPx}} 像素的 PNG，色彩空間用 sRGB，檔案最大 {{submissionMaxMiB}} MB。請用 {{pngBitDepth}} 位元的 RGB 或 RGBA，關掉交錯掃描，並填滿透明區域。輸出前請關掉樣板裡的整組「示意」圖層。圖檔不含卡上的字和記號，也不切圓角。

樣板標出了記號、字、漸層、圓角和沒有字的小卡的範圍。

[下載分層的 PSD](https://github.com/iamreal-tw/iamreal/raw/main/design/face-template/face-template.psd)

[到 GitHub 下載 SVG 和 PNG 疊圖](https://github.com/iamreal-tw/iamreal/tree/main/design/face-template)
