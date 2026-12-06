// The mails that tell the maintainers there are new sign-ups (issue #768)
// and new works to review (#770); the way of the back end's mail of new
// feedback (worker/docs/feedback.md, "通知信"). The hourly schedule (index.ts) runs
// them: when accounts wait, or works are in review, that no mail told of,
// and no mail of their kind was tried in this hour (UTC), it sends one to
// the address of the setting `REVIEW`.
//
// A mail says how many and where the review pages are, and nothing else:
// no email, name, link or work of a designer (mails.ts). What goes into the
// maintainers' mailbox is kept there, past anything the studio deletes.
//
// A mail that is not sent is tried no more in that hour, and the next
// hour's counts those too (accounts.ts, `newOnes`, `toldOf`). An
// environment without `REVIEW` sends none: it has no review pages to go to.
import { accountsOf } from "./accounts.ts";
import { sendMail } from "./mail.ts";
import { type StudioSetting, isReviewSetting } from "./setting.ts";

/** What there may be a mail of, and which mail. */
const KINDS = { signups: "new_signups", works: "new_works" } as const;

/** Sends the mails of new sign-ups and of new works to review, each if it is due at `time`. */
export async function noticeNew(env: Env, setting: StudioSetting, time: Date): Promise<void> {
  const review: unknown = (env as { REVIEW?: unknown }).REVIEW;
  if (review === undefined) return;
  if (!isReviewSetting(review)) {
    console.error(JSON.stringify({ event: "mail_not_sent", mail: "new_signups", error: "settings" }));
    return;
  }
  const accounts = accountsOf(env);
  for (const kind of ["signups", "works"] as const) {
    const fresh = await accounts.newOnes(kind, time.getTime());
    if (fresh !== null && (await sendMail(env, setting, review.notify_to, { kind: KINDS[kind], count: fresh.count }))) await accounts.toldOf(kind, fresh.through);
  }
}
