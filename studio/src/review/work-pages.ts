// The review pages of works (#770): the works in review, and the page of one,
// where a maintainer approves it or returns it. Their words are
// design/copy/studio.md's ("審核頁"), line for line (test/copy.test.ts). What a
// designer typed is escaped and shown as text, as on the other review pages
// (pages.ts).
import { FACE_HEIGHT, FACE_WIDTH, MAX_FACE_ID_LENGTH } from "../../../worker/src/face-list.ts";
import { Html, html } from "../../../worker/src/pages/html.ts";
import { type InReview, REASON_MOST, type Subject } from "../work.ts";
import { checked, previews, subjectBoxes } from "../work-pages.ts";
import { minuteOf, page } from "./pages.ts";

/** Why a work was not approved or returned, as its page says it. */
export const REVIEW_WORK_PROBLEMS = {
  subjects: "請勾選至少一個分類。",
  political: "請選擇是不是政治類。",
  code: `代號的格式不對：只能用小寫英文、數字和連字號，最多 ${MAX_FACE_ID_LENGTH} 個字元，開頭和結尾不能是連字號，代號也不能是 island。`,
  reason: `請填寫退回的理由，最多 ${REASON_MOST} 個字。`,
} as const;
export type ReviewWorkProblem = keyof typeof REVIEW_WORK_PROBLEMS;

/** What the forms of a work hold, to show again when something is wrong. */
export interface ReviewTyped {
  readonly subjects: readonly Subject[];
  readonly political: "yes" | "no" | null;
  readonly code: string;
  readonly reason: string;
}

/** When a work in review was submitted, as the pages write it. */
const submittedAt = ({ work }: InReview): string => minuteOf(work.submitted ?? 0);

/** The works in review (`GET /admin/works`). */
export function reviewWorksPage(host: string, works: readonly InReview[]): string {
  return page(
    host,
    "待審的作品",
    html`<p>${works.length === 0 ? "現在沒有等待審核的作品。" : `${works.length} 件作品等待審核。`}</p>
${works.length === 0 ? html`` : html`<ul class="works">
${works.map((w) => html`<li><a href="/admin/works/${w.work.id}"><img src="/admin/works/${w.work.id}/thumbnail.png" alt="" width="180" height="114"><span>${w.work.name}</span></a>
<p class="note">署名：${w.credit}</p>
<p class="note">${submittedAt(w)} 送審</p></li>`)}
</ul>`}`,
  );
}

/** A work in review (`GET /admin/works/<ID>`). Both forms carry the revision that is shown: what is approved or returned is what was seen. */
export function reviewWorkPage(host: string, found: InReview, problem: ReviewWorkProblem | null = null, typed: ReviewTyped = { subjects: found.work.subjects, political: null, code: "", reason: "" }): string {
  const { work } = found;
  const at = `/admin/works/${work.id}`;
  const political = (value: "yes" | "no", says: string): Html => html`<label class="check"><input type="radio" name="political" value="${value}" required${new Html(typed.political === value ? " checked" : "")}> ${says}</label>`;
  const seen = html`<input type="hidden" name="revision" value="${work.revision}">`;
  return page(
    host,
    work.name,
    html`${problem === null ? html`` : html`<p class="problem" role="alert">${REVIEW_WORK_PROBLEMS[problem]}</p>`}
<dl>
<dt>設計師</dt>
<dd>${found.email}</dd>
<dt>署名</dt>
<dd>${found.credit}</dd>
<dt>Threads 帳號或作品集的連結</dt>
<dd>${found.link}</dd>
<dt>系列</dt>
<dd>${work.series?.name ?? "不屬於任何系列"}</dd>
<dt>送審的時間</dt>
<dd>${submittedAt(found)}</dd>
</dl>
<section>
${checked(work)}
${previews(work, at)}
<figure>
<a href="${at}/picture.png"><img src="${at}/picture.png" alt="這件作品的圖檔" width="${FACE_WIDTH}" height="${FACE_HEIGHT}"></a>
<figcaption class="note">設計師上傳的圖，點選可以看原尺寸</figcaption>
</figure>
</section>
<section>
<h2>通過</h2>
<form method="post" action="${at}/approve">
${seen}
<fieldset>
<legend>分類</legend>
<p class="note">設計師選的分類已經勾選，可以修改。</p>
${subjectBoxes(typed.subjects)}
</fieldset>
<fieldset>
<legend>是不是政治類</legend>
${political("no", "不是")}
${political("yes", "是")}
</fieldset>
<label for="code">代號</label>
<input id="code" name="code" type="text" autocomplete="off" value="${typed.code}" aria-describedby="code-note">
<p class="note" id="code-note">可以留空，上架時會自動產生。自己取的代號只能用小寫英文、數字和連字號，最多 ${MAX_FACE_ID_LENGTH} 個字元。設計師後台不會向設計師顯示代號，但上架之後，代號會寫在公開的卡面清單裡。</p>
<button type="submit">通過</button>
</form>
</section>
<section>
<h2>退回</h2>
<form method="post" action="${at}/return">
${seen}
<label for="reason">退回的理由</label>
<textarea id="reason" name="reason" rows="6" required aria-describedby="reason-note">
${typed.reason}</textarea>
<p class="note" id="reason-note">最多 ${REASON_MOST} 個字，會顯示在設計師的作品頁面上。設計師會收到一封信，信裡沒有理由。</p>
<button type="submit" class="quiet">退回</button>
</form>
</section>
<p><a href="/admin/works">回到待審的作品</a></p>`,
  );
}
