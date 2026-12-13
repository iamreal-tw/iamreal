// The pages of a designer's works (#769, #770): the designer's own page once
// the account is approved, the page of one work, and the page that submits
// it. Their words are design/copy/studio.md's ("核准之後", "一件作品", "送審",
// "作品的錯誤訊息"), line for line (test/copy.test.ts).
import contract from "../../design/face-contract.json" with { type: "json" };
import { CHECK_ACCOUNTS, CONTRAST_LEAST, WORD_BLOCKS, checkWords, contrastShown, leastOf, tooFaint } from "../../worker/src/face-check.ts";
import { SHADE_LEVELS } from "../../worker/src/face-shade.ts";
import { FACE_HEIGHT, FACE_MOST_BYTES, FACE_WIDTH, NAME_MOST, SERIES_NAME_MOST, THUMBNAIL_HEIGHT, THUMBNAIL_WIDTH, threadsFormat } from "../../worker/src/face-list.ts";
import { IMAGE_HEIGHT, IMAGE_WIDTH, type WordBlock } from "../../worker/src/pages/card-image.ts";
import { Html, html } from "../../worker/src/pages/html.ts";
import { CARD_VIEW, proofCard } from "../../worker/src/pages/proof-card.ts";
import type { PngRefusal } from "../../worker/src/png-read.ts";
import type { FaceProof, ListingStatus, RestoreOffer } from "../../worker/src/studio-listing.ts";
import type { Account, Listed } from "./account.ts";
import { BATCH_SERIES_COPY, BATCH_UPLOAD_COPY as BATCH } from "./batch-upload-copy.ts";
import { COPY_DRAFT } from "./copy-draft-copy.ts";
import { holdNotice } from "./hold-notice.ts";
import { GUIDELINE_RULES } from "./guidelines.ts";
import { PREVIEW_FACES } from "./guidelines-picture.ts";
import { GUIDELINES_LINK, accountMenu, accountSettingsLink, page } from "./pages.ts";
import { minuteOf } from "./review/pages.ts";
import { faceOf, previewFrames } from "./picture.ts";
import { SOURCE_IMAGE_COPY } from "./source-image-script.ts";
import { type StudioSetting, facePageAddress } from "./setting.ts";
import { listedWorkPage } from "./listed-work-page.ts";
import { type PublicationTerms, TERMS, TERMS_SHA256 } from "./terms.ts";
import { subjectBoxes, TOPIC_MESSAGES } from "./subject-boxes.ts";
import { APPEARANCES, CURATION_DIRECTION, type Appearance, appearanceOf, completeCheck, firstAppearance, type Missing, allowedSubjects, type Series, type Topics, UPLOADS_PER_DAY, type UploadRefusal, WORKS_MOST, type Work, type WorkFields, mayChange, mayDelete, missingOf, wordsForAppearance } from "./work.ts";

const CONFIRM_RIGHTS = "我確認有權投稿和授權這件作品";
const AGREE_TO_TERMS = "我已閱讀並同意卡面投稿及授權條款";
const RIGHTS_SUMMARY = [
  "作品的權利仍屬於你或原權利人。",
  "島民證明可以在提供服務、分享及推廣島民證明時使用卡面。",
  "卡面上架時，你的 Threads 帳號會公開作為署名。",
  "他人選用你的卡面，不代表你為對方的帳號背書。",
  "販售卡面、製作實體收藏卡等條款排除的用途，須另行取得授權。",
  "卡面是否上架，由島民證明決定。",
  "你可以隨時要求下架。下架前已合法分享的內容通常不受影響。因侵權、個人資料相關問題或法律要求而下架時，我們會依實際情況處理。",
];

const PUBLICATION_SUMMARY = [
  ...RIGHTS_SUMMARY.slice(0, 2),
  "作品名稱、系列、分類、設計師編號、Threads 署名和圖檔會公開。公開清單會保留歷次名稱、系列、署名和上下架紀錄。發布中斷時，部分資料或圖檔可能已公開。",
  ...RIGHTS_SUMMARY.slice(3, 5),
  "系統檢查通過後即可上架。圖檔、字色和漸層不能更換。",
  "你可以自行下架。下架時本次授權終止，我們會保留私有圖檔。重新上架須重新授權。下架前已合法分享的內容通常不受影響。因侵權、個人資料相關問題或法律要求而下架時，我們會依實際情況處理。",
];

const MAX_MIB = FACE_MOST_BYTES / (1024 * 1024);
const pictureRefusalRules: Readonly<Partial<Record<WorkProblem, readonly string[]>>> = {
  ...contract.pngRefusals,
  ...contract.uploadRefusals,
};
const contrastRules = contract.listingRefusals.contrast;

/** Why a work was not added or changed, as the page says it. */
export const WORK_PROBLEMS = {
  no_file: "請選擇圖檔。",
  too_large: SOURCE_IMAGE_COPY.pngBytes,
  not_png: "這個檔案不是完整的 PNG，請重新輸出成 PNG。",
  size: `圖的尺寸不是寬 ${FACE_WIDTH}、高 ${FACE_HEIGHT} 像素，請改成這個尺寸之後再輸出。`,
  format: `無法讀取這種 PNG，請輸出成 ${contract.submission.png.bitDepth} 位元的 RGB 或 RGBA，不要選交錯（interlaced）。`,
  transparent: SOURCE_IMAGE_COPY.transparent,
  damaged: SOURCE_IMAGE_COPY.damaged,
  works: `還沒上架的作品已經有 ${WORKS_MOST} 件。請先刪除一件，才能再上傳新的作品。`,
  studio_full: "設計師後台存放作品的空間已經滿了，目前無法上傳新的作品。請寫信到隱私權說明上的聯絡信箱告訴我們。",
  uploads: `今天已經上傳 ${UPLOADS_PER_DAY} 次，達到每天的上限，請明天再上傳。`,
  busy: "同時上傳的人太多，請過一分鐘再上傳。",
  name: `作品的名稱最多 ${NAME_MOST} 個字，不能換行。`,
  confirm: "請先勾選「確定刪除這件作品」。",
  locked: "這件作品已經送審，不能再修改。",
  missing: "這件作品還不能送審，請查看「送審」按鈕上方的提示。",
  changed: "請重新確認已儲存的作品內容，再送審。",
  save_changed: "這件作品已變更，請重新整理頁面後再編輯。",
  save_failed: "無法儲存變更，請稍後再試。",
  rights: `請先勾選「${CONFIRM_RIGHTS}」。`,
  agree: `請先閱讀卡面投稿及授權條款，再勾選「${AGREE_TO_TERMS}」。`,
  terms: "卡面投稿及授權條款已更新，請重新閱讀後再勾選同意。",
  series: "你選的系列已經不存在，請重新選擇。",
  series_duplicate: "有多個同名系列，請依代號選擇要加入的系列。",
  series_pending: "改用這個系列名稱的結果尚未確認。請回到原作品頁查詢變更結果。",
  series_name: `請填寫新系列的名稱，最多 ${SERIES_NAME_MOST} 個字，不能換行。`,
  series_unclear: "你填了新系列的名稱，但沒有選「新的系列」。請選「新的系列」，或清空名稱。",
  delete_changed: "未刪除這件作品。請重新確認作品狀態。",
  kept: "這件作品已通過審核，不能刪除。",
  unlist_changed: "作品狀態已變更，請重新確認。",
  takedown_unavailable: "目前無法送出下架要求，請稍後再試。",
  takedown_unlisted: "只有上架中的作品可以要求下架。",
  ...TOPIC_MESSAGES,
  measurement: "無法取得完整的對比結果。請重新整理頁面。",
} as const satisfies Record<PngRefusal | UploadRefusal, string> & Record<string, string>;
export type WorkProblem = keyof typeof WORK_PROBLEMS;

/** The problem on a page; where it says 隱私權說明, that links to the site's. */
function problemOf(setting: StudioSetting, problem: WorkProblem | null): Html {
  if (problem === null) return new Html("");
  const [before = "", after] = WORK_PROBLEMS[problem].split("隱私權說明");
  const rules = pictureRefusalRules[problem] ?? [];
  return html`<p class="problem" role="alert"${rules.length === 0 ? "" : html` data-guideline-rules="${rules.join(" ")}"`}>${before}${after === undefined ? "" : html`<a href="https://${setting.site}/privacy">隱私權說明</a>${after}`}</p>`;
}

export function copyProblemPage(setting: StudioSetting, work: Work, query: string, problem: "unavailable" | "refused" | "deleted" | WorkProblem, retry?: string): string {
  const source = `/works/${work.id}${query}`;
  const message = problem === "unavailable" || problem === "refused" || problem === "deleted"
    ? html`<p class="problem" role="alert">${COPY_DRAFT[problem]}</p>` : problemOf(setting, problem);
  return page(setting, COPY_DRAFT.action, html`<div class="entry-intro"><h1>${COPY_DRAFT.action}</h1><p>${work.name}</p></div>
<div class="entry-panel">${message}
${retry ? html`<form method="post" action="/works/${work.id}/copy${query}">
<input type="hidden" name="operation" value="${retry}">
<button type="submit" autofocus>${COPY_DRAFT.retry}</button>
</form>` : ""}
<p><a href="${source}${retry ? "#copy-work-button" : ""}"${retry ? "" : html` autofocus`}>${COPY_DRAFT.back}</a></p>
</div>`, { entry: true });
}

/** Where the template for a face's artist is (design/face-template/, #724): the PSD to be downloaded, and the directory with the other files and what they are. */
export const TEMPLATE = {
  psd: "https://github.com/iamreal-tw/iamreal/raw/main/design/face-template/face-template.psd",
  all: "https://github.com/iamreal-tw/iamreal/tree/main/design/face-template",
} as const;

/** The field that takes a picture. `id` tells two of a page apart. */
const pictureField = (id: string): Html => html`<label for="${id}">圖檔</label>
<input id="${id}" name="picture" type="file" accept="image/png" required aria-describedby="${id}-note">
<p class="note" id="${id}-fallback" hidden>${SOURCE_IMAGE_COPY.unsupported}</p>
<p class="note" id="${id}-note">PNG，寬 ${FACE_WIDTH}、高 ${FACE_HEIGHT} 像素，最大 ${MAX_MIB} MiB，建議使用 sRGB。圖檔不含卡上的字和記號，也不切圓角。</p>`;

const convertedPicture = (id: string, confirm: string): Html => html`<div id="${id}" class="converted-picture" hidden>
<figure>
<img alt="" width="${FACE_WIDTH}" height="${FACE_HEIGHT}">
<figcaption role="status"></figcaption>
</figure>
<button type="button" data-picture-confirm>${confirm}</button>
<button type="button" class="quiet" data-picture-cancel>${SOURCE_IMAGE_COPY.cancel}</button>
</div>`;

/** A day as the pages write it: Taiwan's (UTC+8, no summer time). */
const dayOf = (time: number): string => new Date(time + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);

/** What a work is called while it has no name. */
const nameOf = (work: Work): string => (work.name === "" ? "還沒有名稱的作品" : work.name);

const submissionTitle = (work: Work, publish: boolean): string => `${publish ? "發布" : "送審"}：${nameOf(work)}`;

/** What the list of works says of one: its state, and of one that is not submitted yet whether its words can be read. */
const stateOf = (work: Work): string => {
  if (work.state === "publishing") return "上架結果尚未確認";
  if (work.state === "in_review") return "送審中";
  if (work.state === "returned") return "被退回";
  if (work.listed !== null) return `${dayOf(work.listed.at)} 上架`;
  if (work.state === "approved") return "已通過審核";
  if (!completeCheck(work.contrasts)) return "草稿";
  return tooFaint(work.contrasts).length === 0 ? "草稿，字和記號都清楚" : "草稿，有字或記號不清楚";
};

const UNLISTED = "這件作品已下架。";
const STATUS_UNAVAILABLE = "目前無法確認作品是否仍在上架。";
const formerlyListed = (at: number): string => `曾於 ${dayOf(at)} 上架。`;

export type WallStatus = "listed" | "unlisted" | "unknown" | "designer" | "restricted";

function listingState(work: Work, current: WallStatus | undefined): string {
  if (work.listed === null || current === "listed") return stateOf(work);
  const message = current === "designer" ? "設計師已自行下架這件作品。" :
    current === "restricted" ? "暫時無法重新上架" : current === "unlisted" ? UNLISTED : STATUS_UNAVAILABLE;
  return `${message} ${formerlyListed(work.listed.at)}`;
}


const PHONE_NOTE = html`<p class="phone-only">請用電腦上傳和編輯</p>`;

const hasReturn = (work: Work): boolean => work.state === "returned" ||
  (work.state === "draft" && (work.reason !== null || work.reasonRules.length > 0));

/** Show the curation reason and citations to rules still in the guidelines. */
function returnedReason(work: Work): Html {
  const rules = GUIDELINE_RULES.filter(({ id }) => work.reasonRules.includes(id));
  return html`${rules.map(({ id, number, title }) => html`<p class="reason"><a href="/guidelines#${id}">不符合規範第 ${number} 條：${title}</a></p>`)}
${work.reasonRules.includes(CURATION_DIRECTION) ? html`<p class="reason">這件作品不符合島民證明目前的策展方向。</p>` : ""}
${work.reason === null ? "" : html`<p class="reason">${work.reason}</p>`}`;
}

const SERIES_COPY = {
  none: "不屬於任何系列",
  create: "新的系列",
  name: "新系列的名稱",
  nameNote: `選「新的系列」時填寫，最多 ${SERIES_NAME_MOST} 個字。`,
};

function uploadSeries(choices: readonly Series[], selected: string | null): Html {
  return html`<div class="upload-series">
<label for="upload-series">${BATCH_SERIES_COPY.label}</label>
<select id="upload-series" name="series">
<option value="none">${SERIES_COPY.none}</option>
${choices.map(series => html`<option value="${series.id}"${series.id === selected ? html` selected` : ""}>${series.label ?? series.name}</option>`)}
<option value="new">${SERIES_COPY.create}</option>
</select>
<div data-upload-series-name>
<label for="upload-series-name">${SERIES_COPY.name}</label>
<input id="upload-series-name" name="series_name" type="text" autocomplete="off" aria-describedby="upload-series-name-note upload-series-note" data-max-code-points="${SERIES_NAME_MOST}" data-invalid="${WORK_PROBLEMS.series_name}">
<p class="note" id="upload-series-name-note">${SERIES_COPY.nameNote}</p>
<p class="note" id="upload-series-note">${BATCH_SERIES_COPY.existing}</p>
</div>
</div>`;
}

function uploadForm(setting: StudioSetting, full: boolean, batch?: { choices: readonly Series[]; selected: string | null }): Html {
  return html`<p>上傳之後，你會看到卡面配上字的預覽，以及卡上的字是否讀得清楚的檢查結果。</p>
${full ? "" : html`<form id="new-picture-form" method="post" action="/works" enctype="multipart/form-data">
${batch ? html`<div class="upload-drop" data-upload-drop>` : ""}
${pictureField("picture")}
${batch ? html`<p class="note" data-upload-hint hidden>${BATCH.drop}</p></div>` : ""}
${batch ? uploadSeries(batch.choices, batch.selected) : ""}
<div data-single-upload>
<button type="submit">上傳</button>
<p class="note picture-message" id="new-picture-status" role="status"></p>
<p class="problem picture-message" id="new-picture-error" role="alert"></p>
${convertedPicture("new-picture-preview", SOURCE_IMAGE_COPY.upload)}
</div>
${batch ? html`<div data-batch-upload hidden>
<div class="upload-actions">
<p class="note" data-upload-quota role="status"></p>
<button type="button" data-refresh-quota class="quiet" hidden>${BATCH.refreshQuota}</button>
<button type="submit" data-upload-submit disabled>${BATCH.submit}</button>
</div>
<p class="problem" data-upload-warning role="status" tabindex="-1"></p>
<p data-upload-summary role="status" tabindex="-1"></p>
<ol class="upload-queue"></ol>
<template id="upload-full-problem">${problemOf(setting, "studio_full")}</template>
<template id="upload-row">
<li>
<div class="upload-thumbnail"><img alt="" hidden></div>
<div class="upload-info">
<label><input type="checkbox" disabled><span data-filename></span></label>
<p class="note" data-size></p>
<p data-result role="status"></p>
</div>
<div class="upload-row-actions">
<button type="button" data-confirm-conversion class="quiet" hidden>${BATCH.confirm}</button>
<button type="button" data-retry-upload class="quiet" hidden>${BATCH.retry}</button>
<button type="button" data-find-upload class="quiet" hidden>${BATCH.lookup}</button>
<a data-open-draft hidden>${BATCH.open}</a>
<button type="button" data-remove-upload class="quiet">${BATCH.remove}</button>
</div>
</li>
</template>
</div>` : ""}
</form>`}
<p>還沒開始畫？請下載樣板：<a href="${TEMPLATE.psd}">分層的 PSD</a>、<a href="${TEMPLATE.all}">其他格式和說明</a></p>
`;
}

/** The compact list in the editor. */
function workList(setting: StudioSetting, works: readonly Work[], problem: WorkProblem | null, selected: string, statuses: ReadonlyMap<string, WallStatus> = new Map()): Html {
  const [listed, others] = [works.filter((w) => w.state === "listed"), works.filter((w) => w.state !== "listed")];
  const full = !hasNewPictureForm(works);
  const list = (these: readonly Work[]): Html => html`<ul class="works">
${these.map((w) => html`<li><a href="/works/${w.id}"${new Html(w.id === selected ? ' aria-current="page"' : "")}><img src="/works/${w.id}/thumbnail.png" alt="" width="180" height="114" loading="lazy"><span>${nameOf(w)}</span></a>
<p class="note work-state">${listingState(w, statuses.get(w.id))}</p>
${w.state === "in_review" ? withdrawForm(w) : new Html("")}</li>`)}
</ul>`;
  const uploadProblem = problemOf(setting, full ? "works" : problem);
  const library = html`
<section id="works">
<h2>你的作品</h2>
${selected && others.some((work) => work.id === selected && work.state === "approved") ? "" : html`<p>還沒上架的作品：${others.length} 件，最多 ${WORKS_MOST} 件。</p>`}
${others.length === 0 ? new Html("") : list(others)}
</section>
${([
  ["已上架的作品", listed.filter((w) => wallState(w, statuses.get(w.id)) === "listed")],
  ["已下架的作品", listed.filter((w) => wallState(w, statuses.get(w.id)) === "unlisted")],
  ["曾上架的作品", listed.filter((w) => wallState(w, statuses.get(w.id)) === "unknown")],
] as const).map(([title, works]) => works.length === 0 ? html`` : html`<section>
<h2>${title}</h2>
${list(works)}
</section>`)}`;
  return html`${PHONE_NOTE}
${library}
<div class="desktop-only">${uploadProblem}
<details class="work-upload"><summary>上傳卡面</summary>${uploadForm(setting, full)}</details>
</div>
<p>${GUIDELINES_LINK} · <a href="/account">帳號</a></p>`;
}

const FILTERS = {
  all: "全部", draft: "草稿", in_review: "送審中", returned: "被退回", approved: "已通過審核",
  listed: "已上架的作品", unlisted: "已下架的作品", unknown: "上架狀態待確認",
};
type Filter = keyof typeof FILTERS;

function filterOf(value: string | null): Filter {
  return value && Object.hasOwn(FILTERS, value) ? value as Filter : "all";
}

export function wallQuery(value: string | null): string {
  const state = filterOf(value);
  return state === "all" ? "" : `?state=${state}`;
}

export const wallAddress = (value: string | null): string => "/" + wallQuery(value);

function wallState(work: Work, status: WallStatus | undefined): Filter {
  if (work.state === "publishing") return "unknown";
  if (work.state !== "listed") return work.state;
  return status === "designer" || status === "restricted" ? "unlisted" : status ?? "unknown";
}

const DELETE_WARNING = html`<p>刪除之後無法恢復。</p>`;
const DELETE_CONFIRM = "確定刪除這件作品";

function wallMenu(work: Work, filter: Filter): Html {
  if (work.state === "in_review") return withdrawForm(work);
  if (!mayDelete(work)) return html``;
  const menu = `menu-${work.id}`;
  return html`<div class="desk-menu desktop-only">
<button type="button" class="quiet" popovertarget="${menu}" aria-label="${nameOf(work)}的作品選單">選單</button>
<div popover id="${menu}" role="group" aria-labelledby="title-${menu}">
<h3 id="title-${menu}">${nameOf(work)}</h3>
${DELETE_WARNING}
<form method="post" action="/works/${work.id}/delete">
<input type="hidden" name="revision" value="${work.revision}">
<input type="hidden" name="state" value="${filter}">
<button type="button" class="quiet" popovertarget="${menu}" popovertargetaction="hide" autofocus>取消</button>
<button type="submit" name="confirm" value="yes">${DELETE_CONFIRM}</button>
</form>
</div></div>`;
}

function groupedBy<Key>(works: readonly Work[], keyOf: (work: Work) => Key): Map<Key, Work[]> {
  const groups = new Map<Key, Work[]>();
  for (const work of works) {
    const id = keyOf(work);
    const group = groups.get(id);
    if (group) group.push(work);
    else groups.set(id, [work]);
  }
  return groups;
}

/** Group only after filtering. A portfolio without series needs no extra headings. */
function wallGroups(works: readonly Work[], statuses: ReadonlyMap<string, WallStatus>, filter: Filter, mayUpload: boolean): Html {
  const groups = groupedBy(works, work => work.series?.id);
  let thumbnails = 0;
  return html`${[...groups.values()].map(group => {
    const series = group[0]!.series;
    return html`<section>
${series || groups.size > 1 ? html`<div class="wall-series">
<h3>${series?.label ?? series?.name ?? "未加入系列"}</h3>
${series && mayUpload ? html`<a class="desktop-only" data-upload-series="${series.id}" href="${wallAddress(filter)}${filter === "all" ? "?" : "&"}series=${series.id}#work-upload" aria-label="${BATCH_SERIES_COPY.addTo.replace("{series}", () => series.label ?? series.name)}">${BATCH_SERIES_COPY.add}</a>` : ""}
</div>` : ""}
<ul class="works">
${group.map(work => html`<li>
<a id="work-${work.id}" href="/works/${work.id}${work.listed ? wallQuery(filter) : ""}"><img src="/works/${work.id}/thumbnail.png" alt="" width="${THUMBNAIL_WIDTH}" height="${THUMBNAIL_HEIGHT}"${thumbnails++ < 6 ? "" : html` loading="lazy"`}><span>${nameOf(work)}</span></a>
<p class="note work-state">${listingState(work, statuses.get(work.id))}</p>
${hasReturn(work) ? returnedReason(work) : ""}
${wallMenu(work, filter)}
</li>`)}
</ul></section>`;
  })}`;
}

/** The approved designer's home (design/copy/studio.md, "設計師的作品"). */
export function deskPage(
  setting: StudioSetting,
  account: Account | Listed,
  works: readonly Work[],
  problem: WorkProblem | null = null,
  statuses: ReadonlyMap<string, WallStatus> = new Map(),
  state: string | null = null,
  uploadTo: string | null = null,
  groups: readonly Series[] = [],
): string {
  const filter = filterOf(state);
  const byState = groupedBy(works, work => wallState(work, statuses.get(work.id)));
  const visible = filter === "all" ? works : byState.get(filter) ?? [];
  const choices = Object.keys(FILTERS) as Filter[];
  const full = !hasNewPictureForm(works);
  const series = [...groups].sort((a, b) => a.name.localeCompare(b.name, "zh-TW"));
  const selected = series.some(choice => choice.id === uploadTo) ? uploadTo : null;
  const publicPage = byState.has("listed") && "designer" in account ? account.designer : undefined;
  return page(setting, "設計師後台", html`${PHONE_NOTE}
<div class="desk">
<aside class="desk-side">
<nav>
<a href="/" aria-current="page">作品管理</a>
${GUIDELINES_LINK}
${accountSettingsLink()}
${publicPage ? html`<a href="${new URL(`designers/${publicPage}`, `https://${setting.site}/`).href}">查看公開的設計師頁面</a>` : ""}
</nav>
${accountMenu(account)}
</aside>
<div class="wall" id="works">
<header><h2>你的作品</h2>
<p class="note" id="quota" tabindex="-1">還沒上架的作品：${notYetListedCount(works)} 件，最多 ${WORKS_MOST} 件。</p></header>
<div class="desktop-only">
${problemOf(setting, full ? "works" : problem)}
${full ? "" : html`<details id="work-upload" class="work-upload"${works.length === 0 || problem || selected ? html` open` : ""}><summary>上傳卡面</summary>${uploadForm(setting, full, { choices: series, selected })}</details>`}
</div>
<div id="wall-works">
${works.length || filter !== "all" ? html`<nav class="filters" aria-label="作品狀態">
${choices.map(key => {
    const count = key === "all" ? works.length : byState.get(key)?.length ?? 0;
    return count || key === filter || key === "all" ? html`<a href="${wallAddress(key)}#works"${key === filter ? html` aria-current="page"` : ""}>${FILTERS[key]} <span>${count}</span></a>` : html``;
  })}
</nav>` : ""}
${visible.length ? wallGroups(visible, statuses, filter, !full) : html`<p role="status">${filter === "all" ? "還沒有作品。" : "沒有符合篩選條件的作品。"}</p>`}
</div></div></div>`, { editor: !full });
}

const notYetListedCount = (works: readonly Work[]): number => works.filter(work => work.state !== "listed").length;

export const hasNewPictureForm = (works: readonly Work[]): boolean => notYetListedCount(works) < WORKS_MOST;

/** A submission can be withdrawn even at phone widths. */
const withdrawForm = (work: Work): Html => html`<form method="post" action="/works/${work.id}/withdraw">
<input type="hidden" name="revision" value="${work.revision}">
<button type="submit" class="quiet">撤回</button>
</form>
<p class="note desktop-only">要刪除這件作品，請先撤回，再刪除草稿。</p>
<p class="note phone-only">要刪除這件作品，請先撤回，再用電腦刪除草稿。</p>`;

const BLOCKS: Readonly<Record<WordBlock, string>> = { mark: "左上角記號裡的台灣島", name: "左上角的「島民證明」", ordinal: "右上角的「第 N 張」", signed: "右上角的日期", say: "帳號名稱上方的那一句話", account: "帳號名稱" };

const appearanceName = (appearance: Appearance) => appearance === "ink" ? "墨色字" : `白字・${SHADE_LEVELS[appearance].label}`;

function contrastTable(work: Work): Html {
  return html`<table class="note">
<caption>各區最低對比（門檻 ${CONTRAST_LEAST}:1）</caption>
<thead><tr><th scope="col">區域</th><th scope="col">短帳號</th><th scope="col">30 個字元</th></tr></thead>
<tbody>
${WORD_BLOCKS.map(block => html`<tr><th scope="row">${BLOCKS[block]}</th>
${CHECK_ACCOUNTS.map(account => {
    const result = work.contrasts.find(c => c.block === block && c.account === account)!;
    const ratio = `${contrastShown(result.contrast)}:1`;
    if (result.contrast >= CONTRAST_LEAST) return html`<td>${ratio}</td>`;
    const which = account === CHECK_ACCOUNTS[0] ? "short" : "long";
    return html`<td><button type="button" class="link" disabled data-jump="${which}" data-block="${block}" aria-label="查看 @${account} 的預覽，${BLOCKS[block]}，對比 ${ratio}">${ratio}</button></td>`;
  })}</tr>`)}
</tbody>
</table>`;
}

function contrastHelp(work: Work): Html {
  const measurements = work.appearanceContrasts;
  const choice = measurements && firstAppearance(measurements);
  if (!measurements || choice == null) return html`<p>${WORK_PROBLEMS.measurement}</p>`;
  return tooFaint(measurements[choice]).length === 0
    ? html`<p><button type="button" hidden data-apply="${choice}">套用${appearanceName(choice)}</button></p>`
    : html`<p>五種組合的對比都不足。你可以先儲存草稿。請參考紅框的位置修改圖案，再換圖。對比達到門檻後才能送審。</p>`;
}

/** Contrast details in the workbench, or the full check on the review page. */
export function checked(work: Work, expandable = false): Html {
  if (!completeCheck(work.contrasts)) return html`<p role="alert">${WORK_PROBLEMS.measurement}</p>`;
  const faint = tooFaint(leastOf(work.contrasts));
  if (faint.length === 0) {
    const summary = `卡上的字和記號都清楚，和後面的圖的對比都達到 ${CONTRAST_LEAST} 以上。`;
    const rules = `${contrastRules.text} ${contrastRules.mark}`;
    if (!expandable) return html`<p data-guideline-rules="${rules}">${summary}</p>`;
    return mayChange(work) ? html`<details>
<summary data-guideline-rules="${rules}">${summary}</summary>
${contrastTable(work)}
</details>` : html``;
  }
  const [picture, words, island] = work.ink === "light" ? ["太亮", "白色的字", "淺色的島"] : ["太暗", "墨色的字", "墨色的島"];
  const details = html`<div class="problem"${new Html(expandable ? "" : ' role="status"')}>
<p>下列的字或記號不清楚，在固定帳號的預覽上用紅框標示：</p>
<ul>
${faint.map((c) => html`<li data-guideline-rule="${c.block === "mark" ? contrastRules.mark : contrastRules.text}">${BLOCKS[c.block]}後面的圖${picture}，${c.block === "mark" ? `${island}看` : `${words}讀`}不清楚（對比 ${contrastShown(c.contrast)}，要 ${CONTRAST_LEAST} 以上）。</li>`)}
</ul>
${expandable ? "" : html`<p>你可以換字的顏色${work.ink === "light" && work.shade === "none" ? "、加上漸層" : ""}，或修改圖檔之後再換圖。</p>`}
</div>`;
  return expandable ? html`<details>
<summary>有 ${faint.length} 處對比未達 ${CONTRAST_LEAST}:1。</summary>
${mayChange(work) ? html`${contrastHelp(work)}
<p class="note" hidden data-jump-hint>選取未達門檻的數值，在預覽中查看對應的紅框。</p>
${contrastTable(work)}` : ""}
${details}
</details>` : details;
}

/** Only automatic rules with a pass or fail result contribute to the total. */
function guidelineChecks(work: Work): Html {
  if (mayChange(work) || !completeCheck(work.contrasts)) return checked(work, true);
  const contrasts = leastOf(work.contrasts);
  const result = (ratio: number) => ({
    passed: ratio >= CONTRAST_LEAST,
    value: `最低對比 ${contrastShown(ratio)}:1（門檻 ${CONTRAST_LEAST}:1）`,
  });
  const shade = SHADE_LEVELS[work.ink === "light" ? work.shade : "none"].label;
  const automatic = new Map<string, { passed?: boolean; value: string | Html }>([
    ["canvas", { passed: true, value: `寬 ${FACE_WIDTH}、高 ${FACE_HEIGHT} 像素` }],
    [contrastRules.text, result(Math.min(...contrasts.filter(({ block }) => block !== "mark").map(({ contrast }) => contrast)))],
    [contrastRules.mark, result(contrasts.find(({ block }) => block === "mark")!.contrast)],
    ["text-shade", { value: html`目前檔位：<span data-current-shade>${shade}</span>` }],
    ["png-file", { passed: true, value: `PNG，${contract.submission.png.bitDepth} 位元，最大 ${MAX_MIB} MiB` }],
  ]);
  const automaticRules = GUIDELINE_RULES.filter(({ type }) => type === "automatic").map((rule) => {
    const check = automatic.get(rule.id);
    if (check === undefined) throw new Error(`Missing automatic check for ${rule.id}`);
    return { ...rule, check };
  });
  const manualRules = GUIDELINE_RULES.filter(({ type }) => type === "manual");
  const ruleLink = ({ id, number, title }: (typeof GUIDELINE_RULES)[number]): Html =>
    html`<a href="/guidelines#${id}">${number}. ${title}</a>`;
  const measured = automaticRules.filter(({ check }) => check.passed !== undefined);
  const passed = measured.filter(({ check }) => check.passed).length;
  return html`<p class="check-total">${passed} 項自動檢查通過，共 ${measured.length} 項</p>
<ol class="work-rules" id="work-automatic-rules">
${automaticRules.map((rule) => {
    const { id, check } = rule;
    return html`<li>${ruleLink(rule)}
<p class="note"${id === contrastRules.text || id === contrastRules.mark ? html` data-measured-contrast` : ""}>${check.passed === undefined ? "" : html`<strong>${check.passed ? "通過" : "未通過"}</strong> · `}${check.value}</p></li>`;
  })}
</ol>
${checked(work, true)}
<h3 id="work-manual-heading">送審後由人審查</h3>
<ol class="work-rules" id="work-manual-rules" aria-labelledby="work-manual-heading">
${manualRules.map((rule) => html`<li>${ruleLink(rule)}</li>`)}
</ol>`;
}

const PREVIEW_CONTEXTS = [
  ["standard", "標準卡"],
  ["desktop", "網頁桌機"],
  ["phone", "網頁手機"],
  ["link", "連結預覽圖"],
  ["small", "選卡面的小卡"],
] as const;

/** The mark belongs to the displayed crop, outside the picture, card and contrast frames. */
export function markedPreview(content: Html, classes: string): Html {
  return html`<div class="marked-preview ${classes}">${content}<span class="preview-band"><span class="preview-mark">預覽</span></span></div>`;
}

function smallCardPreview(work: Work, at: string): Html {
  const thumb = (path: string, name: string, current = false): Html =>
    markedPreview(html`<img src="${path}" alt="${name}" width="${THUMBNAIL_WIDTH}" height="${THUMBNAIL_HEIGHT}" loading="lazy"${current ? html` class="current-face"` : ""}>`, "preview-thumbnail");
  return html`<div data-preview-part="small" hidden>
<p class="note">選卡面的清單裡，你的卡面會和其他卡面並排，大約這麼大</p>
<div class="preview-thumbnails">
${PREVIEW_FACES.map(({ code, name }) => thumb(`/guidelines/lily.png?artwork=${code}`, name))}
${thumb(`${at}/thumbnail.png?picture=${work.pictureVersion}`, nameOf(work), true)}
</div>
<p class="note">網頁的留言旁會顯示這種裁切後的小卡。</p>
${markedPreview(html`<img src="${at}/copy.png?picture=${work.pictureVersion}" alt="${nameOf(work)}" loading="lazy">`, "preview-comment-face")}
</div>`;
}

/** Keep the two measurement accounts even when previewing a different signature. */
function previewAccounts(owner: string | null) {
  const [short, long] = CHECK_ACCOUNTS;
  const choices = [
    { which: "short", account: short, label: `短的帳號（@${short}）` },
    { which: "long", account: long, label: `${long.length} 個字元的帳號（Threads 帳號的長度上限）` },
  ] as const;
  return owner && owner !== short && owner !== long
    ? [{ which: "owner" as const, account: owner, label: `@${owner}` }, ...choices]
    : choices;
}

/** Review shows the fixed PNGs together. Designers can also select their own signature without script. */
export function previews(work: Work, at: string, { switchable = false, live = false, owner = null }: {
  switchable?: boolean; live?: boolean; owner?: string | null;
} = {}): Html {
  const [short, long] = CHECK_ACCOUNTS;
  const accounts = previewAccounts(owner);
  // The address of a preview changes with the work, so that a browser never shows the one before.
  const preview = ({ which, account, label }: typeof accounts[number]): Html => {
    const interactive = live || which === "owner";
    const card = interactive
      ? html`${proofCard(checkWords(account), { face: faceOf(work), picturePath: `${at}/copy.png?picture=${work.pictureVersion}`, heading: "h2", lazy: true })}
${which === "owner" ? "" : html`<svg class="contrast-frames" viewBox="0 0 ${CARD_VIEW.width} ${CARD_VIEW.height}" aria-hidden="true">${previewFrames(work.contrasts, account)}</svg>`}`
      : html`<img src="${at}/${which}.png?v=${work.revision}" alt="用這張圖當卡面、帳號是 @${account} 的島民證明卡" width="${IMAGE_WIDTH}" height="${IMAGE_HEIGHT}"${switchable ? html` loading="lazy"` : ""}>`;
    return html`<figure class="preview-${which}">
${markedPreview(card, interactive ? "live-card" : "preview-png")}
${switchable ? "" : html`<figcaption class="note">${which === "short" ? "短的帳號" : label}</figcaption>`}
</figure>`;
  };
  return html`<div class="previews${switchable ? " preview-switch" : ""}">
${switchable ? html`<fieldset id="preview-account-choice">
<legend>預覽用的帳號</legend>
${accounts.map(({ which, account, label }) => html`<label class="check"><input name="preview" type="radio" value="${which}" data-account="${account}" autocomplete="off"${account === (owner ?? short) ? html` checked` : ""}> ${label}</label>`)}
${live ? html`<label class="check" id="preview-custom-choice" hidden><input name="preview" type="radio" value="custom" autocomplete="off"> 自己輸入</label>
<div id="preview-custom-field" hidden>
<label for="preview-account">Threads 帳號</label>
<div class="preview-account-row">
<span aria-hidden="true">@</span>
<input id="preview-account" type="text" pattern="${threadsFormat.text}" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="preview-account-count preview-account-error">
<span class="note" id="preview-account-count">0 / ${threadsFormat.max}</span>
</div>
<p class="note" id="preview-account-error" role="status" data-empty="請輸入帳號。" data-long="帳號最多 ${threadsFormat.max} 個字元。" data-format="帳號只能用小寫英文字母、數字、句點和底線。"></p>
</div>` : ""}
</fieldset>` : new Html("")}
${live && !work.listed ? html`<div id="picture-history" hidden>
<button type="button" id="picture-compare" class="quiet" aria-controls="picture-comparison" aria-expanded="false">比較換圖前後</button>
<button type="button" id="picture-restore" class="quiet" data-failed="無法確認是否已還原。請重新整理頁面，查看目前的圖。">還原成換圖前</button>
<p class="note">只能還原成上一張圖。離開或重新整理這個頁面後，就無法還原。</p>
</div>
<div id="picture-comparison" hidden>
<figure><figcaption>換圖前</figcaption><div id="picture-before"></div></figure>
<figure><figcaption>換圖後</figcaption><div id="picture-after"></div></figure>
</div>` : ""}
${live ? html`<fieldset id="preview-contexts" hidden>
<legend class="sr">預覽情境</legend>
<div class="preview-context-options">
${PREVIEW_CONTEXTS.map(([context, title]) => html`<label><input name="preview-context" type="radio" value="${context}" autocomplete="off"${context === "standard" ? html` checked` : ""}> ${title}</label>`)}
</div>
</fieldset>
<div id="preview-card-context" data-preview-part="standard">
${work.listed ? html`<label id="preview-zoom-choice" class="check" hidden><input id="preview-zoom" type="checkbox" autocomplete="off"> 放大檢視</label>` : html`<div id="preview-zoom-choice" hidden>
<button type="button" id="preview-fit">符合視窗</button>
<button type="button" id="preview-zoom">實際大小</button>
<button type="button" id="zoom-out">縮小</button>
<output id="zoom-level"></output>
<button type="button" id="zoom-in">放大</button>
</div>`}
<div class="preview-card-window">
<div class="preview-card-stage">
${accounts.map(preview)}
<p class="preview-face-credit">卡面：<span id="preview-face-name">${nameOf(work)}</span>　繪：@${owner ?? short}</p>
</div>
</div>
<div class="preview-link-caption">
<p class="note">示意</p>
<p class="note">上次簽署距今未超過 90 天時，伺服器會依這個版面產生 ${IMAGE_WIDTH}×${IMAGE_HEIGHT} 像素的 PNG。</p>
</div>
</div>
${smallCardPreview(work, at)}` : accounts.map(preview)}
</div>
<p class="note">卡上的帳號、「第 N 張」和日期都是例子。</p>
${live ? html`<p class="note">你輸入的帳號只用於預覽。${work.listed ? "" : `送審的對比檢查固定使用 @${short} 和 @${long}。`}</p>` : ""}`;
}

/** What is to be done before a work can be submitted, as its page says it. */
const MISSING: Readonly<Record<Missing, string>> = { name: "填寫名稱", subjects: "勾選至少一個分類", contrast: "回到畫布調整字色或漸層，或換一張圖，讓字和記號都清楚" };

function saveStatus(problem: WorkProblem | null): Html {
  return html`<div class="work-saving desktop-only">
<p id="work-save-status" role="status" data-failed="儲存失敗" data-pending="儲存中" data-saved="已儲存">${problem ? "儲存失敗" : "已儲存"}</p>
<button type="button" class="quiet" id="work-save-retry" hidden>重試</button>
<p id="work-save-error" class="note" role="status" data-failed="${WORK_PROBLEMS.save_failed}"${problem ? "" : html` hidden`}>${problem ? WORK_PROBLEMS[problem] : ""}</p>
</div>`;
}

function submissionControls(work: Work, topics: Topics, unsaved = false, publish = false) {
  if (!completeCheck(work.contrasts)) return { canSubmit: false, note: html`<p>無法取得完整的對比結果。請回到畫布檢查字色和漸層。</p>` };
  const topicProblem = topics === null ? TOPIC_MESSAGES.unavailable : topics.length === 0 ? TOPIC_MESSAGES.empty
    : allowedSubjects(work.subjects, topics) ? null : TOPIC_MESSAGES.stale;
  const missing = missingOf(work).filter(field => field !== "subjects" || !topicProblem);
  const canSubmit = !unsaved && !topicProblem && missing.length === 0;
  const note = html`${topicProblem ? html`<p>${topicProblem}</p>` : ""}${missing.length ? html`<p>${publish ? "發布" : "送審"}之前，還需要：</p>
<ul>
${missing.map((m) => html`<li>${MISSING[m]}</li>`)}
</ul>` : ""}`;
  return { canSubmit, note };
}

function appearanceResult(work: Work, appearance: typeof APPEARANCES[number]): string {
  const results = work.appearanceContrasts?.[appearance] ?? (appearance === appearanceOf(work) ? work.contrasts : undefined);
  if (!completeCheck(results)) return "尚無結果";
  const minimum = Math.min(...results.map(({ contrast }) => contrast));
  return `最低對比 ${contrastShown(minimum)}:1 · ${minimum >= CONTRAST_LEAST ? "通過" : "未通過"}`;
}

function appearanceChoices(work: Work, owner: string | null): Html {
  const picturePath = `/works/${work.id}/copy.png?picture=${work.pictureVersion}`;
  return html`<fieldset id="work-appearance">
<legend>字色和漸層</legend>
<p class="note" hidden data-preview-hint>滑鼠移到選項上或按方向鍵即可預覽。按一下或按 Enter 鍵即可選用並儲存。</p>
<div class="appearance-options">
${APPEARANCES.map((appearance) => {
    const words = wordsForAppearance(appearance);
    return html`<div class="appearance-option">
<div class="appearance-art" aria-hidden="true">
${previewAccounts(owner).map(({ which, account }) => markedPreview(proofCard(checkWords(account), { face: faceOf(words), picturePath, lazy: true }), `live-card appearance-${which}`))}
</div>
<label>
<input type="radio" name="appearance" value="${appearance}" form="work-editor"${appearance === appearanceOf(work) ? html` checked` : ""} required>
<span class="appearance-name">${appearanceName(appearance)}</span>
<span class="appearance-result">${appearanceResult(work, appearance)}</span>
<span class="appearance-selected" aria-hidden="true">已選用</span>
</label>
</div>`;
  })}
</div>
<noscript><button form="work-editor" type="submit">儲存作品</button></noscript>
</fieldset>`;
}

/** The settings form, including the values from an unaccepted save. */
function changePart(work: Work, typed: WorkFields, series: readonly Series[], seriesTyped: SeriesTyped, topics: Topics, publish: boolean): Html {
  const action = publish ? "發布" : "送審";
  return html`<form id="work-editor" method="post" action="/works/${work.id}" autocomplete="off">
<input type="hidden" name="step" value="details">
<input type="hidden" name="appearance" value="${appearanceOf(typed)}">
<input type="hidden" name="revision" value="${work.revision}">
<h2>作品資料</h2>
<label for="name">名稱</label>
<input id="name" name="name" type="text" autocomplete="off" value="${typed.name}" aria-describedby="name-note">
<p class="note" id="name-note">${action}前請填寫作品名稱，最多 ${NAME_MOST} 個字。</p>
<figure class="series-example">
<div aria-hidden="true"><strong>海邊</strong><span>白天</span><span>夜晚</span></div>
<figcaption>上架後，同一系列的作品會在你的設計師頁面上一起顯示。不加入系列也可以${action}。</figcaption>
</figure>
<div id="work-series">${seriesFields(series, seriesTyped, publish)}</div>
<fieldset>
<legend>分類</legend>
<p class="note">這張圖畫的是什麼？${action}前請勾選至少一個分類，可複選。</p>
<div id="work-subjects" tabindex="-1">${subjectBoxes(typed.subjects, topics)}</div>
</fieldset>
<noscript><button type="submit">儲存作品</button></noscript>
</form>`;
}

function replacePart(work: Work): Html {
  return html`<section id="work-picture">
<h2>換圖</h2>
<p class="note">原圖：PNG，寬 ${FACE_WIDTH}、高 ${FACE_HEIGHT} 像素</p>
<p>換一張圖之後，名稱、字的顏色、漸層、分類和系列都不變。</p>
<form id="picture-form" method="post" action="/works/${work.id}/picture?revision=${work.revision}" enctype="multipart/form-data" data-picture="${work.pictureVersion}">
${pictureField("replacement-picture")}
<button type="submit" class="quiet">換圖</button>
</form>
</section>`;
}

/** The workbench fragments from one committed revision. */
function savedPreview(work: Work, topics: Topics, publish = false) {
  const { canSubmit, note } = submissionControls(work, topics, false, publish);
  return {
    revision: work.revision,
    pictureVersion: work.pictureVersion,
    appearance: appearanceOf(work),
    state: stateOf(work),
    contrast: guidelineChecks(work).text,
    frames: {
      short: previewFrames(work.contrasts, CHECK_ACCOUNTS[0]).map((frame) => frame.text).join(""),
      long: previewFrames(work.contrasts, CHECK_ACCOUNTS[1]).map((frame) => frame.text).join(""),
    },
    subjects: subjectBoxes(work.subjects, topics).text,
    canSubmit,
    submitNote: note.text,
  };
}

export function savedSettings(work: Work, series: readonly Series[], topics: Topics, publish = false) {
  return {
    ...savedPreview(work, topics, publish),
    submissionTitle: submissionTitle(work, publish),
    series: seriesFields(series, { series: work.series?.id ?? "none", name: "" }, publish).text,
  };
}

/** Checks and addresses for the replacement that was committed. */
export function savedPicture(work: Work, topics: Topics) {
  return {
    ...savedPreview(work, topics),
    appearances: Object.fromEntries(APPEARANCES.map((choice) => [choice, appearanceResult(work, choice)])),
  };
}

/** What a work was submitted with, once it cannot be changed. */
const submittedPart = (work: Work, topics: Topics): Html => html`<dl>
<dt>系列</dt>
<dd>${work.series?.label ?? work.series?.name ?? "不屬於任何系列"}</dd>
<dt>分類</dt>
<dd>${work.subjects.map(s => topics?.find(t => t.code === s)?.name ?? s).join("、")}</dd>
</dl>`;

const INCOMPLETE = {
  not_written: "公開清單上還沒有這件作品的上架紀錄。",
  partial: "上架紀錄不完整或不一致，目前無法確認上架結果。",
  processing: "卡面異動的結果尚未確認，請稍後再查。",
  unknown: "目前查不到相符的上架紀錄。",
  unavailable: "暫時無法讀取上架結果，請稍後再查。",
};

const REMOVAL = {
  requested: "我們已依設計師的要求將作品下架。",
  curation: "我們因策展需要將作品下架。",
  technical: "我們因技術問題將作品下架。",
  review: "我們已將這件作品下架。",
  unknown: "目前無法確認下架原因。",
};

/** Show the original operation separately from what is true now. */
export function listingResult(status: ListingStatus, linkFrom?: Pick<StudioSetting, "site">): Html {
  if (status.result !== "written") return html`<p role="status">${INCOMPLETE[status.result]}</p>`;
  const { first, current } = status;
  const time = minuteOf(Date.parse(first.at));
  return html`<div role="status">
<p class="note">首次上架：<time datetime="${first.at}">${time}</time></p>
${current.state === "listed" ? html`<p>目前上架中。${linkFrom ? html` <a href="${facePageAddress(linkFrom, first.code)}">查看公開卡面</a>` : ""}</p>`
    : html`<p>${current.by === "designer" ? "設計師已自行下架這件作品。" : current.by === "unknown" ? UNLISTED + REMOVAL.unknown : REMOVAL[current.reason]}</p>`}
${holdNotice(current, linkFrom)}
</div>`;
}

/** What the page of a work says of its state, above everything else of it; nothing of a draft. */
function statePart(setting: StudioSetting, work: Work, listing?: ListingStatus): Html {
  if (listing) return html`${listingResult(listing, setting)}<p><a href="/works/${work.id}">查詢上架結果</a></p>`;
  if (work.state === "in_review") return html`<p>這件作品正在等待審核。審核期間不能修改；要修改，請先撤回，作品會回到草稿。</p>`;
  if (work.state === "approved") return html`<p role="status">上架結果尚未確認</p>`;
  return new Html("");
}

/** The editor (`/works/<ID>`), or the read-only view with the author's list. */
export function workPage(
  setting: StudioSetting,
  work: Work,
  problem: WorkProblem | null = null,
  {
    previewAccount = null,
    designer,
    wallFilter = null,
    topics = null,
    works = [work],
    proofs,
    listing,
    statuses,
    takedownSent = false,
    selfUnlist = false,
  }: { topics?: Topics; previewAccount?: string | null; designer?: string; wallFilter?: string | null; works?: readonly Work[]; listing?: ListingStatus; proofs?: readonly FaceProof[] | null; statuses?: ReadonlyMap<string, WallStatus>; takedownSent?: boolean; selfUnlist?: boolean } = {},
): string {
  if (work.listed) {
    const current = listing?.result === "written" ? listing.current : undefined;
    const state = listing ? current?.state ?? "unknown" : wallState(work, statuses?.get(work.id));
    return listedWorkPage(setting, { ...work, listed: work.listed }, {
      canOrganize: selfUnlist && state === "listed" && listing?.result === "written" && !!listing.organize,
      selfPublish: selfUnlist,
      canRename: selfUnlist && state === "listed" && listing?.result === "written" && !!listing.rename,
      canRestore: selfUnlist && current?.canRestore === true && current.credit === "@" + previewAccount,
      canCopy: selfUnlist && current?.state === "listed" && current.canCopy === true,
      unlistVersion: selfUnlist && listing?.result === "written" ? listing.version : undefined,
      active: state === "listed", proofs, takedownSent, designer, owner: previewAccount, query: wallQuery(wallFilter),
      returnAddress: wallAddress(wallFilter === state ? wallFilter : null),
      latest: current?.state === "listed" && Date.parse(current.at) !== work.listed.at ? current.at : undefined,
      result: listing ? listingResult(listing, state === "unlisted" ? setting : undefined) : html``,
      state: listingState(work, state === "unlisted" ? "unlisted" : "unknown"),
      problem: problemOf(setting, problem),
      sidebar: workList(setting, works, null, work.id, statuses),
      preview: previews(work, `/works/${work.id}`, { switchable: true, live: true, owner: previewAccount }),
      fields: submittedPart(work, topics),
    });
  }
  // The original approval remains locked in storage. Only its label in
  // this view uses the recovered receipt, never the desk or quota.
  const recovered = work.state === "approved" && listing?.result === "written" ? listing : undefined;
  const displayed = recovered ? { ...work, listed: { ...recovered.first, at: Date.parse(recovered.first.at) } } : work;
  const editable = mayChange(work);

  return page(
    setting,
    nameOf(work),
    html`<header class="work-toolbar">
<div class="work-identity">
${editable ? html`<a href="/#work-${work.id}" data-back>回到作品管理</a>` : html`<a href="/">回到設計師後台</a>`}
<h1>${nameOf(work)}</h1>
<p class="note" id="current-work-state">${listingState(displayed, statuses?.get(work.id))}</p>
</div>
${editable ? html`${saveStatus(null)}
<form class="desktop-only" id="work-submit" method="get" action="/works/${work.id}/submit">
<input type="hidden" name="revision" value="${work.revision}">
<button type="submit">下一步</button>
</form>` : ""}
</header>
<div class="workspace${editable ? " canvas" : ""}">
${editable ? PHONE_NOTE : html`<aside class="work-list">${workList(setting, recovered ? works.map((item) => item.id === work.id ? displayed : item) : works, null, work.id, statuses)}</aside>`}
<div class="work-preview desktop-only">
${editable ? html`<div id="picture-feedback">
<p class="note" id="picture-drop-hint" hidden>放開即可換圖。</p>
<p id="picture-status" role="status" data-pending="正在處理換圖。" data-saved="已換圖。" data-restored="已還原成換圖前的圖。"></p>
<p class="problem" id="picture-error" role="alert" data-unknown="無法確認是否已換圖。請重新整理頁面，查看目前的圖。" data-single="請一次拖放一張圖。" data-changed="${WORK_PROBLEMS.save_changed}" data-failed="無法換圖，請稍後再試。"></p>
</div>` : ""}
${editable ? convertedPicture("replacement-picture-preview", SOURCE_IMAGE_COPY.replace) : ""}
${statePart(setting, work, listing)}
${previews(work, `/works/${work.id}`, { switchable: true, live: editable, owner: previewAccount })}
</div>
<div class="work-settings${hasReturn(work) ? "" : " desktop-only"}">
${hasReturn(work) ? html`<section class="work-return">
<h2>退回理由</h2>
${returnedReason(work)}
<p class="desktop-only">
${work.reasonRules.some((id) => id === contrastRules.text || id === contrastRules.mark) ? html`<a href="#work-appearance">調整字的顏色和漸層</a> · ` : ""}
<a href="#work-picture">換圖</a>
</p>
${work.state === "returned" ? html`<p>修改之後，可以再次送審。</p>` : ""}
</section>` : ""}
<div class="desktop-only">
${problem === "save_changed" ? html`<p class="problem" role="alert"><a href="/works/${work.id}">${WORK_PROBLEMS.save_changed}</a></p>` : problemOf(setting, problem)}
${editable ? html`<form id="work-editor" method="post" action="/works/${work.id}" autocomplete="off">
<input type="hidden" name="revision" value="${work.revision}">
<input type="hidden" name="step" value="canvas">
</form>
${appearanceChoices(work, previewAccount)}` : ""}
<section class="work-guidelines">
<h2>${editable ? "可讀性" : "規範檢查"}</h2>
<div class="work-check">
${editable ? html`<p id="work-checking" role="status" data-pending="正在更新對比結果。" data-failed="對比未能更新。">正在更新對比結果。</p>` : ""}
<div id="work-contrast">${guidelineChecks(work)}</div>
</div>
</section>
${editable ? replacePart(work) : submittedPart(work, topics)}
</div>
</div>
</div>`,
    { workspace: true, editor: editable || hasNewPictureForm(works) },
  );
}

/** Values from an unaccepted save, to show on the settings form again. */
export interface SeriesTyped {
  readonly series: string;
  readonly name: string;
}

function seriesFields(series: readonly Series[], typed: SeriesTyped, publish: boolean): Html {
  const choice = (value: string, says: string): Html => html`<label class="check"><input type="radio" name="series" value="${value}" required${new Html(typed.series === value ? " checked" : "")}> ${says}</label>`;
  return html`<fieldset>
<legend>系列（選填）</legend>
${publish ? "" : html`<p class="note">作品上架時，系列的名稱會公開；上架之後，不能再換系列。</p>`}
${choice("none", SERIES_COPY.none)}
${series.map((s) => choice(s.id, s.label ?? s.name))}
${choice("new", SERIES_COPY.create)}
</fieldset>
<label for="series-name">${SERIES_COPY.name}</label>
<input id="series-name" name="series_name" type="text" autocomplete="off" value="${typed.name}" aria-describedby="series-name-note">
<p class="note" id="series-name-note">${SERIES_COPY.nameNote}</p>
`;
}

function licenceTerms(publication: PublicationTerms | null): Html {
  return html`<h2>權利摘要</h2>
<ul>
${(publication ? PUBLICATION_SUMMARY : RIGHTS_SUMMARY).map((point) => html`<li>${point}</li>`)}
</ul>
<h2>卡面投稿及授權條款</h2>
<div class="terms" tabindex="0">
${(publication?.paragraphs ?? TERMS).map((p) => html`<p>${p}</p>`)}
</div>`;
}

const consentBoxes = html`<label class="check"><input type="checkbox" name="rights" value="yes" required> ${CONFIRM_RIGHTS}</label>
<label class="check"><input type="checkbox" name="agree" value="yes" required> ${AGREE_TO_TERMS}</label>`;

export function relistPage(setting: StudioSetting, work: Work, owner: string, terms: PublicationTerms,
  version: number, offer: RestoreOffer, topics: Topics, query: string, problem: WorkProblem | "no_subject" | null): string {
  const chooseTopic = "請勾選至少一個分類，可複選。";
  const path = `/works/${work.id}`;
  const card = proofCard(checkWords(owner), { face: faceOf(work), picturePath: path + "/copy.png?picture=" + work.pictureVersion, heading: "h2" });
  return page(setting, offer.name, html`<header class="work-toolbar">
<div class="work-identity"><a href="${path}${query}#relist">查看作品</a><h1>重新上架</h1></div>
</header>
<div class="submission">
${PHONE_NOTE}
<div class="desktop-only">
${problem === "no_subject" ? html`<p class="problem" role="alert">${chooseTopic}</p>` : problem === "empty" || problem === "unavailable" ? "" : problemOf(setting, problem)}
<form method="post" action="${path}/relist${query}" autocomplete="off">
<input type="hidden" name="revision" value="${work.revision}">
<input type="hidden" name="version" value="${version}">
<input type="hidden" name="restoreVersion" value="${offer.restoreVersion}">
<input type="hidden" name="terms" value="${terms.hash}">
<input type="hidden" name="publish" value="${owner}">
<div class="work-details">
<figure>
${markedPreview(card, "live-card")}
<figcaption>署名：@${owner}</figcaption>
<p class="note">卡上的帳號、「第 N 張」和日期都是例子。</p>
</figure>
<section>
<h2>${offer.name}</h2>
<dl><dt>系列</dt><dd>${offer.seriesName ?? "不屬於任何系列"}</dd></dl>
<p>卡面代號、圖檔、字色和漸層都會維持原樣。</p>
<p>如果持卡人原本選用這張卡面，且未改選其他卡面，重新上架後，島民證明就會再次顯示這張卡面。</p>
<fieldset><legend>${chooseTopic}</legend>
<div id="work-subjects">${subjectBoxes(offer.categories, topics)}</div></fieldset>
</section>
</div>
<div class="work-rights">
${licenceTerms(terms)}
<div id="work-confirm"><p>請重新閱讀條款，並為這件作品重新勾選以下兩項。</p>
${consentBoxes}
<div id="work-submit"><button type="submit"${topics?.length ? "" : html` disabled`}>確認重新上架</button></div></div>
</div></form></div></div>`, { workspace: true });
}

/** Only the saved revision is submitted. Editing and consent use separate forms. */
export function submitPage(setting: StudioSetting, work: Work, problem: WorkProblem | null = null, {
  publication = null, owner = null, series = [], topics = null, typed, seriesTyped = { series: work.series?.id ?? "none", name: "" },
}: { publication?: PublicationTerms | null; owner?: string | null; series?: readonly Series[]; topics?: Topics; typed?: WorkFields; seriesTyped?: SeriesTyped } = {}): string {
  const title = submissionTitle(work, !!publication);
  const { canSubmit, note } = submissionControls(work, topics, !!typed, !!publication);
  const card = proofCard(checkWords(owner ?? CHECK_ACCOUNTS[0]), { face: faceOf(typed ?? work), picturePath: `/works/${work.id}/copy.png?picture=${work.pictureVersion}`, heading: "h2" });
  return page(setting, title, html`<header class="work-toolbar">
<div class="work-identity">
<a href="/works/${work.id}" data-back>回到畫布</a>
<h1>${title}</h1>
</div>
${saveStatus(typed ? problem : null)}
</header>
<div class="submission">
${PHONE_NOTE}
<div class="desktop-only">
${publication && !typed && (problem === "changed" || problem === "missing")
    ? html`<p class="problem" role="alert">請核對已儲存的作品資料和署名，再重新勾選兩個確認框。</p>`
    : problemOf(setting, typed ? null : problem)}
${hasReturn(work) ? html`<section class="work-return"><h2>退回理由</h2>${returnedReason(work)}</section>` : ""}
<div class="work-details">
<figure>
${markedPreview(card, "live-card")}
<figcaption>${owner ? html`署名：@${owner}` : ""}</figcaption>
<p class="note">卡上的帳號、「第 N 張」和日期都是例子。</p>
</figure>
${changePart(work, typed ?? work, series, seriesTyped, topics, !!publication)}
</div>
<div class="work-rights">
${publication ? "" : html`<p>作品上架時，作品名稱、系列名稱和署名會公開。上架後，不能再換圖或調整字色和漸層。</p>`}
${licenceTerms(publication)}
<form id="work-confirm" method="post" action="/works/${work.id}/submit" autocomplete="off">
<input type="hidden" name="revision" value="${work.revision}">
<input type="hidden" name="terms" value="${publication?.hash ?? TERMS_SHA256}">
${publication ? html`<input type="hidden" name="publish" value="${owner ?? ""}">` : ""}
${consentBoxes}
<noscript><p>${publication ? "啟用 JavaScript 後才能發布作品。" : "本網站只會送出已儲存的作品內容。如有修改，請先按「儲存作品」再送審。"}</p></noscript>
<div id="work-submit-note" role="status">${note}</div>
<div id="work-submit"><button type="submit"${!canSubmit ? html` disabled` : publication ? html` disabled data-publish-ready` : ""}>${publication ? "發布" : "送審"}</button></div>
${publication ? "" : html`<p class="note">送審之後不能修改。審核的結果會顯示在作品的頁面上；作品上架或被退回時，會寄信通知你。</p>`}
</form>
</div>
</div>
</div>`, { workspace: true, editor: true });
}

export function renamePage(setting: StudioSetting, work: Work, query: string, state:
  | { version: number; name: string; invalid?: string }
  | { operation: string; name: string; retry: boolean }
  | { refused: true }): string {
  const path = `/works/${work.id}`;
  const action = path + "/rename" + query;
  const hint = "請輸入 1 到 40 個字，不能換行、使用控制字元或在前後加空白。";
  return page(setting, "修改作品名稱", html`
${"refused" in state ? html`<p class="problem" role="alert">請回到作品頁確認目前的名稱和上架狀態。</p>`
    : "operation" in state ? html`<p role="status">改名結果尚未確認。</p>
<p>新名稱：${state.name}</p>
<form class="unlist-actions" method="post" action="${action}">
<input type="hidden" name="operation" value="${state.operation}">
${state.retry ? html`<button type="submit" name="action" value="retry">重試這次改名</button>`
    : html`<button type="submit" name="action" value="check">查詢改名結果</button>`}
</form>` : html`<p>改名後，任何人仍可從公開清單查到舊名稱。</p>
<form method="post" action="${action}">
<input type="hidden" name="version" value="${state.version}">
<label for="new-name">作品名稱</label>
<input id="new-name" type="text" name="name" value="${state.invalid ?? state.name}" required aria-describedby="name-hint"${state.invalid !== undefined ? html` aria-invalid="true" autofocus` : ""}>
<p id="name-hint"${state.invalid !== undefined ? html` class="problem" role="alert"` : html` class="note"`}>${hint}</p>
<button type="submit">確認改名</button>
</form>`}
<p><a href="${path}${query}#rename">查看作品</a></p>`);
}

export function publicationPage(setting: StudioSetting, work: Work, result: "pending" | "retry" | "expired" | "refused" | "not_mailed", relistQuery?: string): string {
  const path = `/works/${work.id}`;
  const action = relistQuery === undefined ? path + "/submit" : path + "/relist" + relistQuery;
  return page(setting, nameOf(work), html`<div class="account-flow">
${result === "not_mailed" ? html`<p role="alert">上架結果已確認，但通知信寄送失敗。</p>
<a href="${path}${relistQuery ?? ""}">查看作品</a>`
    : result === "refused" ? html`<p role="alert">作品未通過檢查。請核對作品資料和分類，再重新確認授權。</p>
<a href="${relistQuery === undefined ? action : path + relistQuery}">${relistQuery === undefined ? "回到作品資料" : "查看作品"}</a>`
    : html`<p role="status">上架結果尚未確認</p>
<p>部分資料或圖檔可能已公開。確認結果前，暫時無法修改或刪除這件作品。</p>
${result === "expired" ? html`<p>投稿條款已更新。請重新閱讀條款並確認授權，才能發布這件作品。</p>` : ""}
<form class="publication-actions" method="post" action="${action}">
<input type="hidden" name="revision" value="${work.revision}">
<button type="submit" name="action" value="check"${result === "pending" ? "" : html` class="quiet"`}>查詢上架結果</button>
${result === "retry" ? html`<button type="submit" name="action" value="retry">重試這次發布</button>` : ""}
${result === "expired" ? html`<button type="submit" name="action" value="renew">重新確認授權</button>` : ""}
</form>
<p>如果仍查不到結果，請透過<a href="https://${setting.site}/privacy">隱私權說明</a>所列的聯絡信箱與我們聯繫。</p>`}
<p><a href="/#work-${work.id}">回到作品管理</a></p>
</div>`);
}

export function unlistPage(setting: StudioSetting, work: Work, version: number, query: string, result: "pending" | "retry" | "recover" | "cleanup", canRetry = true): string {
  const path = `/works/${work.id}`;
  return page(setting, nameOf(work), html`
<p role="status">${result === "cleanup" ? UNLISTED : result === "retry" ? "目前上架中。" : "目前無法確認下架結果，請稍後再查詢。"}</p>
<form class="unlist-actions" method="post" action="${path}/takedown${query}">
<input type="hidden" name="version" value="${version}">
<button type="submit" class="quiet" name="action" value="check">查詢下架結果</button>
${canRetry && result !== "pending" ? html`<button type="submit" name="action" value="retry">重試下架</button>` : ""}
</form>
<p><a href="${path}${query}">查看作品</a></p>`);
}
