// The studio's mails (mail.ts sends them): which there are, and the words
// of each. Every mail is plain text, and its words are
// design/copy/studio.md's ("信"); test/copy.test.ts holds them to it. This
// file holds no code of the Worker's runtime, so that the test reads it on
// its own.
import { type StudioSetting, addressesOf } from "./setting.ts";

/** The mails there are, each with what it says besides its fixed words. */
export type Mail =
  /** A code, to log in with or to finish signing up. */
  | { readonly kind: "code"; readonly code: string }
  | { readonly kind: "email_change_code"; readonly code: string }
  | { readonly kind: "email_changed" }
  | { readonly kind: "threads_confirmed" }
  | { readonly kind: "takedown"; readonly code: string }
  /** Someone asked to log in with an email that has no account. */
  | { readonly kind: "not_registered" }
  /** Someone asked to log in or to sign up with an email whose account was disabled. */
  | { readonly kind: "disabled" }
  /** A maintainer returned a work. Which one and why are on its page, and not in the mail. */
  | { readonly kind: "returned" }
  /** A work of the designer's is listed: its public page and picture. */
  | { readonly kind: "published"; readonly unlisted: boolean; readonly code: string; readonly picture: string }
  | { readonly kind: "listed"; readonly code: string; readonly picture: string }
  /** To the maintainers: `count` works are in review that no mail told them of. It holds nothing of a designer or a work. */
  | { readonly kind: "new_works"; readonly count: number };

/** A mail's subject and text, for the studio of `setting`. */
export function mailOf(setting: StudioSetting, mail: Mail): { subject: string; text: string } {
  const studio = `https://${setting.host}`;
  switch (mail.kind) {
    case "code":
      return {
        subject: "島民證明設計師後台的驗證碼",
        text: `你的驗證碼是 ${mail.code}，10 分鐘內有效。\n\n請在設計師後台輸入驗證碼的那一頁輸入這組驗證碼。如果那一頁已經關掉，請到 ${studio}/ 重新開始。\n\n如果你沒有要註冊或登入，請忽略這封信。沒有這組驗證碼，別人無法登入。\n`,
      };
    case "email_change_code":
      return {
        subject: "島民證明設計師後台更換 Email 的驗證碼",
        text: `你的驗證碼是 ${mail.code}，10 分鐘內有效。\n\n請在設計師後台輸入這組驗證碼，以確認新的 Email。\n\n如果你沒有要更換 Email，請忽略這封信。\n`,
      };
    case "email_changed":
      return {
        subject: "島民證明設計師後台的登入 Email 已更換",
        text: `你的設計師帳號已改用新的 Email 登入。\n\n如果你沒有更換 Email，請寫信到隱私權說明上的聯絡信箱：https://${setting.site}/privacy\n`,
      };
    case "threads_confirmed":
      return {
        subject: "島民證明設計師帳號已確認",
        text: `我們已確認你的 Threads 帳號。\n\n登入設計師後台：${studio}/login\n`,
      };
    case "takedown":
      return {
        subject: "有設計師要求下架卡面",
        text: `有設計師要求下架代號為 ${mail.code} 的卡面。\n\n請到管理後台的「卡面」頁面處理。\n`,
      };
    case "not_registered":
      return {
        subject: "這個 Email 還沒有在島民證明設計師後台註冊",
        text: `有人在島民證明設計師後台輸入這個 Email 要登入，但這個 Email 還沒有註冊。\n\n想投稿卡面，請先註冊：${studio}/signup\n\n如果不是你，請忽略這封信。\n`,
      };
    case "disabled":
      return {
        subject: "這個 Email 的設計師帳號已經停用",
        text: `有人在島民證明設計師後台輸入這個 Email 要註冊或登入。這個 Email 的設計師帳號已經停用，無法登入，也無法再註冊。\n\n如有疑問，請寫信到隱私權說明上的聯絡信箱：https://${setting.site}/privacy\n\n如果不是你，請忽略這封信。\n`,
      };
    case "returned":
      return {
        subject: "你送審的一件作品被退回",
        text: `你在島民證明設計師後台送審的一件作品被退回。\n\n退回的理由寫在這件作品的頁面上。修改之後，可以再次送審。\n\n登入設計師後台：${studio}/login\n`,
      };
    case "published":
      return mail.unlisted ? {
        subject: "你發布的一件作品目前已下架",
        text: `你在島民證明設計師後台發布的一件作品曾經上架，目前已下架。持卡人目前無法選用這張卡面。\n\n這張卡面的頁面：${addressesOf(setting, mail).facePage}\n`,
      } : {
        subject: "你發布的一件作品已上架",
        text: `你在島民證明設計師後台發布的一件作品已上架。持卡人可以選用這張卡面。\n\n這張卡面的頁面：${addressesOf(setting, mail).facePage}\n`,
      };
    case "listed": {
      const addresses = addressesOf(setting, mail);
      return {
        subject: "你送審的一件作品已經上架",
        text: `你在島民證明設計師後台送審的一件作品已通過審核並上架。持卡人可以選用這張卡面。\n\n可以分享的連結：\n島民證明的網站：${addresses.site}\n這張卡面的圖檔：${addresses.picture}\n這張卡面的頁面：${addresses.facePage}\n\n登入設計師後台：${studio}/login\n`,
      };
    }
    case "new_works":
      return {
        subject: `設計師後台有 ${mail.count} 件新送審的作品`,
        text: `設計師後台（${setting.host}）有 ${mail.count} 件新送審的作品還沒通知過，等待審核。\n\n審核頁：${studio}/admin/works\n`,
      };
  }
}
