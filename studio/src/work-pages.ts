// The pages of a designer's works (#769, #770): the designer's own page once
// the account is approved, the page of one work, and the page that submits
// it. Their words are design/copy/studio.md's ("核准之後", "一件作品", "送審",
// "作品的錯誤訊息"), line for line (test/copy.test.ts).
import { createElement } from "react";
import contract from "../../design/face-contract.json" with { type: "json" };
import { CHECK_ACCOUNTS, CONTRAST_LEAST, WORD_BLOCKS, checkWords, contrastShown, leastOf, tooFaint } from "../../worker/src/face-check.ts";
import { SHADE_LEVELS } from "../../worker/src/face-shade.ts";
import { FACE_HEIGHT, FACE_MOST_BYTES, FACE_WIDTH, NAME_MOST, THUMBNAIL_HEIGHT, THUMBNAIL_WIDTH, threadsFormat } from "../../worker/src/face-list.ts";
import { IMAGE_HEIGHT, IMAGE_WIDTH, type WordBlock } from "../../worker/src/pages/card-image.ts";
import { Html, html } from "../../worker/src/pages/html.ts";
import { fromReact } from "../../worker/src/pages/react.ts";
import { CARD_VIEW, proofCard } from "../../worker/src/pages/proof-card.ts";
import type { PngRefusal } from "../../worker/src/png-read.ts";
import type { FaceProof, ListedTopics, ListingStatus } from "../../worker/src/studio-listing.ts";
import type { Account, Listed } from "./account.ts";
import { BATCH_UPLOAD_COPY as BATCH } from "./batch-upload-copy.ts";
import { holdNotice } from "./hold-notice.ts";
import { GUIDELINE_RULES } from "./guidelines.ts";
import { PREVIEW_FACES } from "./guidelines-picture.ts";
import { GUIDELINES_LINK, accountMenu, accountSettingsLink, page } from "./pages.ts";
import { minuteOf } from "./review/pages.ts";
import { faceOf, previewFrames } from "./picture.ts";
import { SOURCE_IMAGE_COPY } from "./source-image-script.ts";
import { type StudioSetting, facePageAddress } from "./setting.ts";
import { listedWorkPage } from "./listed-work-page.ts";
import { CHECK_BUTTONS, UploadForm, nameOf, previews, workBench } from "./work-editor.tsx";
import { type PublicationTerms, TERMS, TERMS_SHA256 } from "./terms.ts";
import { subjectBoxes, TOPIC_MESSAGES } from "./subject-boxes.ts";
import { APPEARANCES, CURATION_DIRECTION, type Appearance, appearanceOf, completeCheck, firstAppearance, type Missing, allowedSubjects, listedTopics, type Topics, UPLOADS_PER_DAY, type UploadRefusal, WORKS_MOST, type Work, type WorkFields, mayChange, mayDelete, missingOf, wordsForAppearance } from "./work.ts";

const CONFIRM_RIGHTS = "我確認有權投稿和授權這件作品";
const AGREE_TO_TERMS = "我已閱讀並同意卡面投稿及授權條款";
const RIGHTS_SUMMARY = [
  "作品的權利仍屬於你或原權利人。",
  "島民證明可以在提供服務、分享及推廣島民證明時使用卡面。",
  "送審不會公開作品。我們逐件審核，通過後才上架。",
  "卡面上架時，作品名稱、分類、設計師編號和以你的 Threads 帳號標示的署名會公開，任何人都能下載圖檔。",
  "他人選用你的卡面，不代表你為對方的帳號背書。",
  "販售卡面、製作實體收藏卡等條款排除的用途，須另行取得授權。",
  "卡面是否上架，由島民證明決定。",
  "你可以停止提供卡面，正在使用這張卡面的島民證明可以繼續顯示；之後恢復提供，不必重新授權。我們查核疑慮或檢舉後，或依法律要求，可能禁止使用卡面，禁止期間，使用這張卡面的島民證明都改顯示預設卡面。刪除帳號時，你的卡面都會停止提供。要終止授權，請透過聯絡信箱提出。停止提供、禁止使用或終止授權前已合法分享的內容，通常不受影響。",
];

const PUBLICATION_SUMMARY = [
  ...RIGHTS_SUMMARY.slice(0, 2),
  "作品名稱、分類、設計師編號、Threads 署名和圖檔會公開。任何人都能從公開的上架紀錄查到歷次名稱、署名和上下架時間。發布中斷時，部分資料或圖檔可能已公開。",
  ...RIGHTS_SUMMARY.slice(4, 6),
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
  delete_changed: "未刪除這件作品。請重新確認作品狀態。",
  kept: "這件作品已通過審核，不能刪除。",
  unlist_changed: "作品狀態已變更，請重新確認。",
  offering_unavailable: "目前無法停止或恢復提供這件作品，請稍後再試。",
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

/** A day as the pages write it: Taiwan's (UTC+8, no summer time). */
const dayOf = (time: number): string => new Date(time + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);

const submissionTitle = (work: Work, publish: boolean): string => `${publish ? "發布" : "送審"}：${nameOf(work)}`;

/** What the list of works says of one: its state, and of one that is not submitted yet whether its words can be read. */
const stateOf = (work: Work): string => {
  if (work.state === "publishing") return STATUS_UNAVAILABLE;
  if (work.state === "in_review") return "送審中";
  if (work.state === "returned") return "被退回";
  if (work.listed !== null) return `${dayOf(work.listed.at)} 上架`;
  if (work.state === "approved") return "已通過審核";
  if (!completeCheck(work.contrasts)) return "草稿";
  return tooFaint(work.contrasts).length === 0 ? "草稿，字和記號都清楚" : "草稿，有字或記號不清楚";
};

const UNLISTED = "這件作品已下架。";
const MAIL_FAILED = "上架結果已確認，但通知信寄送失敗。";
const STATUS_UNAVAILABLE = "暫時無法確認這件作品的狀態，請稍後再試。";
const formerlyListed = (at: number): string => `曾於 ${dayOf(at)} 上架。`;

export type WallStatus = "listed" | "unlisted" | "unknown" | "restricted";

function listingState(work: Work, current: WallStatus | undefined): string {
  if (work.listed === null || current === "listed") return stateOf(work);
  const message = current === "restricted" ? "暫時無法重新上架" : current === "unlisted" ? UNLISTED : STATUS_UNAVAILABLE;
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

/** The form that uploads a work (work-editor.tsx), as a piece of a page. */
const uploadForm = (setting: StudioSetting, full: boolean, batch = false): Promise<Html> =>
  fromReact(createElement(UploadForm, { full, batch, fullProblem: batch ? problemOf(setting, "studio_full") : undefined }));

/** The compact list in the editor. */
async function workList(setting: StudioSetting, works: readonly Work[], problem: WorkProblem | null, selected: string, statuses: ReadonlyMap<string, WallStatus> = new Map()): Promise<Html> {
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
<details class="work-upload"><summary>上傳卡面</summary>${await uploadForm(setting, full)}</details>
</div>
<p>${GUIDELINES_LINK} · <a href="/account">帳號</a></p>`;
}

const FILTERS = {
  all: "全部", draft: "草稿", in_review: "送審中", returned: "被退回", approved: "已通過審核",
  listed: "已上架的作品", unlisted: "已下架的作品",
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

function wallState(work: Work, status: WallStatus | undefined): Filter | "unknown" {
  if (work.state === "publishing") return "unknown";
  if (work.state !== "listed") return work.state;
  return status === "restricted" ? "unlisted" : status ?? "unknown";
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

function wallWorks(works: readonly Work[], statuses: ReadonlyMap<string, WallStatus>, filter: Filter): Html {
  let thumbnails = 0;
  return html`<ul class="works">
${works.map(work => html`<li>
<a id="work-${work.id}" href="/works/${work.id}${work.listed ? wallQuery(filter) : ""}"><img src="/works/${work.id}/thumbnail.png" alt="" width="${THUMBNAIL_WIDTH}" height="${THUMBNAIL_HEIGHT}"${thumbnails++ < 6 ? "" : html` loading="lazy"`}><span>${nameOf(work)}</span></a>
<p class="note work-state">${listingState(work, statuses.get(work.id))}</p>
${hasReturn(work) ? returnedReason(work) : ""}
${wallMenu(work, filter)}
</li>`)}
</ul>`;
}

/** The approved designer's home (design/copy/studio.md, "設計師的作品"). */
export async function deskPage(
  setting: StudioSetting,
  account: Account | Listed,
  works: readonly Work[],
  problem: WorkProblem | null = null,
  statuses: ReadonlyMap<string, WallStatus> = new Map(),
  state: string | null = null,
): Promise<string> {
  const filter = filterOf(state);
  const byState = groupedBy(works, work => wallState(work, statuses.get(work.id)));
  const visible = filter === "all" ? works : byState.get(filter) ?? [];
  const choices = Object.keys(FILTERS) as Filter[];
  const full = !hasNewPictureForm(works);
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
${full ? "" : html`<details id="work-upload" class="work-upload"${works.length === 0 || problem ? html` open` : ""}><summary>上傳卡面</summary>${await uploadForm(setting, full, true)}</details>`}
</div>
<div id="wall-works">
${works.length || filter !== "all" ? html`<nav class="filters" aria-label="作品狀態">
${choices.map(key => {
    const count = key === "all" ? works.length : byState.get(key)?.length ?? 0;
    return count || key === filter || key === "all" ? html`<a href="${wallAddress(key)}#works"${key === filter ? html` aria-current="page"` : ""}>${FILTERS[key]} <span>${count}</span></a>` : html``;
  })}
</nav>` : ""}
${visible.length ? wallWorks(visible, statuses, filter) : html`<p role="status">${filter === "all" ? "還沒有作品。" : "沒有符合篩選條件的作品。"}</p>`}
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
    return html`<td><button type="button" data-slot="button" class="${CHECK_BUTTONS.jump}" disabled data-jump="${which}" data-block="${block}" aria-label="查看 @${account} 的預覽，${BLOCKS[block]}，對比 ${ratio}">${ratio}</button></td>`;
  })}</tr>`)}
</tbody>
</table>`;
}

function contrastHelp(work: Work): Html {
  const measurements = work.appearanceContrasts;
  const choice = measurements && firstAppearance(measurements);
  if (!measurements || choice == null) return html`<p>${WORK_PROBLEMS.measurement}</p>`;
  return tooFaint(measurements[choice]).length === 0
    ? html`<p><button type="button" data-slot="button" class="${CHECK_BUTTONS.apply}" hidden data-apply="${choice}">套用${appearanceName(choice)}</button></p>`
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

/** The mark belongs to the displayed crop, outside the picture, card and contrast frames. */
export function markedPreview(content: Html, classes: string): Html {
  return html`<div class="marked-preview ${classes}">${content}<span class="preview-band"><span class="preview-mark">預覽</span></span></div>`;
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

/** The lowest contrast of each appearance, as its choice says it. */
const appearanceResults = (work: Work): Record<Appearance, string> =>
  Object.fromEntries(APPEARANCES.map((choice) => [choice, appearanceResult(work, choice)])) as Record<Appearance, string>;

function appearanceResult(work: Work, appearance: typeof APPEARANCES[number]): string {
  const results = work.appearanceContrasts?.[appearance] ?? (appearance === appearanceOf(work) ? work.contrasts : undefined);
  if (!completeCheck(results)) return "尚無結果";
  const minimum = Math.min(...results.map(({ contrast }) => contrast));
  return `最低對比 ${contrastShown(minimum)}:1 · ${minimum >= CONTRAST_LEAST ? "通過" : "未通過"}`;
}

/** The settings form, including the values from an unaccepted save. */
function changePart(work: Work, typed: WorkFields, topics: Topics, publish: boolean): Html {
  const action = publish ? "發布" : "送審";
  return html`<form id="work-editor" method="post" action="/works/${work.id}" autocomplete="off">
<input type="hidden" name="step" value="details">
<input type="hidden" name="appearance" value="${appearanceOf(typed)}">
<input type="hidden" name="revision" value="${work.revision}">
<h2>作品資料</h2>
<label for="name">名稱</label>
<input id="name" name="name" type="text" autocomplete="off" value="${typed.name}" aria-describedby="name-note">
<p class="note" id="name-note">${action}前請填寫作品名稱，最多 ${NAME_MOST} 個字。</p>
<fieldset>
<legend>分類</legend>
<p class="note">這張圖畫的是什麼？${action}前請勾選至少一個分類，可複選。</p>
<div id="work-subjects" tabindex="-1">${subjectBoxes(typed.subjects, topics)}</div>
</fieldset>
<noscript><button type="submit">儲存作品</button></noscript>
</form>`;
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

export function savedSettings(work: Work, topics: Topics, publish = false) {
  return {
    ...savedPreview(work, topics, publish),
    submissionTitle: submissionTitle(work, publish),
  };
}

/** Checks and addresses for the replacement that was committed. */
export function savedPicture(work: Work, topics: Topics) {
  return {
    ...savedPreview(work, topics),
    appearances: appearanceResults(work),
  };
}

/** Keep the submission snapshot intact even when displaying live memberships. */
const submittedPart = (work: Work, topics: Topics, current?: ListedTopics | null): Html => html`<dl>
<dt>${current ? "開放投稿的題材" : "分類"}</dt>
<dd>${current ? current.choices.filter(t => current.selected.includes(t.code)).map(t => t.name).join("、") || "目前沒有符合的題材"
  : work.subjects.map(s => topics?.find(t => t.code === s)?.name ?? s).join("、")}</dd>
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
    : html`<p>${current.by === "unknown" ? UNLISTED + REMOVAL.unknown : REMOVAL[current.reason]}</p>`}
${holdNotice(current, linkFrom)}
</div>`;
}

/** What the page of a work says of its state, above everything else of it; nothing of a draft. */
function statePart(setting: StudioSetting, work: Work, listing?: ListingStatus): Html {
  if (listing?.result === "written") return listingResult(listing, setting);
  if (work.state === "in_review") return html`<p>這件作品正在等待審核。審核期間不能修改；要修改，請先撤回，作品會回到草稿。</p>`;
  if (work.state === "approved") return html`<p role="status">${STATUS_UNAVAILABLE}</p>`;
  return new Html("");
}

/** The editor (`/works/<ID>`), or the read-only view with the author's list. */
export async function workPage(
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
    selfUnlist = false,
    mailFailed = false,
  }: { topics?: Topics; previewAccount?: string | null; designer?: string; wallFilter?: string | null; works?: readonly Work[]; listing?: ListingStatus; proofs?: readonly FaceProof[] | null; statuses?: ReadonlyMap<string, WallStatus>; selfUnlist?: boolean; mailFailed?: boolean } = {},
): Promise<string> {
  if (work.listed) {
    const current = listing?.result === "written" ? listing.current : undefined;
    const state = listing ? current?.state ?? "unknown" : wallState(work, statuses?.get(work.id));
    const editableTopics = selfUnlist ? listedTopics(listing) : null;
    return listedWorkPage(setting, { ...work, listed: work.listed }, {
      selfPublish: selfUnlist,
      canRename: selfUnlist && state === "listed" && listing?.result === "written" && !!listing.rename,
      offering: state === "listed" && listing?.result === "written" ? listing.offering : undefined,
      active: state === "listed", proofs, designer, owner: previewAccount, query: wallQuery(wallFilter),
      returnAddress: wallAddress(wallFilter === state ? wallFilter : null),
      latest: current?.state === "listed" && Date.parse(current.at) !== work.listed.at ? current.at : undefined,
      result: listing?.result === "written" ? listingResult(listing, state === "unlisted" ? setting : undefined) : html``,
      state: listingState(work, state === "unlisted" ? "unlisted" : "unknown"),
      problem: mailFailed ? html`<p role="alert">${MAIL_FAILED}</p>` : problemOf(setting, problem),
      sidebar: await workList(setting, works, null, work.id, statuses),
      preview: await previews(work, `/works/${work.id}`, { switchable: true, live: true, owner: previewAccount }),
      fields: submittedPart(work, topics, editableTopics),
      canEditTopics: !!editableTopics,
    });
  }
  // The original approval remains locked in storage. Only its label in
  // this view uses the recovered receipt, never the desk or quota.
  const recovered = work.state === "approved" && listing?.result === "written" ? listing : undefined;
  const displayed = recovered ? { ...work, listed: { ...recovered.first, at: Date.parse(recovered.first.at) } } : work;
  const editable = mayChange(work);
  const body = await workBench(work, editable, {
    state: listingState(displayed, statuses?.get(work.id)),
    statePart: statePart(setting, work, listing),
    previews: await previews(work, `/works/${work.id}`, { switchable: true, live: editable, owner: previewAccount }),
    returned: hasReturn(work) ? returnedReason(work) : null,
    returnedForContrast: work.reasonRules.some((id) => id === contrastRules.text || id === contrastRules.mark),
    problem: problem === "save_changed" ? html`<p class="problem" role="alert"><a href="/works/${work.id}">${WORK_PROBLEMS.save_changed}</a></p>` : problemOf(setting, problem),
    checks: guidelineChecks(work),
    list: editable ? null : await workList(setting, recovered ? works.map((item) => item.id === work.id ? displayed : item) : works, null, work.id, statuses),
    submitted: editable ? null : submittedPart(work, topics),
    results: appearanceResults(work),
    owner: previewAccount,
  });
  return page(setting, nameOf(work), body, { workspace: true, editor: editable || hasNewPictureForm(works) });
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

/** Only the saved revision is submitted. Editing and consent use separate forms. */
export function submitPage(setting: StudioSetting, work: Work, problem: WorkProblem | null = null, {
  publication = null, owner = null, topics = null, typed,
}: { publication?: PublicationTerms | null; owner?: string | null; topics?: Topics; typed?: WorkFields } = {}): string {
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
${changePart(work, typed ?? work, topics, !!publication)}
</div>
<div class="work-rights">
${publication ? "" : html`<p>作品上架時，作品名稱和署名會公開。上架後，不能再換圖或調整字色和漸層。</p>`}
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
  | { refused: true }): string {
  const path = `/works/${work.id}`;
  const action = path + "/rename" + query;
  const hint = "長度限制 40 個字元，不能換行、使用控制字元或在前後加空白。";
  return page(setting, "修改作品名稱", html`
${"refused" in state ? html`<p class="problem" role="alert">請回到作品頁確認目前的名稱和上架狀態。</p>`
    : html`<p>改名後，舊名稱仍會留在公開的上架紀錄裡，任何人都查得到。</p>
<form method="post" action="${action}">
<input type="hidden" name="version" value="${state.version}">
<label for="new-name">作品名稱</label>
<input id="new-name" type="text" name="name" value="${state.invalid ?? state.name}" required aria-describedby="name-hint"${state.invalid !== undefined ? html` aria-invalid="true" autofocus` : ""}>
<p id="name-hint"${state.invalid !== undefined ? html` class="problem" role="alert"` : html` class="note"`}>${hint}</p>
<button type="submit">確認改名</button>
</form>`}
<p><a href="${path}${query}#rename">查看作品</a></p>`);
}

export function publicationPage(setting: StudioSetting, work: Work, result: "failed" | "unavailable" | "unavailable_not_mailed" | "refused" | "refused_picture" | "not_mailed", query?: string): string {
  const path = `/works/${work.id}`;
  const backToForm = result === "refused" && query === undefined;
  const unavailable = result === "unavailable" || result === "unavailable_not_mailed";
  const message = result === "failed" ? "這次沒有完成，請重新整理後再試。"
    : unavailable ? STATUS_UNAVAILABLE
    : result === "not_mailed" ? MAIL_FAILED
    : result === "refused_picture" ? "這張圖片已經用在其他卡面上（已下架的也算），不能發布成新卡面。如果是你用這個帳號上架過的作品，請到作品管理找原作品。"
    : "作品未通過檢查。請核對作品資料和分類，再重新確認授權。";
  return page(setting, nameOf(work), html`<div class="account-flow">
<p role="alert">${message}</p>
${result === "unavailable_not_mailed" ? html`<p role="alert">${MAIL_FAILED}</p>` : ""}
${unavailable ? "" : html`<p><a${result === "failed" ? html` data-reload-work` : ""} href="${path}${backToForm ? "/submit" : query ?? ""}">${backToForm ? "回到作品資料" : "查看作品"}</a></p>`}
<p><a href="/#work-${work.id}">回到作品管理</a></p>
</div>`, { editor: result === "failed" });
}
