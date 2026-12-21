# 卡面設計規範

最後更新：2026-12-21

## {#quick-start} 快速開始

已有插畫或照片時，可以直接[試作卡面](https://studio.iamreal.tw/trial#guidelines)，預覽它做成島民證明卡的樣子。

想投稿卡面，你需要：

1. 用自然人憑證取得島民證明，並填上你的 Threads 帳號。這個帳號會成為作品的署名。
2. 到 [studio.iamreal.tw](https://studio.iamreal.tw) 註冊成為設計師。我們會請你用這個 Threads 帳號私訊 @iamreal.tw，確認帳號由你使用。

圖檔的尺寸、格式和文字對比，由本網站在上傳和送審前自動檢查，沒有通過時會告訴你要調整哪裡。作品的內容由我們在送審後審查。

### {#template-downloads} 依工具選用樣板

從頭創作時，可以依工具選用 {{submissionWidthPx}} × {{submissionHeightPx}} 像素的樣板。

- [下載分層的 PSD](face-template/face-template.psd)，用能開啟 PSD 圖層的工具編輯。
- [下載 SVG](face-template/face-template.svg)，用能開啟 SVG 的向量繪圖工具編輯。

![分層的樣板：你只需要畫最下面的底圖，上面兩層讓你預覽字、logo 和漸層會蓋在哪裡。](/guidelines/layers.svg)

也可以下載一張透明 PNG，對齊畫布並疊在底圖上方。

- [白字・短帳號](face-template/face-template-white-short.png)
- [白字・長帳號](face-template/face-template-white-long.png)
- [墨色字・短帳號](face-template/face-template-ink-short.png)
- [墨色字・長帳號](face-template/face-template-ink-long.png)

## {#welcome} 歡迎的題材

島民證明會出現在 Threads 的個人檔案和貼文裡。我們希望透過多元的卡面，讓不同世代、族群的台灣人，都能找到一張代表自己的卡面。

{#subjects} 我們歡迎展現台灣特色的作品，題材可以是自然、人文、歷史或日常生活。我們也歡迎台灣創作者的原創角色和其他創作，不一定要有台灣元素。

符合內容規範的作品，也不一定能上架。我們會評估作品的內容和完成度是否適合出現在島民證明上。

送審前，請至少勾選一個題材分類，可以複選。所有分類都適用同一套內容規範。

## {#content} 內容規範

{#account-neutrality} 你的卡面可能被任何人選用，配上任何一個 Threads 帳號。看到這張卡的人，有可能會把圖上的東西當成這個帳號的意思。所以請避免下面幾件事。這一節由我們在送審後逐件判斷。

1. {#targeted-attacks} **羞辱、威脅和指控。** 卡面不能攻擊人。
2. {#impersonation} **冒充他人。** 不要讓人以為這個帳號屬於某個人或組織。請勿以可辨識身分的在世真人為主角，也不要使用看起來像真人照片的人像特寫。
3. {#implied-assurance} **冒充權威或認證。** 不要用認證勾號、標章這類圖形，或「官方」「已認證」這類字，讓帳號看起來比別人更可信。
4. {#submission-rights} **你沒有權利使用的內容。** 例如別人的作品和角色。送審時，你須同意投稿條款，並確認有權投稿和授權這件作品。詳見[卡面投稿及授權條款](https://github.com/iamreal-tw/iamreal/blob/main/design/face-terms.md)。
5. {#account-stance} **目前不開放特定政治立場的表態。** 包括支持或反對特定政黨、候選人、國家主權或統獨主張的作品，以及以國旗、國徽或政黨標誌為主角的作品。這類卡面要等我們能確認帳號擁有者同意後，才會考慮開放。選舉、遊行、歷史事件的場景，以及其他社會議題的作品，我們會逐件評估。
6. {#brand-marks} **目前不開放品牌和組織的標誌。** 想推出聯名卡面，請私訊 @iamreal.tw。

{#wording} 圖上可以有文字。圖上的中文請使用台灣慣用的正體中文。

{#public-names} 作品名稱會在上架後公開，也適用這一節的內容規範。

## {#legibility} 字和 logo 要看得清楚

島民證明卡上的帳號等文字，和左上角的 logo（台灣島和一張紅色卡片），都由本網站加在你的圖上，不用畫進圖檔。

- {#text-shade} 字有白色和墨色兩種，同一張卡的字都是同一種顏色。
- 白色字讀不清楚時，可以在字的後面加一層深色的漸層（scrim），有{{shadeOptions}}三種。
- {#text-contrast} {#mark-visibility} 送審前，本網站會檢查字和 logo 裡的台灣島，對比是否達到 {{contrastMinimumRatio}}:1。沒有通過時，請調整字色、漸層或圖檔。

![墨色字](/guidelines/lily.png)
{{shadeFigures}}
同一張台灣百合卡面搭配兩種字色和不同漸層的效果

## {#templates} 縮圖和 mini 卡面

{#small-card-views} 除了島民證明頁，卡面也會縮小出現在其他地方，例如瀏覽卡面、設計師頁和 mini 卡面，都不顯示字和 logo。

- **縮圖**：在選卡面的清單裡，顯示縮小的整張圖。
- **mini 卡面**：瀏覽器外掛可以在 Threads 留言旁邊標示帳號有島民證明，並顯示卡面的一部分。

在設計師後台的畫布切換至「mini 卡面」，可以預覽，並調整要顯示哪一部分。

![龜山島](/guidelines/lily.png?artwork=p-turtle-2)
![廟的屋脊](/guidelines/lily.png?artwork=p-temple)
![高鐵](/guidelines/lily.png?artwork=p-hsr)
![台灣藍鵲](/guidelines/lily.png?artwork=p-magpie)
![你的作品](/guidelines/lily.png?artwork=lily)
![台灣黑熊・近看](/guidelines/lily.png?artwork=p-bear-face)
示意：你的作品上架後，在網頁選卡面的清單裡會和其他縮圖並排，最小大約這麼大。

![示意：瀏覽器外掛可以在 Threads 留言的作者旁邊顯示 mini 卡面。](/guidelines/mini-card.svg)

## {#technical} 技術規格

| 項目 | 規格 |
|---|---|
| 畫布比例 | {{cardWidthMm}} : {{cardHeightMm}} |
| 建議的創作尺寸 | {{submissionWidthPx}} × {{submissionHeightPx}} 像素 |
| 可以上傳的格式 | {{sourceFormats}}，原檔最大 {{sourceMaxMiB}} MiB |
| 原檔的像素上限 | 任一邊最多 {{sourceMaxSidePx}} 像素，總像素最多 {{sourceMaxPixelsWan}} 萬 |
| 裁切後的最小尺寸 | {{sourceMinWidthPx}} × {{sourceMinHeightPx}} 像素 |
| 色彩空間 | 建議使用 sRGB |
| 最低對比 | {{contrastMinimumRatio}}:1 |

{#canvas} 卡面以橫式鋪滿整張卡。顯示時，本網站會將四個角切成圓角，半徑是卡寬的 {{cardCornerPercent}}%。

{#artwork-only} 圖檔只放底圖。圓角、字、logo 和漸層都由本網站在顯示時加上，請不要畫進去。整張圖須完全不透明，且只有一個畫面。

{#png-file} {#color-space} 圖檔的比例和樣板不同時，可以在上傳畫面拖曳和縮放，調整取景。只有尺寸不同時，本網站會自動縮放。本網站會把圖轉成符合規格的 PNG，讓你預覽後再上傳。

## {#review} 送審和審查

- 送審後，我們會逐件審查。通過的作品會自動上架；被退回時，你可以在設計師後台查看理由，修改後再送審。
- {#submission-conduct} 上架後發現違反內容規範的卡面，我們會停用這張卡面，已選用的島民證明改顯示預設的卡面。請不要大量送出敷衍或重複的作品，持續發生時我們會停用帳號。
