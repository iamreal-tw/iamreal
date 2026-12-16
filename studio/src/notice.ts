import { accountsOf } from "./accounts.ts";
import { sendMail } from "./mail.ts";
import { type StudioSetting, isReviewSetting } from "./setting.ts";

export async function noticeNew(env: Env, setting: StudioSetting, time: Date): Promise<void> {
  const review: unknown = (env as { REVIEW?: unknown }).REVIEW;
  if (review === undefined) return;
  if (!isReviewSetting(review)) {
    console.error(JSON.stringify({ event: "mail_not_sent", mail: "new_works", error: "settings" }));
    return;
  }
  const accounts = accountsOf(env);
  const fresh = await accounts.newOnes(time.getTime());
  if (fresh !== null && (await sendMail(env, setting, review.notify_to, { kind: "new_works", count: fresh.count }))) await accounts.toldOf(fresh.through);
}
