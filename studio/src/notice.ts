// The mail that tells the maintainers there are new sign-ups (issue #768;
// the way of the back end's mail of new feedback, ADR-0041 "有新的回饋時").
// The hourly schedule (index.ts) runs it: when accounts wait that no mail
// told of, and no mail was tried in this hour (UTC), it sends one to the
// address of the setting `REVIEW`.
//
// The mail says how many and where the review pages are, and nothing else:
// no email, name or link of a designer (mails.ts). What goes into the
// maintainers' mailbox is kept there, past anything the studio deletes.
//
// A mail that is not sent is tried no more in that hour, and the next
// hour's counts those sign-ups too (accounts.ts, `newSignups`, `toldOf`). An
// environment without `REVIEW` sends none: it has no review pages to go to.
import { accountsOf } from "./accounts.ts";
import { sendMail } from "./mail.ts";
import { type StudioSetting, isReviewSetting } from "./setting.ts";

/** Sends the mail of new sign-ups, if one is due at `time`. */
export async function noticeNewSignups(env: Env, setting: StudioSetting, time: Date): Promise<void> {
  const review: unknown = (env as { REVIEW?: unknown }).REVIEW;
  if (review === undefined) return;
  if (!isReviewSetting(review)) {
    console.error(JSON.stringify({ event: "mail_not_sent", mail: "new_signups", error: "settings" }));
    return;
  }
  const accounts = accountsOf(env);
  const fresh = await accounts.newSignups(time.getTime());
  if (fresh === null) return;
  if (await sendMail(env, setting, review.notify_to, { kind: "new_signups", count: fresh.count })) await accounts.toldOf(fresh.through);
}
