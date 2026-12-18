// The review pages of works (#770): the works in review, and the page of one,
// where a maintainer approves it or returns it. Their words are
// design/copy/studio.md's ("審核頁"), line for line (test/copy.test.ts). What a
// designer typed is escaped and shown as text, as on the other review pages
// (pages.ts).
import { FACE_HEIGHT, FACE_WIDTH, MAX_FACE_ID_LENGTH } from "../../../worker/src/face-list.ts";
import { Html, html } from "../../../worker/src/pages/html.ts";
import type { ListingStatus, StudioRefusal } from "../../../worker/src/studio-listing.ts";
import { facePageAddress } from "../setting.ts";
import { RETURN_RULES } from "../guidelines.ts";
import { CURATION_DIRECTION, allowedSubjects, earlierTerms, type InReview, mayApprove, REASON_MOST, type ReviewRefusal, type Topics } from "../work.ts";
import { subjectBoxes } from "../subject-boxes.ts";
import { previews } from "../work-editor.tsx";
import { WORK_PROBLEMS, checked, listingResult } from "../work-pages.ts";
import { type ReviewSite, minuteOf, page } from "./pages.ts";

const RETURN_INSTRUCTION = "請勾選至少一項理由，或填寫補充說明。";
export const RETURN_OPTIONS = [
  ...RETURN_RULES.map(({ id, type, title, number }) => ({
    id, label: `${number === null ? "" : `第 ${number} 條　`}${title}${type === "not-open" ? "（會告訴設計師「目前還沒開放」）" : ""}`,
  })),
  { id: CURATION_DIRECTION, label: "不符合目前的策展方向" },
];

/** Why a work was not approved or returned, as its page says it. */
export const REVIEW_WORK_PROBLEMS = {
  subjects: "請勾選至少一個分類。",
  code: `代號的格式不對：只能用小寫英文、數字和連字號，最多 ${MAX_FACE_ID_LENGTH} 個字元，開頭和結尾不能是連字號，代號也不能是 island。`,
  reason: `${RETURN_INSTRUCTION}補充說明最多 ${REASON_MOST} 個字。`,
} as const;
export type ReviewWorkProblem = keyof typeof REVIEW_WORK_PROBLEMS;

/** What the back end refused of a work, where one sentence does for it (`refusedSays`): the part that did not pass its checks. What passed the studio's checks passes there, as they are the same code, so these are not expected. */
const REFUSED_PARTS: Readonly<Record<Exclude<StudioRefusal, "code_taken" | "picture_taken" | "unlisted" | "categories">, string>> = {
  code: "代號",
  name: "名稱",
  credit: "署名",
  credit_url: "署名的連結",
  ink: "字的顏色",
  shade: "漸層",
  crop: "mini 卡面的取景",
  licence: "授權",
  designer: "設計師編號",
  official_only: "分類",
  too_large: "圖檔的大小",
  not_png: "圖檔的格式",
  size: "圖檔的尺寸",
  format: "圖檔的格式",
  transparent: "圖檔的透明度",
  damaged: "圖檔的內容",
  contrast: "卡上的字和 logo 是否清楚",
};

/** Why the back end did not list a work, as its page says it. */
export function refusedSays(why: ReviewRefusal): string {
  if (why === "measurement") return `${refusedSays("contrast")} ${WORK_PROBLEMS.measurement}`;
  if (why === "code_taken") return "沒有上架：這個代號已經有別的卡面使用，已下架的卡面也算。請換一個代號，或把代號留空。";
  if (why === "picture_taken") return "沒有上架：這張圖片已經有別的卡面使用，已下架的卡面也算。";
  if (why === "unlisted") return "沒有上架：同一張卡面以前上架過，現在是下架的狀態。投稿卡面不能重新上架。";
  if (why === "categories") return "沒有上架。請重新勾選開放投稿的分類，每個分類只能選一次。";
  return `沒有上架：「${REFUSED_PARTS[why]}」沒有通過島民證明的伺服器的檢查。`;
}

/** What the forms of a work hold, to show again when something is wrong. */
export interface ReviewTyped {
  readonly subjects: readonly string[];
  readonly code: string;
  readonly reason: string;
  readonly rules?: readonly string[];
}

/** When a work in review was submitted, as the pages write it. */
const submittedAt = ({ work }: InReview): string => minuteOf(work.submitted ?? 0);

/** The works in review, and the approved ones the back end has not listed (`GET /admin/works`). */
export function reviewWorksPage(
  site: ReviewSite,
  works: readonly InReview[],
  approved: readonly InReview[] = [],
  outcome: { name: string; state: "listed" | "returned"; code: string | null } | null = null,
  selected?: { id: string; status: ListingStatus },
): Promise<string> {
  const status = selected?.status;
  const active = status?.result === "written" && status.current.state === "listed";
  const result = outcome?.state === "listed" && outcome.code !== null
    ? status && !active
      ? html`<h2>${outcome.name}</h2>${listingResult(status, undefined, true)}`
      : html`<p role="status">「${outcome.name}」已上架。<a href="${facePageAddress(site, outcome.code)}">查看公開卡面</a></p>${status ? listingResult(status, undefined, true) : ""}`
    : "";
  return page(
    site,
    "待審的作品",
    html`${outcome?.state === "returned" ? html`<p role="status">「${outcome.name}」已退回。</p>` : ""}
${result}
<p>${works.length === 0 ? "現在沒有等待審核的作品。" : `${works.length} 件作品等待審核。`}</p>
${works.length === 0 ? html`` : html`<ul class="works">
${works.map((w) => html`<li><a href="/admin/works/${w.work.id}"><img src="/admin/works/${w.work.id}/thumbnail.png" alt="" width="180" height="114"><span>${w.work.name}</span></a>
<p class="note">署名：${w.credit}</p>
<p class="note">${submittedAt(w)} 送審</p></li>`)}
</ul>`}
${approved.length === 0 ? html`` : html`<section>
<h2>已通過審核、待核對的作品</h2>
<p>請先查詢上架結果。查詢不會讓作品上架。</p>
<ul class="accounts">
${approved.map((w) => html`<li id="work-${w.work.id}" tabindex="-1"${selected?.id === w.work.id ? html` autofocus` : ""}>
<h3>${w.work.name}</h3>
<p>署名：${w.credit}</p>
<form method="get" action="/admin/works">
<input type="hidden" name="status" value="${w.work.id}">
<button type="submit" class="quiet">查詢上架結果</button>
</form>
${selected?.id !== w.work.id ? "" : html`${listingResult(selected.status, site, true)}
${selected.status.result === "not_written" ? html`<form method="post" action="/admin/works/${w.work.id}/list">
<button type="submit">上架</button>
</form>` : ""}`}
</li>`)}
</ul>
</section>`}`,
    "/admin/works",
  );
}

/** Why a work cannot be approved: its designer agreed to terms other than the studio's now (design/copy/studio.md, 審核頁). */
const EARLIER_TERMS = "設計師送審時同意的投稿條款不是現行的版本。請退回這件作品，讓設計師重新確認後再送審。";

/** A work in review (`GET /admin/works/<ID>`). Both forms carry the revision that is shown: what is approved or returned is what was seen. */

export async function reviewWorkPage(site: ReviewSite, found: InReview, problem: ReviewWorkProblem | { readonly refused: ReviewRefusal } | null = null, typed: ReviewTyped = { subjects: found.work.subjects, code: "", reason: "" }, topics: Topics = null): Promise<string> {
  const { work } = found;
  const at = `/admin/works/${work.id}`;
  const seen = html`<input type="hidden" name="revision" value="${work.revision}">`;
  return page(
    site,
    work.name,
    html`${problem === null ? html`` : html`<p class="problem" role="alert">${typeof problem === "string" ? REVIEW_WORK_PROBLEMS[problem] : refusedSays(problem.refused)}</p>`}
<dl>
<dt>設計師</dt>
<dd>${found.email}</dd>
<dt>署名</dt>
<dd>${found.credit}</dd>
${found.link === null ? html`` : html`<dt>署名的連結</dt>
<dd>${found.link}</dd>`}
<dt>送審的時間</dt>
<dd>${submittedAt(found)}</dd>
</dl>
<section>
${checked(work)}
${await previews(work, at)}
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
${allowedSubjects(work.subjects, topics) && typed.subjects === work.subjects ? html`<p class="note">設計師選的分類已經勾選，可以修改。</p>` : ""}
${subjectBoxes(typed.subjects, topics)}
</fieldset>
<label for="code">代號</label>
<input id="code" name="code" type="text" autocomplete="off" value="${typed.code}" aria-describedby="code-note">
<p class="note" id="code-note">可以留空，上架時會自動產生。自己取的代號只能用小寫英文、數字和連字號，最多 ${MAX_FACE_ID_LENGTH} 個字元。設計師後台不會向設計師顯示代號，但上架之後，代號會寫在公開的卡面清單裡。</p>
${earlierTerms(work) ? html`<p class="problem">${EARLIER_TERMS}</p>` : ""}
<button type="submit"${mayApprove(work, topics) ? "" : html` disabled`}>通過並上架</button>
<p class="note">通過之後，會立刻請島民證明的伺服器上架；上架成功時，設計師會收到一封信。上架之後不能修改；要下架，請到管理後台。</p>
</form>
</section>
<section>
<h2>退回</h2>
<form method="post" action="${at}/return">
${seen}
<fieldset>
<legend>退回理由</legend>
<p class="note">${RETURN_INSTRUCTION}</p>
${RETURN_OPTIONS.map(({ id, label }) => html`<label class="check"><input type="checkbox" name="rule" value="${id}"${new Html(typed.rules?.includes(id) ? " checked" : "")}> ${label}</label>`)}
</fieldset>
<label for="reason">補充說明</label>
<textarea id="reason" name="reason" rows="6" aria-describedby="reason-note">
${typed.reason}</textarea>
<p class="note" id="reason-note">補充說明最多 ${REASON_MOST} 個字。通知信會請設計師到作品頁面查看退回的理由。</p>
<button type="submit" class="quiet">退回</button>
</form>
</section>
<p><a href="/admin/works">回到待審的作品</a></p>`,
    "/admin/works",
  );
}
