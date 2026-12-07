// A preview binds the confirmation to this target and the exact records shown.
import { sha256Hex } from "iamreal-protocol/bytes.ts";
import { scopeOf } from "iamreal-protocol/scope.ts";
import { parseScopedId } from "iamreal-protocol/scoped-id.ts";
import { isThreadsUsername } from "../face-list.ts";
import { proofLogOf } from "../proof-log.ts";
import { proofLogSettingsOf } from "../settings.ts";
import { html } from "../pages/html.ts";
import { type Frame, layout } from "./frame.ts";

export const REDACTIONS_PATH = "/admin/redactions";
const kindNames = { first: "新宣告", refresh: "再次過卡", switch: "更換帳號", blocked: "達更換上限" };
const title = "遮蔽帳號名稱";

export function redactionsPage(frame: Frame): string {
  return layout(title, frame, html`<h1>${title}</h1>
<form method="post" action="${REDACTIONS_PATH}/preview">
<label class="field">匿名編號<input name="scoped_id" required maxlength="52"></label>
<label class="field">Threads 帳號<input name="username" required maxlength="31"></label>
<label class="field">原因<select name="reason"><option value="law">依法必須停止提供</option></select></label>
<button>列出受影響的紀錄</button></form>`);
}

export async function changeRedaction(env: Env, frame: Frame, form: URLSearchParams, step: "preview" | "confirm" | "restore"): Promise<{ status: number; body: string }> {
  const scopedId = form.get("scoped_id") ?? "";
  const username = (form.get("username") ?? "").replace(/^@/, "");
  const answer = (status: number, words: string) => ({ status, body: layout(title, frame, html`<h1>${title}</h1><p>${words}</p><a href="${REDACTIONS_PATH}">返回</a>`) });
  if (parseScopedId(scopedId) === null || !isThreadsUsername(username) || form.get("reason") !== (step === "restore" ? "error" : "law")) {
    return answer(400, "請核對匿名編號、帳號和原因。");
  }
  const target = { scopeString: scopeOf(proofLogSettingsOf(env).kind), scopedId, platform: "threads", username };
  const log = proofLogOf(env);
  if (step === "restore") {
    let entries;
    try { entries = JSON.parse(form.get("openings") ?? ""); } catch { return answer(400, "請核對每一筆的序號和隨機數。"); }
    if (!Array.isArray(entries) || !entries.length || !entries.every(e => e && Number.isSafeInteger(e.seq) && e.seq > 0 && typeof e.salt === "string" && (e.username === undefined || typeof e.username === "string" && isThreadsUsername(e.username)))) {
      return answer(400, "請核對每一筆的序號和隨機數。");
    }
    const result = await log.redactAccounts(target, entries.map(e => e.seq), entries);
    if (result.conflict) return answer(409, `恢復會改變第 ${result.conflict} 筆的結果，無法恢復。`);
    if (result.missing) return answer(400, `請提供第 ${result.missing} 筆原本的帳號名稱和隨機數，以核對恢復範圍。`);
    return answer(200, "已恢復帳號名稱。");
  }
  await log.resumeRedaction();
  const visible = await log.redactionPreview(target);
  const rows = step === "confirm" && !visible.length ? await log.withheldRecords(target) : visible;
  if (!rows.length) return answer(404, "找不到這張卡片寫著這個帳號的紀錄。");
  const confirmation = await sha256Hex(new TextEncoder().encode(JSON.stringify([target, rows])));
  if (step === "confirm") {
    if (form.get("confirmation") !== confirmation) return answer(409, "受影響的紀錄已變更，請重新核對。");
    if (visible.length) await log.redactAccounts(target, rows.map(r => r.seq));
    return answer(200, "已遮蔽帳號名稱。");
  }
  return { status: 200, body: layout(title, frame, html`<h1>確認遮蔽帳號名稱</h1>
<p>以下是這張卡片列有 @${username} 的紀錄。確認後，本網站會遮蔽每筆紀錄中的這個帳號名稱。遮蔽原因是依法必須停止提供，每一筆都會留下公開的遮蔽紀錄。</p>
<ul>${rows.map(row => html`<li>第 ${row.seq} 筆（${kindNames[row.kind]}）</li>`)}</ul>
<form method="post" action="${REDACTIONS_PATH}/confirm">
<input type="hidden" name="scoped_id" value="${scopedId}"><input type="hidden" name="username" value="${username}">
<input type="hidden" name="reason" value="law"><input type="hidden" name="confirmation" value="${confirmation}">
<button>確認遮蔽</button></form>`) };
}
