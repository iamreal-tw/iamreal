import { now } from "#target";
import { parseDay, taiwanDay } from "iamreal-protocol/date.ts";
import { readShortIdInUrl } from "iamreal-protocol/scoped-id.ts";
import { displayStopsOf, type Evidence } from "../display-stops.ts";
import { isThreadsUsername } from "../face-list.ts";
import { proofLogOf } from "../proof-log.ts";
import { html, thousands } from "../pages/html.ts";
import { layout, type Frame } from "./frame.ts";
import { type OwnerForm, type OwnerSettings, DISPLAY_STOPS_PATH, ownerForms } from "./owner-settings.ts";

export { DISPLAY_STOPS_PATH };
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

export function displayStopsPage(frame: Frame, stops: Stops, owners: OwnerSettings, form: OwnerForm = {}): string {
  return layout(DISPLAY_STOPS_TITLE, frame, html`
<h1>${DISPLAY_STOPS_TITLE}</h1>
<p><a href="/admin/redactions">遮蔽帳號名稱</a></p>
${ownerForms(owners, form)}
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

export async function changeDisplayStop(env: Env, form: URLSearchParams, action: "stop" | "resume") {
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
