// The setting of the mail of new feedback (`FEEDBACK_NOTICE`, wrangler.jsonc;
// ADR-0041): the address it is sent from and the one it is sent to, which the
// binding FEEDBACK_MAIL holds too. Neither is a secret: the address it is sent
// to is the one the privacy page gives. The mail reads it (feedback-notice.ts),
// and so does the check of a deploy build (scripts/deploy-build-checks.ts,
// `checkFeedbackNotices`); nothing here reads the environment.

/** The setting `FEEDBACK_NOTICE`, as wrangler.jsonc writes it: the binding FEEDBACK_MAIL holds the same two. */
export interface FeedbackNotice {
  /** The address the mail is sent from, on the subdomain onboarded for sending. */
  readonly from: string;
  /** The maintainers' address it is sent to: the one the privacy page gives. */
  readonly to: string;
}

/** An address as the setting writes one: lowercase, a name, an @ and a domain of two labels or more. */
const ADDRESS = /^[a-z0-9]([a-z0-9._+-]*[a-z0-9])?@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/** What is wrong with the setting's form, or null: `from` and `to` and no other, each an address. Which addresses they are the check of a deploy build's to say. */
export function feedbackNoticeProblem(value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "FEEDBACK_NOTICE is not an object";
  const v = value as Record<string, unknown>;
  if (Object.keys(v).sort().join() !== "from,to") return "FEEDBACK_NOTICE is not an object of from and to";
  if (typeof v.from !== "string" || !ADDRESS.test(v.from)) return "FEEDBACK_NOTICE.from is not an address";
  if (typeof v.to !== "string" || !ADDRESS.test(v.to)) return "FEEDBACK_NOTICE.to is not an address";
  return null;
}
