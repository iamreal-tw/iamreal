import { now } from "#target";
import { parseDay, taiwanDay } from "iamreal-protocol/date.ts";
import { readShortIdInUrl } from "iamreal-protocol/scoped-id.ts";
import { displayStopsOf, type Evidence } from "../display-stops.ts";
import { isThreadsUsername } from "../face-list.ts";
import { proofLogOf } from "../proof-log.ts";
import { applyOwnerReply, ownerCard, readOwnerReply } from "../owner-replies.ts";
import { html, thousands } from "../pages/html.ts";
import { layout, type Frame } from "./frame.ts";

export const DISPLAY_STOPS_PATH = "/admin/display-stops";
export const DISPLAY_STOPS_TITLE = "停止顯示";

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
export const DISPLAY_STOP_PROBLEMS = {
  invalid: "請核對島民編號、帳號和依據欄位。",
  missing: "島民編號和帳號必須對應到一張島民證明。請先核對島民證明頁。",
  unchanged: "顯示狀態未變更，請核對目前的處置。",
  not_written: "無法確認公開紀錄已寫入，顯示狀態未變更。請再試一次。",
};

const WORDS = {
  shortId: "島民編號",
  username: "Threads 帳號",
  ordinal: "第幾張島民證明（同一島民編號和帳號對應多張時填寫）",
  stop: "停止顯示這一個帳號",
  stopButton: "停止顯示",
  resume: "恢復顯示",
  current: "目前的處置",
  empty: "目前沒有停止顯示的帳號。",
  official_document: "公文",
  police_report: "報案證明",
  authority: "機關",
  reference: "文號",
  receivingUnit: "受理單位",
  receivedOn: "受理日期",
  noLink: "我已核對，這個帳號的個人檔案上沒有這張島民證明的連結。",
  publicLine: "每次停止或恢復顯示都會公開日期、動作和原因的類別。",
};

type Stops = Awaited<ReturnType<ReturnType<typeof displayStopsOf>["list"]>>;
type OwnerSettings = Awaited<ReturnType<ReturnType<typeof displayStopsOf>["ownerSettings"]>>;

export function displayStopsPage(frame: Frame, stops: Stops, owners: OwnerSettings): string {
  return layout(DISPLAY_STOPS_TITLE, frame, html`
<h1>${DISPLAY_STOPS_TITLE}</h1>
${ownerForms(owners)}
<h2>${WORDS.stop}</h2>
<p>${WORDS.publicLine}</p>
<form method="post" action="${DISPLAY_STOPS_PATH}/stop">
<label class="field"><span>${WORDS.shortId}</span><input type="text" name="short_id" required maxlength="10"></label>
<label class="field"><span>${WORDS.username}</span><input type="text" name="username" required maxlength="31"></label>
<label class="field"><span>${WORDS.ordinal}</span><input type="text" name="ordinal" inputmode="numeric" pattern="[0-9]+"></label>
<fieldset>
<legend>${WORDS.official_document}</legend>
<label><input type="radio" name="category" value="official_document" required> ${WORDS.official_document}</label>
<label class="field"><span>${WORDS.authority}</span><input name="authority" type="text" maxlength="100"></label>
<label class="field"><span>${WORDS.reference}</span><input name="reference" type="text" maxlength="100"></label>
</fieldset>
<fieldset>
<legend>${WORDS.police_report}</legend>
<label><input type="radio" name="category" value="police_report" required> ${WORDS.police_report}</label>
<label class="field"><span>${WORDS.receivingUnit}</span><input name="receiving_unit" type="text" maxlength="100"></label>
<label class="field"><span>${WORDS.receivedOn}</span><input name="received_on" type="date"></label>
<label class="check"><input name="profile_has_no_link" type="checkbox" value="yes"> ${WORDS.noLink}</label>
</fieldset>
<button type="submit">${WORDS.stopButton}</button>
</form>
<h2>${WORDS.current}</h2>
${stops.length === 0 ? html`<p>${WORDS.empty}</p>` : html`<ul>${stops.map((stop) => html`<li>
<p>${stop.shortId} · 第 ${thousands(stop.ordinal)} 張島民證明 · @${stop.username} · ${stop.date} · ${WORDS[stop.category]}</p>
<p>${stop.category === "official_document"
    ? html`${WORDS.authority} ${stop.authority} · ${WORDS.reference} ${stop.reference}`
    : html`${WORDS.receivingUnit} ${stop.receivingUnit} · ${WORDS.receivedOn} ${stop.receivedOn}`}</p>
<form method="post" action="${DISPLAY_STOPS_PATH}/resume">
<input type="hidden" name="stop_id" value="${stop.stopId}">
<button type="submit">${WORDS.resume}</button>
</form></li>`)}</ul>`}`);
}

const OWNER_WORDS = {
  title: "帳號主人的設定",
  current: "生效中的帳號設定",
  empty: "目前沒有生效中的帳號設定。",
  none: "不同意任何島民證明代表這個帳號",
  only: "只同意指定的島民證明",
  source: "來源",
  reply: "回覆",
  manual: "人工",
  replyId: "回覆編號",
  replyAccount: "回覆帳號",
  replyText: "回覆內容",
  replyTime: "回覆時間（含時區）",
  optionalReply: "回覆資料（可留空）",
  verified: "我已確認提出要求的人能控制該帳號，且這是最新的要求。",
  verifiedClear: "我已核對帳號主人最新的要求，確認他要取消設定。",
  applyReply: "套用回覆",
  set: "設定",
  clear: "取消設定",
  audit: "每次設定或取消設定都會公開日期、動作和原因的類別。",
};

function replyFields(required: boolean) {
  const needed = required ? html` required` : html``;
  return html`
<label class="field"><span>${OWNER_WORDS.replyId}</span><input name="reply_id" inputmode="numeric" maxlength="32"${needed}></label>
<label class="field"><span>${OWNER_WORDS.replyAccount}</span><input name="reply_username" maxlength="31"${needed}></label>
<label class="field"><span>${OWNER_WORDS.replyText}</span><textarea name="reply_text" maxlength="500"${needed}></textarea></label>
<label class="field"><span>${OWNER_WORDS.replyTime}</span><input name="reply_time" type="text" maxlength="35" placeholder="2026-11-21T08:00:00+08:00"${needed}></label>`;
}

function ownerForms(owners: OwnerSettings) {
  return html`
<h2>${OWNER_WORDS.title}</h2>
<p>${OWNER_WORDS.audit}</p>
<form method="post" action="${DISPLAY_STOPS_PATH}/set">
<label class="field"><span>${WORDS.username}</span><input name="username" required maxlength="31"></label>
<fieldset>
<legend>${OWNER_WORDS.title}</legend>
<label><input type="radio" name="choice" value="none" required> ${OWNER_WORDS.none}</label>
<label><input type="radio" name="choice" value="only" required> ${OWNER_WORDS.only}</label>
<label class="field"><span>${WORDS.shortId}</span><input name="only" maxlength="10"></label>
</fieldset>
<fieldset><legend>${OWNER_WORDS.optionalReply}</legend>${replyFields(false)}</fieldset>
<label class="check"><input name="verified_reply" type="checkbox" value="yes" required> ${OWNER_WORDS.verified}</label>
<button type="submit">${OWNER_WORDS.set}</button>
</form>
<h2>${OWNER_WORDS.applyReply}</h2>
<form method="post" action="${DISPLAY_STOPS_PATH}/reply">
${replyFields(true)}
<label class="check"><input name="verified_reply" type="checkbox" value="yes" required> ${OWNER_WORDS.verified}</label>
<button type="submit">${OWNER_WORDS.applyReply}</button>
</form>
<h2>${OWNER_WORDS.current}</h2>
${owners.length === 0 ? html`<p>${OWNER_WORDS.empty}</p>` : html`<ul>${owners.map((owner) => html`<li>
<p>@${owner.username} · ${owner.only === null ? OWNER_WORDS.none : html`${OWNER_WORDS.only} · ${owner.only}`}</p>
<p><time>${owner.date}</time> · ${OWNER_WORDS.source}：${OWNER_WORDS[owner.source]}</p>
${owner.reply === null ? html`` : html`
<p>${OWNER_WORDS.replyId}：${owner.reply.id} · ${OWNER_WORDS.replyAccount}：@${owner.reply.username} · ${OWNER_WORDS.replyTime}：<time>${owner.reply.time}</time></p>
<p>${OWNER_WORDS.replyText}：${owner.reply.text}</p>`}
<form method="post" action="${DISPLAY_STOPS_PATH}/clear">
<input type="hidden" name="setting_id" value="${owner.settingId}">
<label class="check"><input name="verified_reply" type="checkbox" value="yes" required> ${OWNER_WORDS.verifiedClear}</label>
<button type="submit">${OWNER_WORDS.clear}</button>
</form></li>`)}</ul>`}`;
}

const replyFieldNames = ["reply_id", "reply_username", "reply_text", "reply_time"] as const;
const replyFieldsAllowed = new Set<string>([...replyFieldNames, "verified_reply"]);
const ownerFields = new Set<string>(["username", "choice", "only", ...replyFieldsAllowed]);

async function changeOwnerSetting(env: Env, form: URLSearchParams, action: "set" | "clear" | "reply") {
  if (form.get("verified_reply") !== "yes") return "invalid";
  const store = displayStopsOf(env);
  if (action === "clear") {
    const settingId = form.get("setting_id");
    if (settingId === null || [...form].length !== 2 || !/^[a-f0-9-]{36}$/.test(settingId)) return "invalid";
    return store.change({ action, settingId });
  }
  const allowed = action === "reply" ? replyFieldsAllowed : ownerFields;
  if ([...form.keys()].some((name) => !allowed.has(name) || form.getAll(name).length !== 1)) return "invalid";
  const [id, author, text, time] = replyFieldNames.map((name) => form.get(name) ?? "") as [string, string, string, string];
  if (action === "reply") return applyOwnerReply(env, author, text, id, time);

  const username = (form.get("username") ?? "").trim().replace(/^@/, "").toLowerCase();
  if (!isThreadsUsername(username)) return "invalid";
  const reply = [id, author, text, time].every((value) => value === "") ? null : readOwnerReply(author, text, id, time);
  if ([id, author, text, time].some((value) => value !== "") && reply?.username !== username) return "invalid";
  const choice = form.get("choice");
  const typed = form.get("only")?.trim() ?? "";
  if (choice === "none" && typed === "") return store.change({ action, setting: { username, only: null, reply } });
  const shortId = readShortIdInUrl(typed);
  if (choice !== "only" || shortId === null) return "invalid";
  const only = await ownerCard(env, username, shortId);
  if (only === null) return "missing";
  return store.change({ action, setting: { username, only, reply } });
}

const fields = new Set(["short_id", "username", "category", "authority", "reference", "receiving_unit", "received_on", "profile_has_no_link", "ordinal"]);

function evidenceOf(form: URLSearchParams): Evidence | null {
  const field = (name: string): string | null => {
    const value = form.get(name)?.trim() ?? "";
    return value.length > 0 && value.length <= 100 && /^[\p{L}\p{N}\p{P}\p{Zs}]+$/u.test(value) ? value : null;
  };
  const category = form.get("category");
  if (category === "official_document") {
    const authority = field("authority");
    const reference = field("reference");
    if (authority !== null && reference !== null) return { category, authority, reference };
  }
  if (category === "police_report" && form.get("profile_has_no_link") === "yes") {
    const receivingUnit = field("receiving_unit");
    const text = form.get("received_on") ?? "";
    const date = parseDay(text);
    if (receivingUnit !== null && date !== null && date <= taiwanDay(now().getTime())) return { category, receivingUnit, receivedOn: text };
  }
  return null;
}

export async function changeDisplayStop(env: Env, form: URLSearchParams, action: "stop" | "resume" | "set" | "clear" | "reply") {
  if (action === "set" || action === "clear" || action === "reply") return changeOwnerSetting(env, form, action);
  const store = displayStopsOf(env);
  if (action === "resume") {
    const stopId = form.get("stop_id");
    if (stopId === null || [...form].length !== 1 || !/^[a-f0-9-]{36}$/.test(stopId)) return "invalid";
    return store.change({ action, stopId });
  }
  const shortId = readShortIdInUrl(form.get("short_id")?.trim() ?? "");
  const username = (form.get("username") ?? "").trim().replace(/^@/, "").toLowerCase();
  if (shortId === null || !isThreadsUsername(username) || [...form.keys()].some((name) => !fields.has(name) || form.getAll(name).length !== 1)) return "invalid";
  const typedOrdinal = form.get("ordinal")?.trim() ?? "";
  const ordinal = typedOrdinal === "" ? null : Number(typedOrdinal);
  if (ordinal !== null && (!/^\d+$/.test(typedOrdinal) || !Number.isSafeInteger(ordinal) || ordinal <= 0)) return "invalid";
  const evidence = evidenceOf(form);
  if (evidence === null) return "invalid";
  const { cards } = await proofLogOf(env).pageCards(shortId);
  const matches = cards.filter((card) => (ordinal === null || card.ordinal === ordinal) && card.history.some((row) => row.platform === "threads" && (row.before === username || row.after === username)));
  if (matches.length !== 1) return "missing";
  const card = matches[0]!;
  return store.change({ action, declaration: { scopedId: card.scopedId, ordinal: card.ordinal, username }, evidence });
}
