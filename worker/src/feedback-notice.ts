// The mail that tells the maintainers there is new feedback (worker/docs/feedback.md,
// "通知信"). The hourly schedule (index.ts) runs it: when
// feedback was received since the last mail, and no mail went in this hour
// (UTC), it sends one through the `send_email` binding FEEDBACK_MAIL, which
// sends to the maintainers' one address and from the one address of the
// subdomain onboarded for sending, whatever it is asked (wrangler.jsonc).
//
// The mail says which site has how many new feedback and where its admin
// is, and nothing else: no text, email, device or name of a feedback. What
// goes into Gmail is kept there, past the 90 days of the bucket (ADR-0041).
//
// What the last mail told of is one small object of the bucket that is not
// public, `NOTICE_KEY`: when a mail was last tried, and the name of the newest
// feedback a mail that went counted. Outside `feedback/`, so the lifecycle
// rule of feedback leaves it and the listings of feedback never see it; it
// holds nothing a feedback holds. A mail that is not sent is tried no more in
// that hour: the time is written, the name is not, and the next hour's mail
// counts those too.
import { NAME, namesAfter } from "./admin/feedback-store.ts";
import { type AdminSetting, isAdminSetting } from "./admin/setting.ts";
import { type FeedbackNotice, feedbackNoticeProblem } from "./feedback-notice-setting.ts";

/** Where what the last mail told of is kept, in the bucket that is not public: under no prefix of the bucket's lifecycle rules. */
const NOTICE_KEY = "notices/feedback.json";

/** What the last mail told of, as `NOTICE_KEY` holds it. */
interface LastNotice {
  /** When a mail was last tried, sent or not, an ISO time. */
  readonly tried: string;
  /** The name of the newest feedback a mail that went counted; null before the first. */
  readonly through: string | null;
}

const lastNoticeOf = (text: string): LastNotice | null => {
  try {
    const v = JSON.parse(text) as Record<string, unknown>;
    if (typeof v.tried === "string" && !Number.isNaN(Date.parse(v.tried)) && (v.through === null || (typeof v.through === "string" && NAME.test(v.through)))) return { tried: v.tried, through: v.through };
  } catch {
    // Not JSON: as if there were none.
  }
  return null;
};

/** The site's name as the mail says it. */
const SITE_NAMES = { test: "測試網站", production: "正式網站" } as const;

/** The mail of `count` new feedback. */
function noticeMail(kind: keyof typeof SITE_NAMES, admin: AdminSetting, notice: FeedbackNotice, count: number): { to: string; from: string; subject: string; text: string } {
  const site = SITE_NAMES[kind];
  // A name no other module has, so that the bundle keeps it: the check of a deploy build reads the address as the code writes it (scripts/deploy-build-checks.ts, `PAGE_ADDRESSES`).
  const noticeAdminHost = admin.host;
  return {
    to: notice.to,
    from: notice.from,
    subject: `${site}有 ${count} 份新的回饋`,
    text: `${site}有 ${count} 份還沒通知過的回饋。\n\n管理後台：https://${noticeAdminHost}/admin/\n`,
  };
}

/** Why a mail was not sent, for the live log: Email Service's code (`E_…`), or the error's name. Never its message, which may hold an address. */
const whyNot = (e: unknown): string => {
  const code = (e as { code?: unknown } | null)?.code;
  if (typeof code === "string" && /^E_[A-Z_]{1,60}$/.test(code)) return code;
  return e instanceof Error ? e.name : "unknown";
};

/**
 * Sends the mail of new feedback if there is any since the last mail and no
 * mail went in the hour of `time` (UTC). An environment without the setting
 * (FEEDBACK_NOTICE) or without the admin sends none. Says in one line of the
 * live log when a mail is not sent or not recorded; throws if the bucket
 * cannot be read.
 */
export async function noticeNewFeedback(env: Env, time: Date): Promise<void> {
  const notice: unknown = (env as { FEEDBACK_NOTICE?: unknown }).FEEDBACK_NOTICE;
  const admin: unknown = (env as { ADMIN?: unknown }).ADMIN;
  const mail = (env as { FEEDBACK_MAIL?: SendEmail }).FEEDBACK_MAIL;
  const kind: unknown = env.PROOF_LOG_KIND;
  if (notice === undefined && (mail === undefined || (kind === "production" && admin === undefined))) return;
  if (feedbackNoticeProblem(notice) !== null || !isAdminSetting(admin) || mail === undefined || (kind !== "test" && kind !== "production")) {
    console.error(JSON.stringify({ event: "feedback_notice_not_sent", error: "settings" }));
    return;
  }
  const stored = await env.CONNECTION_LOG.get(NOTICE_KEY);
  const last = stored === null ? null : lastNoticeOf(await stored.text());
  if (last !== null && last.tried.slice(0, 13) === time.toISOString().slice(0, 13)) return;
  const names = await namesAfter(env.CONNECTION_LOG, last?.through ?? null);
  if (names.length === 0) return;
  let through = last?.through ?? null;
  try {
    await mail.send(noticeMail(kind, admin, notice as FeedbackNotice, names.length));
    through = names[names.length - 1]!;
  } catch (e) {
    console.error(JSON.stringify({ event: "feedback_notice_not_sent", error: whyNot(e) }));
  }
  try {
    const next: LastNotice = { tried: time.toISOString(), through };
    await env.CONNECTION_LOG.put(NOTICE_KEY, `${JSON.stringify(next)}\n`, { httpMetadata: { contentType: "application/json" } });
  } catch (e) {
    // The next hour's mail counts from where the last one that went did.
    console.error(JSON.stringify({ event: "feedback_notice_not_recorded", error: e instanceof Error ? e.name : "unknown" }));
  }
}
