import { html } from "./html.ts";

export const OFFICIAL_THREADS_ACCOUNT = "iamreal.tw";
export const OWNER_SETTINGS_TITLE = "你要讓哪些島民證明顯示你的 Threads 帳號？";
export const OWNER_SETTINGS_SUFFIX = "/settings";
export const ownerSettingsPath = (account: string): string => `/threads/@${account}${OWNER_SETTINGS_SUFFIX}`;

export function ownerSettingsEntry(account: string, hasSetting: boolean) {
  const explanation = hasSetting ? "你可以改成只讓某一張顯示，或恢復顯示。" : "你可以決定哪些島民證明能顯示它。";
  return html`<p>這是你的 Threads 帳號嗎？${explanation}<a href="${ownerSettingsPath(account)}">設定顯示方式</a></p>`;
}
