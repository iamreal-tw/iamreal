// 遮蔽帳號名稱 (ADR-0005; design/copy/admin.md): apart from the display
// stops, as a redaction rewrites the public proof log, and only the law calls
// for one, the one reason the form sends. The maintainer types the whole
// anonymous ID and the account: a short ID is never matched to a card.
//
// A preview binds the confirmation to this target and the exact records
// shown (proof-log.ts, `changeAccountRedaction`); the confirmation is checked
// against the records then, and a change refuses it. A refused preview or
// confirmation shows the form again as it was typed. A restoration has no
// form: it needs the original name and each record's salt, which the back
// end checks record by record. The pages are redactions-page.tsx.
import { scopeOf, type ProofLog as LogKind } from "iamreal-protocol/scope.ts";
import { parseScopedId } from "iamreal-protocol/scoped-id.ts";
import { isThreadsUsername } from "../face-list.ts";
import { HISTORY_BYTE_LIMIT, type Opening, type RedactionResult, type RedactionTarget } from "../redaction-write.ts";
import type { Frame } from "./frame.tsx";
import { donePage, formPage, previewPage, restoreProblemPage, SCOPED_ID_LENGTH, type Typed, USERNAME_LENGTH, type Waiting, withheldPage } from "./redactions-page.tsx";

export { REDACTIONS_PATH, type Waiting } from "./redactions-page.tsx";

/** The form (`GET /admin/redactions`), with the anonymous ID and the account of `?scoped_id=&username=` in it, which 返回修改 sends. */
export function redactionsPage(frame: Frame, kind: LogKind, waiting: Waiting, query = new URLSearchParams()): Promise<string> {
  return formPage(frame, kind, typedOf(query), waiting);
}

/** What was typed, no longer than the form takes it. */
const typedOf = (form: URLSearchParams): Typed =>
  ({ scopedId: (form.get("scoped_id") ?? "").slice(0, SCOPED_ID_LENGTH), username: (form.get("username") ?? "").slice(0, USERNAME_LENGTH) });

type Step = "preview" | "confirm" | "restore";
type Change = (target: RedactionTarget, step: Step, confirmation: string | null, openings?: Opening[]) => Promise<RedactionResult>;

/** The status and the words of a refused change, or null. */
function problemOf(result: RedactionResult): [number, string] | null {
  if (result.overBudget) return [400, `加上待公布的行後，遮蔽紀錄會超過 ${HISTORY_BYTE_LIMIT / 2 ** 20} MiB 上限。`];
  if (result.publicationWaiting) return [409, "證明紀錄還沒公布完，請稍後再試。"];
  if (result.waiting) return [409, "重建還沒完成，稍後再試。"];
  if (result.stale) return [409, "受影響的紀錄已變更，請重新核對。"];
  if (result.invalid) return [400, `請核對第 ${result.invalid} 筆的序號和隨機數。`];
  if (result.conflict) return [409, `恢復會改變第 ${result.conflict} 筆的結果，無法恢復。`];
  if (result.missing) return [400, `請提供第 ${result.missing} 筆原本的帳號名稱和隨機數，以核對恢復範圍。`];
  return null;
}

/** A preview, a confirmation or a restoration; `waiting` is said again with the form when one is refused. */
export async function changeRedaction(change: Change, kind: LogKind, frame: Frame, form: URLSearchParams, step: Step, waiting: Waiting = { missing: [], unmatched: [] }): Promise<{ status: number; body: string }> {
  const scopedId = form.get("scoped_id") ?? "";
  const username = (form.get("username") ?? "").replace(/^@/, "");
  const answer = async (status: number, words: string) => ({
    status, body: await (step === "restore" ? restoreProblemPage(frame, words) : formPage(frame, kind, typedOf(form), waiting, words)),
  });
  if (parseScopedId(scopedId) === null || !isThreadsUsername(username) || form.get("reason") !== (step === "restore" ? "error" : "law")) {
    return answer(400, "請核對匿名編號、帳號和原因。");
  }
  const target = { scopeString: scopeOf(kind), scopedId, platform: "threads", username };
  let entries;
  if (step === "restore") {
    try { entries = JSON.parse(form.get("openings") ?? ""); } catch { return answer(400, "請核對每一筆的序號和隨機數。"); }
    if (!Array.isArray(entries) || !entries.length || !entries.every(e => e && Number.isSafeInteger(e.seq) && e.seq > 0 && typeof e.salt === "string" && Number.isSafeInteger(e.history) && e.history > 0 && (e.username === undefined || typeof e.username === "string" && isThreadsUsername(e.username)))) {
      return answer(400, "請核對每一筆的序號和隨機數。");
    }
  }
  const result = await change(target, step, form.get("confirmation"), entries);
  const problem = problemOf(result);
  if (problem) return answer(...problem);
  if (step !== "preview") return { status: 200, body: await donePage(frame, kind, step === "restore", result) };
  if (result.withheld) return { status: 200, body: await withheldPage(frame, kind, scopedId, username, result.withheld) };
  const rows = result.rows ?? [];
  if (!rows.length) return answer(404, "找不到這張卡片寫著這個帳號的紀錄。");
  return { status: 200, body: await previewPage(frame, kind, scopedId, username, rows, result.confirmation!) };
}
