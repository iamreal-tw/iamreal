import type { ListingStatus } from "../../worker/src/studio-listing.ts";
import { isListingTime } from "./listing.ts";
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

/** Evidence from the original inbox and public listing history. A marker
 * in works supplies only code and listedAt, never version or receivedAt. */
export interface LegacyNotice {
  code: string;
  listedAt: string;
  version: number | null;
  receivedAt: string | null;
  failed?: boolean;
}

type Written = Extract<ListingStatus, { result: "written" }>;
const FORTNIGHT = 14 * 24 * 60 * 60 * 1000;

function checkNotice(notice: LegacyNotice, status: Written | undefined, time: number) {
  const { code, listedAt, version, receivedAt } = notice;
  const ref = { code, listedAt, version };
  if (!isListingTime(listedAt) || !isListingTime(receivedAt) || Date.parse(receivedAt) < Date.parse(listedAt) || Date.parse(receivedAt) > time) {
    return { ...ref, next: notice.failed ? "check_delivery" : "find_receipt", due: null };
  }
  const deadline = Date.parse(receivedAt) + FORTNIGHT;
  const dated = { ...ref, due: new Date(deadline).toISOString() };
  if (!status) return { ...dated, next: "check_public_history" };
  const { first, current } = status;
  if (version === null || !Number.isSafeInteger(version) || version < 1 || (version === 1 && first.at !== listedAt)) {
    return { ...dated, next: "check_version" };
  }
  if (current.state === "unlisted") {
    // Only the original listing and its immediate removal can be checked
    // here without reconstructing intermediate versions from the file.
    const removed = version === 1 && status.version === 2 && Date.parse(current.at) >= Date.parse(receivedAt);
    return { ...dated, next: removed ? "resolved" : "check_version" };
  }
  if (status.version !== version || current.at !== listedAt) return { ...dated, next: "check_version" };
  return { ...dated, next: time >= deadline ? "overdue" : "handle" };
}

/** The rehearsal's independent inbox survives a fake account deletion.
 * Keep only public identifiers and delivery evidence. Duplicate deliveries
 * never move a deadline later. No operation here mails or removes a face. */
export class LegacyInbox {
  readonly #requests = new Map<string, LegacyNotice>();

  remember(notice: LegacyNotice) {
    const key = `${notice.code}/${notice.listedAt}/`;
    if (notice.version !== null) this.#requests.delete(key);
    else if ([...this.#requests.keys()].some(k => k.startsWith(key) && k !== key)) return;
    const id = key + (notice.version ?? "");
    const prior = this.#requests.get(id);
    if (!prior || (prior.failed && notice.failed === false) ||
        (isListingTime(notice.receivedAt) && (!isListingTime(prior.receivedAt) || Date.parse(notice.receivedAt) < Date.parse(prior.receivedAt)))) {
      this.#requests.set(id, notice);
    }
  }

  report(statuses: ReadonlyMap<string, Written>, time: number) {
    return [...this.#requests.values()].map(notice => checkNotice(notice, statuses.get(notice.code), time));
  }
}
