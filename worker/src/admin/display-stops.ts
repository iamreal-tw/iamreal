// 公文處置 (#1555): a display stop by an official document, apart from the
// account owners' own settings (帳號顯示管理) and from redactions. The form
// names the card and the account as the document does; the preview shows the
// one declaration it matches, the document, what the pages show before and
// after, and the line the public file gets; only a confirmed preview is
// made, and only if nothing it shows has changed since (../display-stops.ts,
// `reviewOfficial`). Lifting a stop is previewed and confirmed the same way
// from the list of those in effect.
//
// What a form of the page sends, read here; the pages are display-stops-page.tsx.
import type { Evidence, OfficialAsk } from "../display-stops.ts";
import { displayStopsOf } from "../display-stops.ts";
import { isThreadsUsername } from "../face-list.ts";
import { proofLogOf } from "../proof-log.ts";
import { DISPLAY_STOPS_PATH, proofId } from "./owner-settings.ts";

export { DISPLAY_STOPS_PATH };
export const DISPLAY_STOPS_TITLE = "公文處置";

export async function singleChoiceStopCount(env: Env): Promise<number | null> {
  try {
    const store = displayStopsOf(env);
    const usernames = await store.accountsChoosingOneCard();
    if (usernames.length === 0) return 0;
    return await store.countHiddenBySingleChoices(await proofLogOf(env).currentThreadsDeclarations(usernames));
  } catch {
    return null;
  }
}

/** What the form says when it is turned away, by why. */
export const OFFICIAL_PROBLEMS = {
  invalid: "請核對島民證明的連結或島民編號、Threads 帳號、機關和文號。",
  no_match: "找不到同時符合這個島民編號和 Threads 帳號的島民證明。請核對島民證明頁。",
  ambiguous: "這個島民編號和 Threads 帳號對應多張島民證明。請依公文選擇第幾張。",
  already_stopped: "這張島民證明的這個帳號已依公文停止顯示。請核對生效中的公文處置。",
  gone: "生效中的公文處置已沒有這一筆，可能已經恢復顯示。請重新核對。",
  stale: "預覽後資料已變動，顯示狀態未變更。請核對新的預覽。",
  unchecked: "請先勾選已核對公文。",
  not_written: "無法確認公開紀錄已寫入，顯示狀態未變更。請再試一次。",
} as const;
/** Why an account owner's reply was not applied (`changeFromReply`), as the problem page says it. */
export const REPLY_PROBLEMS = {
  invalid: "請核對島民編號、帳號和依據欄位。",
  missing: "島民編號和帳號必須對應到一張島民證明。請先核對島民證明頁。",
  unchanged: "顯示狀態未變更，請核對目前的處置。",
  not_written: "無法確認公開紀錄已寫入，顯示狀態未變更。請再試一次。",
};
export type OfficialProblem = keyof typeof OFFICIAL_PROBLEMS;

export const STOP_FIELDS = ["proof", "username", "ordinal", "authority", "reference"] as const;
/** What the maintainer typed into the form to stop display, kept as typed to show the form again. */
export type StopFields = Readonly<Record<(typeof STOP_FIELDS)[number], string>>;
export const NO_FIELDS: StopFields = { proof: "", username: "", ordinal: "", authority: "", reference: "" };
/** The form to stop display as it is shown again: what was typed, why it was turned away, and the ordinals to choose from when several cards match. */
export interface StopForm { readonly fields?: StopFields; readonly problem?: OfficialProblem; readonly ordinals?: readonly number[] }

/** Where the pages and the public file are, on this admin's site. */
export interface Places { readonly site: string; readonly log: string }

const STEPS = new Set(["version", "checked", "edit"]);

/** One field of the document: words of a line, at most 100 characters. */
function documentField(value: string): string | null {
  const text = value.trim();
  return text.length > 0 && text.length <= 100 && /^[\p{L}\p{N}\p{P}\p{Zs}]+$/u.test(text) ? text : null;
}

/** What a form posted to stop or resume asks: `edit` to show the form again, or a preview, or with `version` its confirmation. */
export type OfficialForm = {
  readonly fields: StopFields | null;
  readonly ask: OfficialAsk | null;
  readonly version: string | null;
  readonly checked: boolean;
  readonly edit: boolean;
};

/** Reads a posted form, null if it is not one this page sends. */
export function officialForm(form: URLSearchParams, action: "stop" | "resume"): OfficialForm | null {
  const allowed = action === "stop" ? new Set<string>([...STOP_FIELDS, ...STEPS]) : new Set(["stop_id", "version", "checked"]);
  if ([...form.keys()].some(name => !allowed.has(name) || form.getAll(name).length !== 1)) return null;
  const version = form.get("version");
  if (version !== null && !/^[a-f0-9]{64}$/.test(version)) return null;
  const checked = form.get("checked");
  if (checked !== null && checked !== "yes") return null;
  const step = { version, checked: checked === "yes", edit: form.get("edit") === "yes" };
  if (form.has("edit") && !step.edit) return null;
  if (action === "resume") {
    const stopId = form.get("stop_id") ?? "";
    return /^[a-f0-9-]{36}$/.test(stopId) ? { fields: null, ask: { action, stopId }, ...step } : null;
  }
  const fields = Object.fromEntries(STOP_FIELDS.map(name => [name, form.get(name) ?? ""])) as Record<(typeof STOP_FIELDS)[number], string>;
  if (Object.values(fields).some(value => value.length > 256)) return null;
  const shortId = proofId(fields.proof.trim());
  const username = fields.username.trim().replace(/^@/, "").toLowerCase();
  const typed = fields.ordinal.trim();
  const ordinalOk = typed === "" || (/^\d{1,15}$/.test(typed) && Number(typed) > 0);
  const ordinal = typed === "" ? null : Number(typed);
  const authority = documentField(fields.authority);
  const reference = documentField(fields.reference);
  const evidence: Evidence | null = authority === null || reference === null ? null : { category: "official_document", authority, reference };
  const ask: OfficialAsk | null = shortId === null || !isThreadsUsername(username) || !ordinalOk || evidence === null
    ? null : { action, shortId, username, ordinal, evidence };
  return { fields, ask, ...step };
}

