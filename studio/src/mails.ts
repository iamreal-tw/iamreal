// The studio's mails (mail.ts sends them): which there are, and the words
// of each. Every mail is plain text, and its words are
// design/copy/studio.md's ("信"); test/copy.test.ts holds them to it. This
// file holds no code of the Worker's runtime, so that the test reads it on
// its own.
import type { StudioSetting } from "./setting.ts";

/** The mails there are, each with what it says besides its fixed words. */
export type Mail =
  /** A code, to log in with or to finish signing up. */
  | { readonly kind: "code"; readonly code: string }
  /** Someone asked to log in with an email that has no account. */
  | { readonly kind: "not_registered" };

/** A mail's subject and text, for the studio of `setting`. */
export function mailOf(setting: StudioSetting, mail: Mail): { subject: string; text: string } {
  const studio = `https://${setting.host}`;
  switch (mail.kind) {
    case "code":
      return {
        subject: "島民證明設計師後台的驗證碼",
        text: `你的驗證碼是 ${mail.code}，10 分鐘內有效。\n\n請在設計師後台輸入驗證碼的那一頁輸入這組驗證碼。如果那一頁已經關掉，請到 ${studio}/login 重新寄送驗證碼。\n\n如果你沒有要註冊或登入，請忽略這封信。沒有這組驗證碼，別人無法登入。\n`,
      };
    case "not_registered":
      return {
        subject: "這個 Email 還沒有在島民證明設計師後台註冊",
        text: `有人在島民證明設計師後台輸入這個 Email 要登入，但這個 Email 還沒有註冊。\n\n想投稿卡面，請先註冊：${studio}/signup\n\n如果不是你，請忽略這封信。\n`,
      };
  }
}
