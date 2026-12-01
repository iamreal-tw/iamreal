// The studio's mail (README.md, "寄信"): one interface, `sendMail`, to whom
// and which mail. Through Cloudflare's Email Service, by the `send_email`
// binding MAIL, which sends from the one address of the setting
// (`STUDIO.mail_from`) and to any address: a code goes to whoever asked for
// one. No other binding of the repository can send to any address
// (wrangler.jsonc).
//
// Every mail is plain text; the mails there are and their words are
// mails.ts's.
import { type Mail, mailOf } from "./mails.ts";
import type { StudioSetting } from "./setting.ts";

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
