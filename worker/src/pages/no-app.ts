// The page for a phone without the app, on the app domain (src/app-domain.ts):
// design/copy/app-domain.md. A document of its own, not the visitors'
// layout: it has no navigation bar or footer, and its one link to the site
// is written whole. A face link tells the holder which face to find. No script: it
// tells no device from another and sends nobody anywhere by itself. No link
// preview and no counts (#527). On a test log's site it has the mark of a
// test log above everything else (design/copy/test-site.md), as every page
// of the site has, and it links to the test app's test in the store; on the
// production log's site it links to the production app's two store pages.
import { APP_STORE, GOOGLE_PLAY } from "./face.ts";
import { facePagePath, findFaceInApp } from "./face-links.ts";
import { html } from "./html.ts";
import { CSS_PATH, FAVICON_PATH, type Site, publicSiteRoot, testProofLogMark } from "./layout.ts";
import { APP_STORE_BADGE_PATH, GOOGLE_PLAY_BADGE_PATH } from "../store-badges.ts";

/**
 * The store's test the test site's page links to (app-domain.md): the test
 * app's on Google Play, the app that connects to the test site (ADR-0036).
 * The test app's TestFlight has no public link. Written whole, for the deploy
 * build's check of addresses (scripts/deploy-build-checks.ts, `PAGE_ADDRESSES`).
 */
export const GOOGLE_PLAY_TEST = "https://play.google.com/apps/testing/tw.iamreal.app.test";

/** The page of a site's app domain: the test site's when the site has the date its log was last cleared on, the production site's when it has none. */
export function noAppPage(site: Site, face: { code: string; name: string } | null): string {
  const clearedOn = site.testProofLogClearedOn;
  const title = clearedOn === null ? "「島民證明」app" : "「島民證明」測試 app";
  const facePath = face === null ? null : facePagePath(face.code);
  return html`<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title}｜島民證明</title>
<link rel="stylesheet" href="${CSS_PATH}">
<link rel="icon" href="${FAVICON_PATH}">
</head>
<body class="no-app">
${clearedOn === null ? "" : testProofLogMark(clearedOn)}
<main>
<h1 class="title">${title}</h1>
<p>用手機感應自然人憑證，取得一張島民證明。不需要讀卡機。</p>
${clearedOn === null
  ? html`<p class="store-badges"><a href="${APP_STORE}"><img src="${APP_STORE_BADGE_PATH}" alt="在 App Store 下載"></a>
<a href="${GOOGLE_PLAY}"><img src="${GOOGLE_PLAY_BADGE_PATH}" alt="在 Google Play 下載"></a></p>`
  : html`<p class="stores"><a class="button" href="${GOOGLE_PLAY_TEST}">Android：加入 Google Play 測試</a></p>
<p class="small">Android 要先列入測試名單。</p>`}
<h2>已經裝了 app？</h2>
<p>直接從手機的主畫面打開島民證明的 app。</p>
${face === null ? "" : html`<p class="small">${findFaceInApp(face.name)}</p>`}
<p class="small">需要有 NFC 的手機：iPhone（iOS 15 以上）或 Android（10 以上）。</p>
<p class="back">${facePath === null
  ? html`<a href="${publicSiteRoot(site)}">回到 ${site.host}</a>`
  : html`<a href="https://${site.host}${facePath}">查看卡面</a>`}</p>
${clearedOn === null ? html`<p class="small trademarks">Apple 和 Apple 標誌是 Apple Inc. 在美國及其他國家註冊的商標，App Store 是 Apple Inc. 的服務標誌。Google Play 和 Google Play 標誌是 Google LLC 的商標。</p>` : ""}
</main>
</body>
</html>
`.text;
}
