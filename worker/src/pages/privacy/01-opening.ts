// design/copy/privacy/01-opening.md, section 1: the page's title, and the
// paragraphs after the day of the last change (../privacy.tsx). The last
// sentence of the first paragraph names the site's own data and designers'
// studio: the production site's as 01-opening.md writes it, a test log's site's
// test ones (design/copy/test-site.md, 隱私權說明的第一段).
export const TITLE = "隱私權說明";

const ALSO_APPLIES = {
  production: "本說明也適用於 data.iamreal.tw 和設計師後台 studio.iamreal.tw。",
  test: "本說明也適用於 test-data.iamreal.tw 和設計師後台的測試站 test-studio.iamreal.tw。",
} as const;

/** The paragraphs after the day of the last change, on a test log's site (`testLog`) or the production site. */
export function opening(testLog: boolean): readonly string[] {
  return [
    `我們透過 iamreal.tw（本網站）和 app 蒐集資料，以維持服務及可獨立驗證的公開證明紀錄、防止濫用，以及處理回饋。${ALSO_APPLIES[testLog ? "test" : "production"]}`,
    "維護者：Opass Chang 與他所信任的維護者\n聯絡信箱：th33ts@gmail.com",
  ];
}
