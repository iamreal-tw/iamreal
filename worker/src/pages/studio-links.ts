// The designers' studio's public pages the site links to. A test log's site
// (`testLog`) links to the test studio's only (design/copy/test-site.md,
// 設計師後台的連結), the production site to the production studio's only.
export const studioLinks = (testLog: boolean): { readonly signUp: string; readonly trial: string } => testLog
  ? { signUp: "https://test-studio.iamreal.tw/signup", trial: "https://test-studio.iamreal.tw/trial" }
  : { signUp: "https://studio.iamreal.tw/signup", trial: "https://studio.iamreal.tw/trial" };
