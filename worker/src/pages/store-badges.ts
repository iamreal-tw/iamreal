// The two stores' official download badges, linked to the app's page in each
// store, and the trademark line a page that shows them carries: the app
// domain's page for a phone without the app (./no-app.ts,
// design/copy/app-domain.md) and the page of a card face on a phone
// (./face-page.tsx, design/copy/face-page.md). The rules of use are in
// design/store-badges/README.md: App Store first, the artwork unchanged.
import { APP_STORE_BADGE_PATH, GOOGLE_PLAY_BADGE_PATH } from "../store-badges.ts";
import { APP_STORE, GOOGLE_PLAY } from "./face.ts";
import { html } from "./html.ts";

/** One badge; `action` is the count a press of it sends (spec/counts.md), or null on a page that sends none. */
const badge = (href: string, path: string, alt: string, action: string | null) =>
  html`<a href="${href}"${action === null ? "" : html` data-count="${action}"`}><img src="${path}" alt="${alt}"></a>`;

/** The two badges, their presses counted or not. */
export const storeBadges = ({ counted }: { counted: boolean }) => html`<p class="store-badges">${[
  badge(APP_STORE, APP_STORE_BADGE_PATH, "在 App Store 下載", counted ? "download_app_ios" : null),
  badge(GOOGLE_PLAY, GOOGLE_PLAY_BADGE_PATH, "在 Google Play 下載", counted ? "download_app_android" : null),
]}</p>`;

/** Whose trademarks the badges are. Only on a page that shows them. */
export const TRADEMARKS = html`<p class="small trademarks">Apple 和 Apple 標誌是 Apple Inc. 在美國及其他國家註冊的商標，App Store 是 Apple Inc. 的服務標誌。Google Play 和 Google Play 標誌是 Google LLC 的商標。</p>`;
