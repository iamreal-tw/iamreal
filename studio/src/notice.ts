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

/** Several listings can share a timestamp. Keep each unassigned receipt
 * until the maintainer or the public history identifies its version. */
interface Deliveries {
  versions: Map<number, LegacyNotice>;
  unassigned: Map<string, LegacyNotice>;
  matched: Set<string>;
  marker?: LegacyNotice;
}

/** The rehearsal's independent inbox survives a fake account deletion.
 * Keep only public identifiers and delivery evidence. Duplicate deliveries
 * never move a deadline later. No operation here mails or removes a face. */
export class LegacyInbox {
  readonly #requests = new Map<string, Deliveries>();

  remember(notice: LegacyNotice) {
    const { code, listedAt, version, receivedAt } = notice;
    const key = `${code}/${listedAt}`;
    const group: Deliveries = this.#requests.get(key) ?? { versions: new Map(), unassigned: new Map(), matched: new Set() };
    this.#requests.set(key, group);
    const verified = !notice.failed && isListingTime(listedAt) && isListingTime(receivedAt) &&
      Date.parse(listedAt) <= Date.parse(receivedAt) && Date.parse(receivedAt) <= now().getTime();
    if (!verified) {
      const marker = { code, listedAt, version, receivedAt: null, failed: notice.failed };
      if (version !== null) {
        if (!group.versions.has(version)) group.versions.set(version, marker);
      } else if (!group.marker || (group.marker.failed && notice.failed === false)) group.marker = marker;
      return;
    }
    if (version === null) {
      if (!group.matched.has(receivedAt)) group.unassigned.set(receivedAt, notice);
      return;
    }
    group.matched.add(receivedAt);
    group.unassigned.delete(receivedAt);
    const prior = group.versions.get(version);
    const earliest = prior?.receivedAt && Date.parse(prior.receivedAt) < Date.parse(receivedAt) ? prior.receivedAt : receivedAt;
    group.versions.set(version, { ...notice, receivedAt: earliest, removedAfterReceipt: notice.removedAfterReceipt ?? prior?.removedAfterReceipt });
  }

  report(statuses: ReadonlyMap<string, Written>, time: number) {
    const rows = [];
    for (const { versions, unassigned, marker } of this.#requests.values()) {
      const first = versions.get(1);
      const status = first && statuses.get(first.code);
      // Only a single first listing rules out a same-second relisting.
      // Record every match so even a whole batch can be replayed later.
      if (first?.receivedAt && versions.size === 1 && status?.version === 1 && status.first.at === first.listedAt) {
        for (const receipt of unassigned.values()) this.remember({ ...receipt, version: 1 });
      }
      if (marker && !versions.size && !unassigned.size) rows.push(marker);
      rows.push(...unassigned.values(), ...versions.values());
    }
    return rows.map(notice => checkNotice(notice, statuses.get(notice.code), time));
  }
}
