# 商店的下載徽章

Apple 和 Google 官方的正體中文（台灣）下載徽章，用在正式網站沒裝 app 時的那一頁（`design/copy/app-domain.md`）和手機上的單張卡面頁（`design/copy/face-page.md`）。圖檔照原檔，一個位元組都不改；圖和商標屬於 Apple Inc. 和 Google LLC，不在這個程式庫的 Apache License 2.0 裡。

| 檔案 | 出處 | 使用規範 |
|---|---|---|
| `app-store.svg` | [App Store Marketing Tools](https://tools.applemediaservices.com/api/badges/download-on-the-app-store/black/zh-tw?size=250x83)，黑色版，2026-12-24 下載 | [App Store Marketing Guidelines](https://developer.apple.com/app-store/marketing/guidelines/) |
| `google-play.svg` | [Partner Marketing Hub](https://partnermarketinghub.withgoogle.com/brands/google-play/google-play/lockups-icons-badges/?folder=65627)，`Badge_GetItOnGP_zhhanttw_Digital_Fullcolor_GooglePlay`（2026-10-06 的版本），2026-12-24 下載 | 同一頁的 Badges |

用的時候照兩家的規範（2026-12-24 讀的）：

- 不改圖、不改色、不旋轉、不做動畫
- 和其他商店的徽章放在一起時，App Store 用黑色版、排在第一個；Google Play 的大小和其他徽章相同或更大
- 高度：App Store 至少 40px，Google Play 至少 28px
- 四周留白至少是徽章高度的四分之一
- App Store 徽章要附 Apple 的商標標示，提到 Apple 和 Apple 標誌
- 不拿舊的圖：Google 要求用 Partner Marketing Hub 上最新的版本

換了圖檔之後，在 `worker/` 執行 `node --experimental-strip-types scripts/store-badges.ts`，後端的那一份跟著重寫。
