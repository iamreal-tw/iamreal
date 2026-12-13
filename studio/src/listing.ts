// Listing a work a maintainer approved (README.md, "上架"; #771): the studio
// asks the back end, by the one binding it has to it (wrangler.jsonc,
// `BACK_END`; worker/src/for-studio.ts), and keeps what came of it.
//
// The work is approved first (accounts.ts, `approveWork`): from then on nothing of it changes, so
// what the back end is asked is the same every time. Then:
//
// - listed: the work is, with the code the back end answers, and its
//   designer is mailed. The back end gives the same face back when it is
//   asked again, so pressing twice, or again after an answer was lost, is
//   one face and one mail;
// - refused: nothing was listed, the work is in review again, and the review
//   page says what did not pass;
// - no answer, or the back end could not write: the work stays approved,
//   and the review pages have a button that asks again.
import type { AskedByStudio, ListingQuery, ListingStatus, StudioListing } from "../../worker/src/studio-listing.ts";
import { faceKey, isFaceCode, isSeriesCode } from "../../worker/src/face-list.ts";
import { accountsOf } from "./accounts.ts";
import { sendMail } from "./mail.ts";
import type { StudioSetting } from "./setting.ts";
import type { ReviewRefusal } from "./work.ts";

/**
 * What came of it. `not_mailed`: listed, but the mail did not go.
 * `already`: another press of the button listed it. `gone`: it was not approved any
 * more, and is not listed. `not_kept`: listed, but the studio has the
 * work no more, since its account was disabled while the back end was asked.
 */
export type Came = { readonly came: "listed" | "already" | "not_mailed" | "not_answered" | "threads_missing" | "gone" | "not_kept" } | { readonly came: "refused"; readonly why: ReviewRefusal };

export const isListingTime = (value: unknown): value is string =>
  typeof value === "string" && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().replace(".000Z", "Z") === value;

/** A missing method, old answer or incomplete receipt never authorizes a change. */
function checkedStatus(query: ListingQuery, answer: ListingStatus): ListingStatus {
  const unknown = { result: "unknown" } as const;
  if (answer.result === "not_written") return query.at === null ? answer : unknown;
  if (answer.result !== "written") return ["partial", "processing", "unavailable", "unknown"].includes(answer.result) ? answer : unknown;
  const { first, version, current } = answer;
  if (!Number.isSafeInteger(version) || version < 1 || !isFaceCode(first.code) ||
      (query.code !== null && first.code !== query.code) || first.picture !== faceKey(query.sha256) ||
      (first.series !== null && !isSeriesCode(first.series)) || (query.at !== null && first.at !== query.at) ||
      !isListingTime(first.at) || !isListingTime(current.at) || current.canRestore !== false) return unknown;
  if (current.state === "listed") return answer;
  if (current.state !== "unlisted" || !["designer", "maintainer", "unknown"].includes(current.by) ||
      !["requested", "curation", "technical", "review", "unknown"].includes(current.reason)) return unknown;
  return answer;
}

export async function listingStatus(env: Env, id: string, viewer: { token: string; time: number } | "review"): Promise<ListingStatus> {
  try {
    const query = await accountsOf(env).listingQuery(id, viewer);
    if (!query) return { result: "unknown" };
    return checkedStatus(query, await (env.BACK_END as unknown as AskedByStudio).listingStatus(query));
  } catch {
    return { result: "unavailable" };
  }
}

/** Asks the back end to list the approved work of this ID. */
export async function listWork(env: Env, setting: StudioSetting, id: string): Promise<Came> {
  const accounts = accountsOf(env);
  const otherwise = async (): Promise<Came> => ({ came: (await accounts.isListed(id)) ? "already" : "gone" });
  const approved = await accounts.toList(id);
  if (approved === "threads_missing") return { came: approved };
  if (approved === null) return otherwise();
  let answer: StudioListing;
  try {
    answer = await (env.BACK_END as unknown as AskedByStudio).list(approved.work);
  } catch (e) {
    console.error(JSON.stringify({ event: "work_not_listed", error: e instanceof Error ? e.name : "unknown" }));
    return { came: "not_answered" };
  }
  if (answer.came === "not_written") {
    console.error(JSON.stringify({ event: "work_not_listed", error: "not_written" }));
    return { came: "not_answered" };
  }
  if (answer.came === "refused") {
    const why = answer.why === "contrast" && !answer.contrasts?.length ? "measurement" : answer.why;
    return (await accounts.notListed(id, approved.revision)) ? { came: "refused", why } : otherwise();
  }
  const { code, series, picture, at } = answer;
  const kept = await accounts.wasListed(id, { code, series, picture }, Date.parse(at));
  if (kept === null) return { came: "not_kept" };
  if (kept === "listed") return { came: "already" };
  return { came: (await sendMail(env, setting, kept.email, { kind: "listed", code, picture })) ? "listed" : "not_mailed" };
}
