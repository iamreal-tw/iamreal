import { now } from "#target";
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
  /** Verified against the original receipt and the ordered public file.
   * The timestamp alone cannot order events within the same second. */
  removedAfterReceipt?: { version: number; at: string };
}

type Written = Extract<ListingStatus, { result: "written" }>;
const FORTNIGHT = 14 * 24 * 60 * 60 * 1000;

function checkNotice(notice: LegacyNotice, status: Written | undefined, time: number) {
  const { code, listedAt, version, receivedAt, removedAfterReceipt } = notice;
  const deadline = receivedAt === null ? null : Date.parse(receivedAt) + FORTNIGHT;
  const ref = { code, listedAt, version, due: deadline === null ? null : new Date(deadline).toISOString() };
  const check = (next: string) => ({ ...ref, next, bucket: "check" as const });
  if (receivedAt === null || deadline === null) return check(notice.failed ? "check_delivery" : "find_receipt");
  if (!status) return check("check_public_history");
  const { first, current } = status;
  if (Date.parse(first.at) > Date.parse(listedAt) || Date.parse(current.at) > time) return check("check_version");
  if (version === null || !Number.isSafeInteger(version) || version < 1 || (version === 1 && first.at !== listedAt)) return check("check_version");
  if (current.state === "listed" && status.version === version && current.at === listedAt) {
    return { ...ref, next: time >= deadline ? "overdue" : "handle", bucket: "unfinished" as const };
  }
  // An immediate removal may still be visible. After relisting, require
  // the intervening record and its order relative to the original mail.
  const removed = current.state === "unlisted" && version === 1 && status.version === 2 && Date.parse(current.at) > Date.parse(receivedAt);
  const relisted = current.state === "listed" && status.version === version + 2 &&
    removedAfterReceipt?.version === version + 1 && isListingTime(removedAfterReceipt.at) &&
    Date.parse(receivedAt) <= Date.parse(removedAfterReceipt.at) && Date.parse(removedAfterReceipt.at) <= Date.parse(current.at);
  if (!removed && !relisted) return check("check_version");
  return { ...ref, next: "resolved", bucket: "resolved" as const };
}

/** The rehearsal's independent inbox survives a fake account deletion.
 * Keep only public identifiers and delivery evidence. Duplicate deliveries
 * never move a deadline later. No operation here mails or removes a face. */
export class LegacyInbox {
  readonly #requests = new Map<string, Map<number | null, LegacyNotice>>();
  readonly #matchedReceipts = new Set<string>();

  remember(notice: LegacyNotice) {
    const { code, listedAt, version, receivedAt } = notice;
    const key = `${code}/${listedAt}`;
    if (version === null && receivedAt && this.#matchedReceipts.has(`${key}/${receivedAt}`)) return;
    const versions = this.#requests.get(key) ?? new Map<number | null, LegacyNotice>();
    this.#requests.set(key, versions);
    const prior = versions.get(version);
    const verified = !notice.failed && isListingTime(listedAt) && isListingTime(receivedAt) &&
      Date.parse(listedAt) <= Date.parse(receivedAt) && Date.parse(receivedAt) <= now().getTime();
    if (!verified) {
      if (!prior || (prior.failed && notice.failed === false)) versions.set(version, { code, listedAt, version, receivedAt: null, failed: notice.failed });
      return;
    }
    const earliest = prior?.receivedAt && Date.parse(prior.receivedAt) < Date.parse(receivedAt) ? prior.receivedAt : receivedAt;
    versions.set(version, { ...notice, receivedAt: earliest, removedAfterReceipt: notice.removedAfterReceipt ?? prior?.removedAfterReceipt });
  }

  report(statuses: ReadonlyMap<string, Written>, time: number) {
    const rows = [];
    for (const versions of this.#requests.values()) {
      const unknown = versions.get(null);
      const known = [...versions.values()].filter(n => n.version !== null);
      const current = unknown && statuses.get(unknown.code);
      // A marker without a receipt adds no evidence once matched. A dated
      // notice can only be folded into one unambiguous listing.
      if (unknown && known.length === 0) rows.push(unknown);
      else if (unknown?.receivedAt) {
        const only = known[0];
        const firstListing = known.length === 1 && only?.version === 1 && current?.version === 1 && current.first.at === unknown.listedAt;
        if (firstListing || known.some(n => n.receivedAt === unknown.receivedAt)) {
          // Keep this match across later removals and account deletion.
          if (firstListing) {
            this.remember({ ...unknown, version: 1 });
            known[0] = versions.get(1)!;
          }
          this.#matchedReceipts.add(`${unknown.code}/${unknown.listedAt}/${unknown.receivedAt}`);
          versions.delete(null);
        } else rows.push(unknown);
      }
      rows.push(...known);
    }
    return rows.map(notice => checkNotice(notice, statuses.get(notice.code), time));
  }
}
