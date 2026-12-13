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
import { unlistOperation } from "../../worker/src/studio-listing.ts";
import type { AskedByStudio, Organize, Publication, RelistGrant, Rename, ListingQuery, ListingStatus, StudioListing } from "../../worker/src/studio-listing.ts";
import { SERIES_NAME_MOST, NAME_MOST, isWords, faceKey, isFaceCode, isSeriesCode } from "../../worker/src/face-list.ts";
import { accountsOf } from "./accounts.ts";
import { hex, publicationTerms } from "./terms.ts";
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
      !isListingTime(first.at) || !isListingTime(current.at)) return unknown;
  if (current.state === "listed") return current.canRestore === false ? answer : unknown;
  if (current.canRestore !== false && (current.canRestore !== true || current.by !== "designer" ||
      current.reason !== "requested" || (current.restriction && current.restriction !== "released") ||
      typeof current.credit !== "string" || typeof current.name !== "string" || (current.seriesName !== null && typeof current.seriesName !== "string") ||
      !Array.isArray(current.categories) || !/^[0-9a-f]{64}$/.test(current.restoreVersion))) return unknown;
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

export type PublicationResult = "listed" | "not_mailed" | "pending" | "retry" | "refused" | "expired" | "renew";

/** An empty edition can never authorize a write, even on the older back
 * end. Its licence refusal closes this operation in the write queue.
 * A concurrent reservation wins, so the caller must still check status. */
function closeExpiredPublication(backend: AskedByStudio, work: Publication) {
  return backend.publish({ ...work, terms: "" });
}

/** A check never publishes. Even an explicit retry must check first. */
export async function publishWork(env: Env, setting: StudioSetting, work: Publication, action: "publish" | "check" | "retry" | "renew",
  viewer?: { token: string; series?: string; time: number }): Promise<PublicationResult> {
  const { id, designer, operation, revision } = work;
  const query = { id, designer, operation, revision };
  const accounts = accountsOf(env);
  const backend = env.BACK_END as unknown as AskedByStudio;
  const digest = await crypto.subtle.digest("SHA-256", work.picture as Uint8Array<ArrayBuffer>);
  const sha256 = hex(digest);
  let unlisted: boolean | undefined;
  let answer: StudioListing;
  try {
    if (action === "publish") {
      answer = await backend.publish(work);
    } else {
      const status = await backend.publicationStatus(query);
      if (status.result === "refused") {
        await accounts.refusePublication(query);
        return "refused";
      }
      if (status.result === "reserved" || status.result === "not_written") {
        const edition = await publicationTerms(env);
        if (!edition) return "pending";
        if (edition.hash !== work.terms) {
          if (status.result !== "not_written") return "pending";
          if (action !== "renew") return "expired";
          answer = await closeExpiredPublication(backend, work);
          if (answer.came !== "refused") return "pending";
        } else {
          if (action !== "retry") return "retry";
          // A maintainer can give a different group the draft's name while this request is outstanding.
          // Only the backend can close an unwritten operation against a delayed first request.
          let conflict = false;
          if (status.result === "not_written" && work.series && "name" in work.series) {
            if (!viewer || !await accounts.refreshSeries(viewer.token, viewer.time)) return "pending";
            const name = work.series.name;
            conflict = (await accounts.series(viewer.token, viewer.time)).some(s => s.name === name && s.id !== viewer.series);
          }
          answer = await backend.publish(conflict ? { ...query, cancel: true } : work);
        }
      } else {
        const checked = checkedStatus({ id, designer, code: null, at: null, sha256 }, status);
        if (checked.result !== "written") return "pending";
        unlisted = checked.current.state === "unlisted";
        answer = { came: "listed", ...checked.first };
      }
    }
    if (answer?.came === "refused") {
      // A delayed refusal must not release a work with a reserved code or a public line.
      if ((await backend.publicationStatus(query)).result !== "refused") return "pending";
      await accounts.refusePublication(query);
      return action === "renew" ? "renew" : "refused";
    }
  } catch {
    return "pending";
  }
  if (answer?.came !== "listed" || !isFaceCode(answer.code) || !isListingTime(answer.at) ||
      answer.picture !== faceKey(sha256) || (work.series === null ? answer.series !== null :
        !isSeriesCode(answer.series) || ("code" in work.series && work.series.code !== answer.series))) return "pending";
  const { code, series, picture, at } = answer;
  // A successful publish returns the first receipt, even after removal.
  // Only a status read can tell us what to say in the notification.
  if (unlisted === undefined) {
    const receipt = { id, designer, code, at, sha256 };
    try {
      const status = checkedStatus(receipt, await backend.listingStatus(receipt));
      if (status.result !== "written") return "pending";
      unlisted = status.current.state === "unlisted";
    } catch {
      return "pending";
    }
  }
  return accounts.completePublication(setting, query, { code, series, picture, at, unlisted });
}

async function editResult<T extends { result: string }>(
  action: "confirm" | "check" | "retry", check: () => Promise<T>, write: () => Promise<T>,
): Promise<T> {
  if (action === "confirm") return write();
  const answer = await check();
  return action === "retry" && (answer.result === "not_written" || answer.result === "recover") ? write() : answer;
}

/** Preserve the stored operation until the back end confirms the public value. */
export async function organizeWork(env: Env, id: string, edit: Organize, action: "confirm" | "check" | "retry") {
  const backend = env.BACK_END as unknown as AskedByStudio;
  try {
    const answer = await editResult(action, () => backend.organizeStatus(edit), () => backend.organize(edit));
    if (answer.result === "not_written" || answer.result === "recover") return "retry";
    if (answer.result === "refused" || answer.result === "duplicate") {
      await accountsOf(env).finishSeries(id, edit, "refused");
      return answer.result;
    }
    if (answer.result !== "written" || (answer.series !== null &&
        (!isSeriesCode(answer.series.code) || !isWords(answer.series.name, SERIES_NAME_MOST)))) return "pending";
    await accountsOf(env).finishSeries(id, edit, answer.series);
    return "done";
  } catch {
    return "pending";
  }
}

/** Only a retry may finish an interrupted write. A check never publishes a name. */
export async function renameWork(env: Env, id: string, request: Rename, action: "confirm" | "check" | "retry") {
  const backend = env.BACK_END as unknown as AskedByStudio;
  try {
    const answer = await editResult(action, () => backend.renameStatus(request), () => backend.rename(request));
    if (answer.result === "recover" || answer.result === "not_written") return "retry";
    if (answer.result === "refused") {
      await accountsOf(env).finishRename(id, request.operation, null);
      return "refused";
    }
    if ((answer.result !== "written" && answer.result !== "stale") ||
        !Number.isSafeInteger(answer.version) || answer.version < request.version ||
        !isWords(answer.name, NAME_MOST) ||
        (answer.result === "written" && (answer.version === request.version ||
          (answer.version === request.version + 1 && answer.name !== request.name)))) return "pending";
    await accountsOf(env).finishRename(id, request.operation, answer.name);
    return answer.result === "written" || answer.name === request.name ? "done" : "refused";
  } catch {
    return "pending";
  }
}

/** Checks are read-only at the back end. A retry sends only the stored grant. */
export async function relistWork(env: Env, setting: StudioSetting, id: string, picture: string,
  grant: RelistGrant, action: "confirm" | "check" | "retry" | "renew"): Promise<PublicationResult> {
  const { designer, code, operation, version, restoreVersion } = grant;
  const backend = env.BACK_END as unknown as AskedByStudio;
  const accounts = accountsOf(env);
  try {
    const query = { designer, code, operation, version, restoreVersion };
    // A fresh grant has never been sent. Every later attempt must look it up.
    let status = action === "confirm" ? { result: "not_written" as const } : await backend.relistStatus(query);
    if (status.result === "recover" || status.result === "not_written") {
      const edition = await publicationTerms(env);
      if (!edition) return "pending";
      const expired = edition.hash !== grant.terms;
      if (expired && status.result === "not_written" && action !== "renew") return "expired";
      if (action === "check" || (!expired && action === "renew")) return "retry";
      const answer = await backend.relist(expired ? { ...query, cancel: true } : grant);
      if (answer.result === "refused") {
        await accounts.finishRelist(id, operation, "refused");
        return expired ? "renew" : "refused";
      }
      if (answer.result !== "written") return "pending";
      status = await backend.relistStatus(query);
      if (status.result !== "written" || answer.at !== status.at || status.version < answer.version) return "pending";
    }
    if (status.result === "refused") {
      await accounts.finishRelist(id, operation, "refused");
      return "refused";
    }
    if (status.result !== "written" || !isListingTime(status.at) || !Number.isSafeInteger(status.version) ||
        status.version <= version || !isListingTime(status.current.at) ||
        (status.version === version + 1 && (status.current.state !== "listed" || status.current.at !== status.at))) return "pending";
    return await accounts.completePublication(setting, { designer, id, operation },
      { relisted: true, code, picture, unlisted: status.current.state === "unlisted" });
  } catch {
    return "pending";
  }
}

/** Re-derive the same operation after a lost reply, never from a browser-supplied code. */
export async function unlistWork(env: Env, id: string, viewer: { token: string; time: number },
  version: number, action: "confirm" | "check" | "retry"): Promise<"done" | "changed" | "pending" | "retry" | "recover" | "cleanup"> {
  const owner = await accountsOf(env).listingQuery(id, viewer);
  if (!owner?.code || !owner.at) return "changed";
  const { designer, code } = owner;
  const operation = await unlistOperation(id, designer, code, version);
  const query = { designer, code, operation, version };
  const backend = env.BACK_END as unknown as AskedByStudio;
  try {
    let status = await backend.unlistStatus(query);
    if (status.result === "not_written" || status.result === "recover" || status.result === "cleanup") {
      if (status.result === "not_written" && (status.version !== version || status.current.state !== "listed")) return "changed";
      if (status.result !== "not_written" && action !== "retry") return status.result;
      if (action === "check") return "retry";
      status = await backend.unlist(query);
    }
    if (status.result === "cleanup") return "cleanup";
    if (status.result === "stale") return "changed";
    if (status.result !== "written") return "pending";
    return status.version === version + 1 && status.current.state === "unlisted" && status.current.by === "designer" ? "done" : "changed";
  } catch {
    return "pending";
  }
}
