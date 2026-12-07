// A preview binds the confirmation to this target and the exact records shown.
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

export async function redactionsPage(env: Env, frame: Frame): Promise<string> {
  const missing = await proofLogOf(env).missingRedactionRecords();
  return layout(title, frame, html`<h1>${title}</h1>
${missing.length ? html`<p>已停止收件。遮蔽紀錄缺少對應的原始紀錄，序號：${missing.join("、")}。</p>` : ""}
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
  let entries;
  if (step === "restore") {
    try { entries = JSON.parse(form.get("openings") ?? ""); } catch { return answer(400, "請核對每一筆的序號和隨機數。"); }
    if (!Array.isArray(entries) || !entries.length || !entries.every(e => e && Number.isSafeInteger(e.seq) && e.seq > 0 && typeof e.salt === "string" && Number.isSafeInteger(e.history) && e.history > 0 && (e.username === undefined || typeof e.username === "string" && isThreadsUsername(e.username)))) {
      return answer(400, "請核對每一筆的序號和隨機數。");
    }
  }
  const result = await log.changeAccountRedaction(target, step, form.get("confirmation"), entries);
  if (result.waiting) return answer(409, "重建還沒完成，稍後再試。");
  if (result.stale) return answer(409, "受影響的紀錄已變更，請重新核對。");
  if (result.invalid) return answer(400, `請核對第 ${result.invalid} 筆的序號和隨機數。`);
  if (result.conflict) return answer(409, `恢復會改變第 ${result.conflict} 筆的結果，無法恢復。`);
  if (result.missing) return answer(400, `請提供第 ${result.missing} 筆原本的帳號名稱和隨機數，以核對恢復範圍。`);
  if (step !== "preview") {
    const done = step === "restore" ? "已恢復帳號名稱。" : "已遮蔽帳號名稱。";
    const counts = result.published === undefined ? "" : `已寫入公開的遮蔽紀錄：${result.published} 筆。下一次公布時寫入：${result.deferred} 筆。`;
    return answer(200, done + counts + (result.skipped ? `已略過較早的日期檔：${result.skipped} 份。` : ""));
  }
  if (result.withheld) return { status: 200, body: layout(title, frame, html`<h1>${title}</h1>
<p>匿名編號：${scopedId}</p><ul>${result.withheld.map(row => html`<li>第 ${row.seq} 筆的遮蔽與恢復紀錄共 ${row.history} 行（含待公布的行）。</li>`)}</ul>`) };
  const rows = result.rows ?? [];
  if (!rows.length) return answer(404, "找不到這張卡片寫著這個帳號的紀錄。");
  const confirmation = result.confirmation!;
  return { status: 200, body: layout(title, frame, html`<h1>確認遮蔽帳號名稱</h1>
<p>匿名編號：${scopedId}</p>
<p>以下是這張卡片列有 @${username} 的紀錄。確認後，本網站會遮蔽每筆紀錄中的這個帳號名稱。遮蔽原因是依法必須停止提供，每一筆都會留下公開的遮蔽紀錄。</p>
<ul>${rows.map(row => html`<li>第 ${row.seq} 筆（${kindNames[row.kind]}）</li>`)}</ul>
<form method="post" action="${REDACTIONS_PATH}/confirm">
<input type="hidden" name="scoped_id" value="${scopedId}"><input type="hidden" name="username" value="${username}">
<input type="hidden" name="reason" value="law"><input type="hidden" name="confirmation" value="${confirmation}">
<button>確認遮蔽</button></form>`) };
}
