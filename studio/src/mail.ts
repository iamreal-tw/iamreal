// The studio's mail (README.md, "寄信"): one interface, `sendMail`, to whom
// and which mail. Through Cloudflare's Email Service, by the `send_email`
// binding MAIL, which sends from the one address of the setting
// (`STUDIO.mail_from`) and to any address: a code goes to whoever asked for
// one. No other binding of the repository can send to any address
// (wrangler.jsonc).
//
// Every mail is plain text, and its words are design/copy/studio.md's
// ("信"); test/copy.test.ts holds them to it.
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
        text: `你的驗證碼是 ${mail.code}，10 分鐘內有效。\n\n請回到設計師後台輸入這組驗證碼：${studio}/\n\n如果你沒有要註冊或登入，請忽略這封信。沒有這組驗證碼，別人無法登入。\n`,
      };
    case "not_registered":
      return {
        subject: "這個 Email 還沒有註冊島民證明設計師後台",
        text: `有人在島民證明設計師後台輸入這個 Email 要登入，但這個 Email 還沒有註冊。\n\n想投稿卡面，請先註冊：${studio}/signup\n\n如果不是你，請忽略這封信。\n`,
      };
  }
}

/** Why a mail was not sent, for the live log: Email Service's code (`E_…`), or the error's name. Never its message, which may hold an address. */
const whyNot = (e: unknown): string => {
  const code = (e as { code?: unknown } | null)?.code;
  if (typeof code === "string" && /^E_[A-Z_]{1,60}$/.test(code)) return code;
  return e instanceof Error ? e.name : "unknown";
};

/**
 * Sends `mail` to `to`. Whether it was sent: when it was not, one line of
 * the live log says which kind and why (`whyNot`), with no address, and the
 * caller tells the designer.
 */
export async function sendMail(env: Env, setting: StudioSetting, to: string, mail: Mail): Promise<boolean> {
  try {
    await env.MAIL.send({ to, from: setting.mail_from, ...mailOf(setting, mail) });
    return true;
  } catch (e) {
    console.error(JSON.stringify({ event: "mail_not_sent", mail: mail.kind, error: whyNot(e) }));
    return false;
  }
}
