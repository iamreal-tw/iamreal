import { parseDay } from "iamreal-protocol/date.ts";
import { readShortIdInUrl, shortId } from "iamreal-protocol/scoped-id.ts";
import { displayStopsOf } from "../display-stops.ts";
import { isThreadsUsername } from "../face-list.ts";
import { applyOwnerReply, ownerCard } from "../owner-replies.ts";
import { PROOF_LOG_PAGE_CACHE_SECONDS } from "../headers.ts";
import { html } from "../pages/html.ts";
import { SITE_HOSTS } from "../site-hosts.ts";

export const DISPLAY_STOPS_PATH = "/admin/display-stops";

const WORDS = {
  title: "帳號擁有者的設定",
  audit: "正式文件優先於帳號的設定。每次變更帳號的顯示方式，本網站都會公開一行處置紀錄，只列日期、動作和原因類別。",
  username: "Threads 帳號",
  none: "不在任何島民證明上顯示這個帳號",
  only: "只在指定的一張島民證明上顯示這個帳號",
  proof: "島民證明的連結或島民編號",
  note: "備註日期（選填）",
  checked: "我已確認私訊來自這個 Threads 帳號，且設定符合最新的要求。",
  checkedClear: "我已確認私訊來自這個 Threads 帳號，且最新的要求是恢復顯示這個帳號。",
  review: "檢查設定",
  reviewClear: "預覽恢復顯示帳號",
  confirm: "確認變更",
  back: "返回設定",
  before: "改前",
  after: "改後",
  current: "生效中的帳號設定",
  empty: "目前沒有生效中的帳號設定。",
  noSetting: "未設定",
  source: "來源",
  manual: "人工",
  reply: "回覆",
  set: "設定",
  clear: "恢復顯示帳號",
  saved: `已更新帳號擁有者的設定。公開頁面會在 ${PROOF_LOG_PAGE_CACHE_SECONDS} 秒內反映這項變更。`,
  wrongForm: "請檢查設定欄位後再試一次。",
  wrongAccount: "請輸入有效的 Threads 帳號。",
  wrongChoice: "請選擇顯示方式。",
  wrongProof: "請輸入本網站的島民證明連結或島民編號。",
  unusedProof: "選擇不在任何島民證明上顯示帳號時，請將島民證明的連結或島民編號留空。",
  missingProof: "這個帳號和島民編號必須對應到同一張島民證明。請核對連結或編號。",
  wrongDate: "請輸入有效的日期。",
  checkFirst: "請勾選確認方塊後再送出。",
  changed: "目前的設定已變更，或和你要套用的設定相同。請重新核對。",
  writeFailed: "無法確認公開紀錄已寫入，設定未變更。請再試一次。",
};

export type OwnerSettings = Awaited<ReturnType<ReturnType<typeof displayStopsOf>["ownerSettings"]>>;
type SavedSetting = OwnerSettings[number];
type Fields = { readonly username: string; readonly choice: string; readonly only: string; readonly note_date: string };
type Issue = { readonly field?: keyof Fields; readonly text: string };
type Review =
  | { readonly action: "set"; readonly username: string; readonly before: SavedSetting | undefined; readonly after: string | null; readonly fields: Fields }
  | { readonly action: "clear"; readonly username: string; readonly before: SavedSetting; readonly after: undefined };
export type OwnerForm = { readonly fields?: Fields; readonly issue?: Issue; readonly review?: Review; readonly saved?: boolean };
type OwnerAnswer = { readonly status: 200 | 400 | 404 | 409 | 503; readonly form: OwnerForm } | { readonly status: 303 };

const setFields = new Set(["username", "choice", "only", "note_date", "phase", "expected", "verified_reply"]);
const clearFields = new Set(["setting_id", "phase", "verified_reply"]);
const replyFields = new Set(["reply_id", "reply_username", "reply_text", "reply_time", "verified_reply"]);
const isSettingId = (id: string) => /^[a-f0-9-]{36}$/.test(id);

function hasFields(form: URLSearchParams, allowed: ReadonlySet<string>): boolean {
  return [...form.keys()].every((name) => allowed.has(name) && form.getAll(name).length === 1);
}

/** A proof link from either of our sites, or the short ID on its own. This reads text only. */
function proofId(text: string): string | null {
  const direct = readShortIdInUrl(text);
  if (direct !== null) return direct;
  try {
    const url = new URL(text);
    if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "" ||
        !Object.values(SITE_HOSTS).includes(url.hostname)) return null;
    const path = /^\/p\/([^/]+)\/?$/.exec(url.pathname);
    return path === null ? null : readShortIdInUrl(path[1]!);
  } catch {
    return null;
  }
}

export async function ownerSettingAction(env: Env, form: URLSearchParams, action: "set" | "clear"): Promise<OwnerAnswer> {
  const store = displayStopsOf(env);
  const phase = form.get("phase");
  if (action === "clear") {
    const settingId = form.get("setting_id") ?? "";
    if (!hasFields(form, clearFields) || !isSettingId(settingId)) return { status: 400, form: { issue: { text: WORDS.wrongForm } } };
    const before = (await store.ownerSettings()).find((entry) => entry.settingId === settingId);
    if (before === undefined) return { status: 409, form: { issue: { text: WORDS.changed } } };
    const review: Review = { action, username: before.username, before, after: undefined };
    if (phase === "review") return { status: 200, form: { review } };
    if (phase !== "apply" || form.get("verified_reply") !== "yes") return { status: 400, form: { review, issue: { text: WORDS.checkFirst } } };
    const result = await store.change({ action, settingId });
    if (result === "changed") return { status: 303 };
    return result === "unchanged"
      ? { status: 409, form: { issue: { text: WORDS.changed } } }
      : { status: 503, form: { review, issue: { text: WORDS.writeFailed } } };
  }

  const fields = {
    username: (form.get("username") ?? "").trim().slice(0, 31), choice: form.get("choice") ?? "",
    only: (form.get("only") ?? "").trim().slice(0, 256), note_date: (form.get("note_date") ?? "").slice(0, 10),
  };
  const bad = (field: keyof Fields, text: string, status: 400 | 404 = 400): OwnerAnswer => ({ status, form: { fields, issue: { field, text } } });
  if (!hasFields(form, setFields) || (phase !== "review" && phase !== "apply")) {
    return { status: 400, form: { fields, issue: { text: WORDS.wrongForm } } };
  }
  const username = (form.get("username") ?? "").trim().replace(/^@/, "").toLowerCase();
  if (!isThreadsUsername(username)) return bad("username", WORDS.wrongAccount);
  if (fields.choice !== "only" && fields.choice !== "none") return bad("choice", WORDS.wrongChoice);
  const typedDate = form.get("note_date") ?? "";
  if (typedDate !== "" && parseDay(typedDate) === null) return bad("note_date", WORDS.wrongDate);
  let only: string | null = null;
  if (fields.choice === "only") {
    const typed = proofId((form.get("only") ?? "").trim());
    if (typed === null) return bad("only", WORDS.wrongProof);
    only = await ownerCard(env, username, typed);
    if (only === null) return bad("only", WORDS.missingProof, 404);
  } else if (fields.only !== "") {
    return bad("only", WORDS.unusedProof);
  }

  const before = (await store.ownerSettings()).find((entry) => entry.username === username);
  const review: Review = { action, username, before, after: only === null ? null : shortId(only), fields };
  if (phase === "review") return { status: 200, form: { fields, review } };
  const expected = form.get("expected");
  if (expected === null || (expected !== "" && !isSettingId(expected)) || form.get("verified_reply") !== "yes") {
    return { status: 400, form: { fields, review, issue: { text: WORDS.checkFirst } } };
  }
  const result = await store.change({ action, setting: { username, only, reply: null, noteDate: typedDate || null }, expected: expected || null });
  if (result === "changed") return { status: 303 };
  return result === "unchanged"
    ? { status: 409, form: { fields, issue: { text: WORDS.changed } } }
    : { status: 503, form: { fields, review, issue: { text: WORDS.writeFailed } } };
}

/** The existing entry point for a verified reply, without an operator form. */
export function changeFromReply(env: Env, form: URLSearchParams) {
  if (form.get("verified_reply") !== "yes" || !hasFields(form, replyFields)) return "invalid";
  return applyOwnerReply(env, form.get("reply_username") ?? "", form.get("reply_text") ?? "", form.get("reply_id") ?? "", form.get("reply_time") ?? "");
}

const valueOf = (selection: string | null | undefined) =>
  selection === undefined ? WORDS.noSetting : selection === null ? WORDS.none : `${WORDS.only} · ${selection}`;

function reviewForm(review: Review) {
  // Store the confirmed selection, not the original pasted link.
  const expected = review.before?.settingId ?? "";
  const fields = review.action === "set" ? {
    username: review.username, choice: review.fields.choice, only: review.after ?? "", note_date: review.fields.note_date, expected,
  } : { setting_id: expected };
  return html`<section>
<h3>${WORDS.confirm} · @${review.username}</h3>
<dl><dt>${WORDS.before}</dt><dd>${valueOf(review.before?.only)}</dd>
<dt>${WORDS.after}</dt><dd>${valueOf(review.after)}</dd></dl>
${review.action === "set" && review.fields.note_date !== "" ? html`<p>${WORDS.note}　${review.fields.note_date}</p>` : ""}
<form method="post" action="${DISPLAY_STOPS_PATH}/${review.action}">
<input type="hidden" name="phase" value="apply">
${Object.entries(fields).map(([name, value]) => html`<input type="hidden" name="${name}" value="${value}">`)}
<label class="check"><input name="verified_reply" type="checkbox" value="yes" required> ${review.action === "set" ? WORDS.checked : WORDS.checkedClear}</label>
<button type="submit">${review.action === "set" ? WORDS.set : WORDS.clear}</button>
<a href="${DISPLAY_STOPS_PATH}#owner-settings">${WORDS.back}</a>
</form>
</section>`;
}

export function ownerForms(owners: OwnerSettings, form: OwnerForm) {
  const f = form.fields;
  const error = (field: keyof Fields) => form.issue?.field === field;
  const described = (field: keyof Fields) => error(field) ? html` aria-invalid="true" aria-describedby="owner-${field}-error"` : "";
  const fieldError = (field: keyof Fields) => error(field) ? html`<p id="owner-${field}-error" role="alert">${form.issue!.text}</p>` : "";
  return html`
<section id="owner-settings">
<h2>${WORDS.title}</h2>
<p>${WORDS.audit}</p>
${form.saved ? html`<p role="status">${WORDS.saved}</p>` : ""}
${form.issue !== undefined && form.issue.field === undefined ? html`<p role="alert">${form.issue.text}</p>` : ""}
${form.review !== undefined ? reviewForm(form.review) : html`
<form method="post" action="${DISPLAY_STOPS_PATH}/set">
<input type="hidden" name="phase" value="review">
<label class="field"><span>${WORDS.username}</span><input name="username" required maxlength="31" value="${f?.username ?? ""}"${described("username")}></label>
${fieldError("username")}
<fieldset${described("choice")}>
<legend>${WORDS.title}</legend>
<label><input type="radio" name="choice" value="none" required${f?.choice === "none" ? html` checked` : ""}> ${WORDS.none}</label>
<label><input type="radio" name="choice" value="only" required${f?.choice === "only" ? html` checked` : ""}> ${WORDS.only}</label>
${fieldError("choice")}
<label class="field"><span>${WORDS.proof}</span><input type="text" name="only" maxlength="256" value="${f?.only ?? ""}"${described("only")}></label>
${fieldError("only")}
</fieldset>
<label class="field"><span>${WORDS.note}</span><input type="date" name="note_date" value="${f?.note_date ?? ""}"${described("note_date")}></label>
${fieldError("note_date")}
<button type="submit">${WORDS.review}</button>
</form>`}
<h2>${WORDS.current}</h2>
${owners.length === 0 ? html`<p>${WORDS.empty}</p>` : html`<ul>${owners.map((owner) => html`<li>
<p>@${owner.username} · ${valueOf(owner.only)}</p>
<p><time>${owner.date}</time> · ${WORDS.source}：${WORDS[owner.source]}</p>
${owner.noteDate === null ? "" : html`<p>${WORDS.note}　<time>${owner.noteDate}</time></p>`}
<form method="post" action="${DISPLAY_STOPS_PATH}/clear">
<input type="hidden" name="phase" value="review">
<input type="hidden" name="setting_id" value="${owner.settingId}">
<button type="submit">${WORDS.reviewClear}</button>
</form></li>`)}</ul>`}
</section>`;
}
