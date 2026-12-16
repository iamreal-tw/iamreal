// The pages of a designer's works (#769, #770): the designer's own page once
// the account is approved, the page of one work, and the page that submits
// it. Their words are design/copy/studio.md's ("核准之後", "一件作品", "送審",
// "作品的錯誤訊息"), line for line (test/copy.test.ts).
import { createElement } from "react";
import contract from "../../design/face-contract.json" with { type: "json" };
import { CHECK_ACCOUNTS, CONTRAST_LEAST, WORD_BLOCKS, contrastShown, leastOf, tooFaint } from "../../worker/src/face-check.ts";
import { SHADE_LEVELS } from "../../worker/src/face-shade.ts";
import { FACE_HEIGHT, FACE_WIDTH, NAME_MOST } from "../../worker/src/face-list.ts";
import { BLOCKS, contrastSummary } from "./contrast.ts";
import { Html, html } from "../../worker/src/pages/html.ts";
import { fromReact } from "../../worker/src/pages/react.ts";
import type { PngRefusal } from "../../worker/src/png-read.ts";
import type { FaceProof, ListedTopics, ListingStatus } from "../../worker/src/studio-listing.ts";
import { BANNED, banNotice } from "./hold-notice.ts";
import { GUIDELINE_RULES } from "./guidelines.ts";
import { GUIDELINES_LINK, WORK_GUIDELINES_DRAWER, page } from "./pages.ts";
import { minuteOf } from "./review/pages.ts";
import { previewFrames } from "./picture.ts";
import { SOURCE_IMAGE_COPY } from "./source-image-script.ts";
import { type StudioSetting, facePageAddress } from "./setting.ts";
import { listedWorkPage } from "./listed-work-page.ts";
import { Withdraw } from "./controls.tsx";
import { CHECK_BUTTONS, MAX_MIB, UploadForm, appearanceName, nameOf, previews, workBench } from "./work-editor.tsx";
import { subjectBoxes, TOPIC_MESSAGES } from "./subject-boxes.ts";
import { APPEARANCES, CURATION_DIRECTION, type Appearance, appearanceOf, completeCheck, firstAppearance, type Missing, allowedSubjects, listedTopics, type Topics, UPLOADS_PER_DAY, type UploadRefusal, WORKS_MOST, type Work, mayChange, missingOf } from "./work.ts";

export const CONFIRM_RIGHTS = "我確認有權投稿和授權這件作品";
export const AGREE_TO_TERMS = "我已閱讀並同意卡面投稿及授權條款";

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
export function problemOf(setting: StudioSetting, problem: WorkProblem | null): Html {
  if (problem === null) return new Html("");
  const [before = "", after] = WORK_PROBLEMS[problem].split("隱私權說明");
  const rules = pictureRefusalRules[problem] ?? [];
  return html`<p class="problem" role="alert"${rules.length === 0 ? "" : html` data-guideline-rules="${rules.join(" ")}"`}>${before}${after === undefined ? "" : html`<a href="https://${setting.site}/privacy">隱私權說明</a>${after}`}</p>`;
}

/** A day as the pages write it: Taiwan's (UTC+8, no summer time). */
const dayOf = (time: number): string => new Date(time + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);

export const submissionTitle = (work: Work, publish: boolean): string => `${publish ? "發布" : "送審"}：${nameOf(work)}`;

/** What the list of works says of one: its state, and of one that is not submitted yet whether its words can be read. */
const stateOf = (work: Work): string => {
  if (work.state === "publishing") return STATUS_UNAVAILABLE;
  if (work.state === "in_review") return "送審中";
  if (work.state === "returned") return "被退回";
  if (work.listed !== null) return `${dayOf(work.listed.at)} 上架`;
  if (work.state === "approved") return STATUS_UNAVAILABLE;
  if (!completeCheck(work.contrasts)) return "草稿";
  return tooFaint(work.contrasts).length === 0 ? "草稿，字和記號都清楚" : "草稿，有字或記號不清楚";
};

const UNLISTED = "這件作品已下架。";
const MAIL_FAILED = "上架結果已確認，但通知信寄送失敗。";
const STATUS_UNAVAILABLE = "暫時無法確認這件作品的狀態，請稍後再試。";
const AWAITING_LISTING = "已通過審核，待上架";
const formerlyListed = (at: number): string => `曾於 ${dayOf(at)} 上架。`;

export type WallStatus = "approved" | "listed" | "unlisted" | "unknown" | "banned";

export function listingState(work: Work, current: WallStatus | undefined): string {
  if (current === "approved") return AWAITING_LISTING;
  if (current === undefined) return stateOf(work);
  if (current === "listed") return work.listed ? stateOf(work) : "目前上架中。";
  const message = current === "banned" ? BANNED : current === "unlisted" ? UNLISTED : STATUS_UNAVAILABLE;
  return work.listed ? `${message} ${formerlyListed(work.listed.at)}` : message;
}


export const PHONE_NOTE = html`<p class="phone-only">請用電腦上傳和編輯</p>`;

export const hasReturn = (work: Work): boolean => work.state === "returned" ||
  (work.state === "draft" && (work.reason !== null || work.reasonRules.length > 0));

const curationReason = "這件作品不符合島民證明目前的策展方向。";
const citedRules = (work: Work) => GUIDELINE_RULES.filter(({ id }) => work.reasonRules.includes(id));
const ruleReason = ({ number, title }: (typeof GUIDELINE_RULES)[number]) => `不符合規範第 ${number} 條：${title}`;

/** One short reason on the wall. The canvas keeps the complete reason and links. */
export function shortReturnReason(work: Work): Html {
  const [rule] = citedRules(work);
  const [reason, nextLine] = work.reason?.split("\n", 2) ?? [];
  if (reason) {
    const characters = [...reason];
    const shortened = characters.length > 80 || nextLine !== undefined;
    return html`<p class="reason">${shortened ? characters.slice(0, 80).join("") + "…" : reason}</p>`;
  }
  if (rule) return html`<p class="reason"><a href="/guidelines#${rule.id}">${ruleReason(rule)}</a></p>`;
  return work.reasonRules.includes(CURATION_DIRECTION) ? html`<p class="reason">${curationReason}</p>` : html``;
}

/** Show the curation reason and citations to rules still in the guidelines. */
export function returnedReason(work: Work): Html {
  return html`${citedRules(work).map(rule => html`<p class="reason"><a href="/guidelines#${rule.id}">${ruleReason(rule)}</a></p>`)}
${work.reasonRules.includes(CURATION_DIRECTION) ? html`<p class="reason">${curationReason}</p>` : ""}
${work.reason === null ? "" : html`<p class="reason">${work.reason}</p>`}`;
}

/** The form that uploads a work (work-editor.tsx), as a piece of a page. */
const uploadForm = (setting: StudioSetting, full: boolean, batch = false): Promise<Html> =>
  fromReact(createElement(UploadForm, { full, batch, fullProblem: batch ? problemOf(setting, "studio_full") : undefined }));

/** The compact list in the editor. */
async function workList(setting: StudioSetting, works: readonly Work[], problem: WorkProblem | null, selected: string, statuses: ReadonlyMap<string, WallStatus> = new Map()): Promise<Html> {
  const wasListed = (work: Work) => work.state === "listed" ||
    ["listed", "unlisted", "banned"].some(state => statuses.get(work.id) === state);
  const [listed, others] = [works.filter(wasListed), works.filter(work => !wasListed(work))];
  const full = !hasNewPictureForm(works);
  const withdraws = new Map(await Promise.all(works.filter((w) => w.state === "in_review" && w.id !== selected)
    .map(async (w) => [w.id, await fromReact(createElement(Withdraw, { work: w }))] as const)));
  const list = (these: readonly Work[]): Html => html`<ul class="works">
${these.map((w) => html`<li><a href="/works/${w.id}"${new Html(w.id === selected ? ' aria-current="page"' : "")}><img src="/works/${w.id}/thumbnail.png" alt="" width="180" height="114" loading="lazy"><span>${nameOf(w)}</span></a>
<p class="note work-state">${listingState(w, statuses.get(w.id))}</p>
${withdraws.get(w.id) ?? new Html("")}</li>`)}
</ul>`;
  const uploadProblem = problemOf(setting, full ? "works" : problem);
  const library = html`
<section id="works">
<h2>你的作品</h2>
${works.some((work) => work.id === selected && work.state === "approved") ? "" : html`<p>還沒上架的作品：${notYetListedCount(works)} 件，最多 ${WORKS_MOST} 件。</p>`}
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

export const FILTERS = {
  all: "全部", draft: "草稿", in_review: "送審中", returned: "被退回", approved: AWAITING_LISTING,
  listed: "已上架的作品", unlisted: "已下架的作品",
};
export type Filter = keyof typeof FILTERS;

export function filterOf(value: string | null): Filter {
  return value && Object.hasOwn(FILTERS, value) ? value as Filter : "all";
}

export function wallQuery(value: string | null): string {
  const state = filterOf(value);
  return state === "all" ? "" : `?state=${state}`;
}

export const wallAddress = (value: string | null): string => "/" + wallQuery(value);

export function wallState(work: Work, status: WallStatus | undefined): Filter | "unknown" {
  if (work.state === "publishing") return "unknown";
  return status === "banned" ? "unlisted" : status ?? (work.state === "listed" || work.state === "approved" ? "unknown" : work.state);
}

export const notYetListedCount = (works: readonly Work[]): number => works.filter(work => work.state !== "listed").length;

export const hasNewPictureForm = (works: readonly Work[]): boolean => notYetListedCount(works) < WORKS_MOST;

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

const faintSummary = (count: number): string => `有 ${count} 處對比未達 ${CONTRAST_LEAST}:1。`;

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
<summary>${faintSummary(faint.length)}</summary>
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
  const measured = automaticRules.filter(({ check }) => check.passed !== undefined);
  const passed = measured.filter(({ check }) => check.passed).length;
  const summary = `${passed} 項自動檢查通過，共 ${measured.length} 項`;
  const details = ({ passed, value }: (typeof automaticRules)[number]["check"]): Html =>
    html`${passed === undefined ? "" : html`<strong>${passed ? "通過" : "未通過"}</strong> · `}${value}`;
  if (work.state === "in_review") {
    const faint = tooFaint(contrasts);
    return html`${faint.length === 0 ? "" : html`<p class="problem" role="alert">${faintSummary(faint.length)}</p>`}
<details class="submission-checks">
<summary>${summary}</summary>
<dl>
${automaticRules.map(({ title, check }) => html`<div>
<dt>${title}</dt>
<dd>${details(check)}</dd>
</div>`)}
</dl>
</details>`;
  }
  const manualRules = GUIDELINE_RULES.filter(({ type }) => type === "manual");
  const ruleLink = ({ id, number, title }: (typeof GUIDELINE_RULES)[number]): Html =>
    html`<a href="/guidelines#${id}">${number}. ${title}</a>`;
  return html`<p class="check-total">${summary}</p>
<ol class="work-rules" id="work-automatic-rules">
${automaticRules.map((rule) => {
    const { id, check } = rule;
    return html`<li>${ruleLink(rule)}
<p class="note"${id === contrastRules.text || id === contrastRules.mark ? html` data-measured-contrast` : ""}>${details(check)}</p></li>`;
  })}
</ol>
${checked(work, true)}
<h3 id="work-manual-heading">送審後由人審查</h3>
<ol class="work-rules" id="work-manual-rules" aria-labelledby="work-manual-heading">
${manualRules.map((rule) => html`<li>${ruleLink(rule)}</li>`)}
</ol>`;
}


/** What is to be done before a work can be submitted, as its page says it. */
const MISSING: Readonly<Record<Missing, string>> = { name: "填寫名稱", subjects: "勾選至少一個分類", contrast: "回到畫布調整字色或漸層，或換一張圖，讓字和記號都清楚" };

export function submissionControls(work: Work, topics: Topics, unsaved = false, publish = false) {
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
  return contrastSummary(results);
}

function savedPreview(work: Work, topics: Topics, publish = false) {
  const { canSubmit, note } = submissionControls(work, topics, false, publish);
  return {
    revision: work.revision,
    pictureVersion: work.pictureVersion,
    appearance: appearanceOf(work),
    crop: work.crop ?? "",
    state: stateOf(work),
    contrast: guidelineChecks(work).text,
    frames: {
      short: previewFrames(work.contrasts, CHECK_ACCOUNTS[0]).map((frame) => frame.text).join(""),
      long: previewFrames(work.contrasts, CHECK_ACCOUNTS[1]).map((frame) => frame.text).join(""),
    },
    appearances: appearanceResults(work),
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
  return savedPreview(work, topics);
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

/** Show the original operation separately from what is true now. The notice of a ban, with its reason, is the designer's: `reviewer` reads only that the work is banned. */
export function listingResult(status: ListingStatus, linkFrom?: Pick<StudioSetting, "site">, reviewer = false): Html {
  if (status.result !== "written") return html`<p role="status">${INCOMPLETE[status.result]}</p>`;
  const { first, current } = status;
  const time = minuteOf(Date.parse(first.at));
  return html`<div role="status">
<p class="note">首次上架：<time datetime="${first.at}">${time}</time></p>
${current.state === "listed" ? html`<p>目前上架中。${linkFrom ? html` <a href="${facePageAddress(linkFrom, first.code)}">查看公開卡面</a>` : ""}</p>`
    : current.state === "banned" ? reviewer ? html`<p>${BANNED}</p>` : banNotice(current, linkFrom)
    : html`<p>${current.by === "unknown" ? UNLISTED + REMOVAL.unknown : REMOVAL[current.reason]}</p>`}
</div>`;
}

/** What the page of a work says of its state, above everything else of it; nothing of a draft. */
function statePart(setting: StudioSetting, work: Work, listing?: ListingStatus): Html {
  if (work.state === "approved") return listing?.result === "not_written"
    ? listingResult(listing, setting) : html`<p role="status">${STATUS_UNAVAILABLE}</p>`;
  return new Html("");
}

const submissionDate = (submitted: number): Html =>
  html`<time datetime="${new Date(submitted).toISOString()}">${dayOf(submitted)}</time>`;

async function inReviewPanel(work: Work, topics: Topics, designer: string | null, state: string): Promise<Html> {
  return html`<section class="submission-panel" aria-labelledby="current-work-state">
<div class="submission-progress">
<h2 id="current-work-state">${state}</h2>
${work.submitted === null ? "" : html`<p class="note">送審日期 ${submissionDate(work.submitted)}</p>`}
</div>
<div class="submission-metadata">
${submittedPart(work, topics)}
${designer ? html`<dl><dt>設計師</dt><dd>@${designer}</dd></dl>` : ""}
</div>
<p>這件作品正在等待審核。審核期間不能修改；要修改，請先撤回，作品會回到草稿。</p>
${await fromReact(createElement(Withdraw, { work, showDeleteHelp: false }))}
${guidelineChecks(work)}
</section>`;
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
  const listed = work.listed ?? (listing?.result === "written" ? { ...listing.first, at: Date.parse(listing.first.at) } : null);
  if (listed) {
    const current = listing?.result === "written" ? listing.current : undefined;
    const state = listing ? current?.state ?? "unknown" : wallState(work, statuses?.get(work.id));
    const editableTopics = selfUnlist ? listedTopics(listing) : null;
    return listedWorkPage(setting, { ...work, listed }, {
      offering: work.listed && state === "listed" && listing?.result === "written" ? listing.offering : undefined,
      active: state === "listed", kept: work.listed !== null, proofs, designer, owner: previewAccount, query: wallQuery(wallFilter),
      returnAddress: wallAddress(wallFilter === state ? wallFilter : null),
      latest: current?.state === "listed" && Date.parse(current.at) !== listed.at ? current.at : undefined,
      result: listing?.result === "written" ? listingResult(listing, state === "unlisted" || state === "banned" ? setting : undefined) : html``,
      state: listingState(work, state === "unlisted" || state === "banned" ? state : "unknown"),
      problem: mailFailed ? html`<p role="alert">${MAIL_FAILED}</p>` : problemOf(setting, problem),
      sidebar: await workList(setting, works, null, work.id, statuses),
      preview: await previews(work, `/works/${work.id}`, { switchable: true, live: true, owner: previewAccount }),
      fields: submittedPart(work, topics, editableTopics),
      canEditTopics: !!editableTopics,
    });
  }
  const editable = mayChange(work);
  const state = listingState(work, statuses?.get(work.id) ?? (listing?.result === "not_written" ? "approved" : undefined));
  const body = await workBench(work, editable, {
    state,
    statePart: statePart(setting, work, listing),
    previews: await previews(work, `/works/${work.id}`, { switchable: true, live: editable, owner: previewAccount }),
    returned: hasReturn(work) ? returnedReason(work) : null,
    returnedForContrast: work.reasonRules.some((id) => id === contrastRules.text || id === contrastRules.mark),
    problem: problem === "save_changed" ? html`<p class="problem" role="alert"><a href="/works/${work.id}">${WORK_PROBLEMS.save_changed}</a></p>` : problemOf(setting, problem),
    checks: work.state === "in_review" ? html`` : guidelineChecks(work),
    list: editable ? null : await workList(setting, works, null, work.id, statuses),
    submitted: editable ? null : work.state === "in_review" ? await inReviewPanel(work, topics, previewAccount, state) : html`${submittedPart(work, topics)}
      <dl>
      ${previewAccount ? html`<dt>設計師</dt><dd>@${previewAccount}</dd>` : ""}
      ${work.submitted === null ? "" : html`<dt>送審日期</dt><dd>${submissionDate(work.submitted)}</dd>`}
      </dl>`,
    results: appearanceResults(work),
    owner: previewAccount,
    words: { failed: WORK_PROBLEMS.save_failed, changed: WORK_PROBLEMS.save_changed },
  });
  return page(setting, nameOf(work), html`${body}${WORK_GUIDELINES_DRAWER}`, { workspace: true, editor: true });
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
