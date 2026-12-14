// The admin's pages of faces (README.md, "卡面的清單"; #687, 定了的, 6;
// #935): the list, the form that lists a face, the page that asks before one
// is unlisted, and the one that asks which categories a face that is in none
// is listed again into (#936). The settings beside the list are arrange-page.ts. The
// maintainers' pages (the takedown form follows design/copy/admin.md).
//
// Nothing here changes a listed face's picture, name or credit: there is no
// form for it, and no route (routes.ts). A face's name and credit are a
// maintainer's words, or a designer's by the designers' back end (#764):
// each is put in with `html`, which escapes it, and a credit's link is an
// https address (face-list.ts, `wrongField`). A picture is an <img> of the
// admin's own address for it (index.ts), which answers what the Worker drew
// itself, as `image/png`: the copy made when the face was listed, or the
// thumbnail drawn from it.
import { BASIS_LIMIT, type Decision, type FaceHistory, type RemovalActor, held, isSubmission, isViolation, restrictionOf } from "../face-hold.ts";
import contract from "../../../design/face-contract.json" with { type: "json" };
import { visibleText } from "../visible-text.ts";
import { checkWords, CONTRAST_LEAST, type BlockContrast, contrastShown, tooFaint } from "../face-check.ts";
import { CREDIT_MOST, FACES_KEY, FACE_HEIGHT, FACE_MOST_BYTES, FACE_WIDTH, type Face, type FaceFields, type FacesNow, type Licence, type ListRefusal, NAME_MOST, OFFICIAL_CATEGORY, UNLIST_REASONS, type UnlistReason, mayBeIn } from "../face-list.ts";
import type { AdminFaces } from "../studio-topics.ts";
import { OFFICIAL } from "../generated-id.ts";
import { MAX_FACE_ID_LENGTH } from "iamreal-protocol/face-id.ts";
import { type Html, html } from "../pages/html.ts";
import { DEFAULT_SHADE, SHADE_LEVELS, SHADE_ORDER, isShade } from "../face-shade.ts";
import { proofCard, pictureFaceOf, shadeUnderWords } from "../pages/proof-card.ts";
import type { WordBlock } from "../pages/card-image.ts";
import { type Frame, layout } from "./frame.tsx";
import { taiwanTimeWithZone } from "./time.ts";

/** What each licence is called. */
const LICENCE_NAMES: Readonly<Record<Licence, string>> = { repository: "程式庫的授權", "face-terms": "給設計師的條款", "iamreal-only": "只供島民證明使用" };

/** Takedown form and status (design/copy/admin.md). */
const UNLIST_REASON_NAMES: Readonly<Record<UnlistReason, string>> = {
  designer_request: "設計師要求",
  curation: "策展",
  technical: "技術問題暫停",
  account_control: "帳號控制權有疑慮",
  copyright: "侵權",
  legal: "法律要求",
  other_content: "其他內容問題",
};
export const AUTHORIZATION_REQUIRED = "投稿卡面須由設計師逐件重新授權，不能直接重新上架。";
export const UNLIST_REASON_REQUIRED = "請選一個下架原因。";
export const PICTURE_NOT_MOVED = "圖檔暫時無法移動。請稍後回到卡面清單確認上架狀態。";
export const FACE_WORKSPACE_ASSETS = html`<link rel="stylesheet" href="/admin/faces/app.css"><script defer src="/admin/faces/app.js"></script>`;
export const LISTING_COPY = {
  check: "檢查並預覽",
  checking: "正在檢查卡面…",
  checkFailed: "暫時無法檢查卡面。請再試一次。",
  confirm: "確認上架",
  publishing: "正在上架…",
  edit: "返回修改",
  cancel: "取消，回卡面",
  changed: "卡面資料已變更，請重新檢查。",
  uncertain: "尚未確認是否上架。請先查詢這個代號。",
  recheck: "查詢上架結果",
  checkedListed: "卡面清單已有這個代號。",
  checkedAbsent: "卡面清單目前沒有這個代號。",
  checkedPartial: "公開清單已有這個代號，後台尚未確認。",
  resend: "重送同一份資料",
  scriptRequired: "請啟用 JavaScript，再檢查卡面。",
  missingPicture: "沒有選圖檔。",
  relistPicture: "暫時無法恢復卡面圖檔。請回卡面清單確認上架狀態。",
  relistHistory: "無法核對原上架紀錄，這張卡面沒有重新上架。",
};

/** What each block of the card's words is called. */
const BLOCK_NAMES: Readonly<Record<WordBlock, string>> = { mark: "左上角的記號", name: "「島民證明」", ordinal: "第幾張", signed: "簽署的日期", say: "那一句話", account: "帳號名稱" };

/** What is said of a designer's face and the category of the faces this project provides (face-list.ts, OFFICIAL_CATEGORY). */
export const OFFICIAL_ONLY = `代號 ${OFFICIAL_CATEGORY} 的分類只放島民證明提供的卡面，設計師的卡面放不進去。`;

/** Why a face was not listed, as the page says it: which check it was. */
export function listProblem(why: ListRefusal, contrasts?: readonly BlockContrast[]): string {
  if (why === "contrast" && contrasts !== undefined) {
    const faint = tooFaint(contrasts).map((c) => `${BLOCK_NAMES[c.block]} ${contrastShown(c.contrast)}（用 @${c.account} 量）`);
    return `字和後面的圖對比不到 ${CONTRAST_LEAST}:1：${faint.join("、")}。換字的顏色、加漸層，或換一張圖。`;
  }
  const problems: Readonly<Record<ListRefusal, string>> = {
    code: `代號只能是小寫英文、數字和連字號，1 到 ${MAX_FACE_ID_LENGTH} 個字元，頭尾不能是連字號；island 留給程式畫的那一張。留空時，伺服器會在檢查時產生代號。`,
    code_taken: "這個代號已經有卡面用了（下架的也算）。",
    name: `名稱要填，最多 ${NAME_MOST} 個字，不能換行。`,
    credit: `署名要填，最多 ${CREDIT_MOST} 個字，不能換行。`,
    credit_url: "署名的連結要是 https:// 開頭的網址，或留空。",
    ink: "沒有選字的顏色。",
    shade: "沒有選加不加漸層。",
    licence: "沒有選授權。",
    designer: "沒有設計師編號，或格式不對。",
    series: "沒有這個系列，或它不是島民證明提供的系列。",
    categories: "至少要勾一個分類；勾的分類要是清單上有的。",
    official_only: OFFICIAL_ONLY,
    picture_taken: "這個圖檔已經有別的卡面用了（下架的也算）。",
    too_large: `圖檔超過 ${FACE_MOST_BYTES / 1024 / 1024} MB。`,
    not_png: "圖檔不是 PNG。",
    size: `圖要是 ${FACE_WIDTH} × ${FACE_HEIGHT} 像素。`,
    format: `PNG 要是 ${contract.submission.png.bitDepth} 位元的 RGB 或 RGBA，不交錯（non-interlaced）。`,
    transparent: "圖有透明的像素；卡面要鋪滿整張卡。",
    damaged: "圖檔讀不出來，可能壞了。",
    contrast: "無法取得完整的對比結果。請重新整理頁面。",
    not_written: "儲存桶寫不進去，沒有上架。請再試一次。",
  };
  return problems[why];
}

/** Who made a face or has a series, as the page says it: 島民證明提供 for `official`, which is no designer, or a designer number. */
export const designerLabel = (designer: string): Html | string => (designer === OFFICIAL ? "島民證明提供" : html`設計師編號 <code>${designer}</code>`);

/** The picture of a face of the list, small. */
export const thumbnail = (face: Face): Html => html`<img src="/admin/faces/${face.code}/thumbnail" alt="" width="240" height="151" loading="lazy">`;

/** The categories a maintainer may put a face of `designer`'s into, as boxes to tick; `ticked` are those that are. */
const categoryBoxes = (now: FacesNow, designer: string | null, ticked: readonly string[]): Html => {
  const may = now.categories.filter((c) => mayBeIn(c.code, designer));
  return html`<fieldset><legend>分類（至少一個）</legend>${may.length === 0 ? html`<p class="none">目前沒有可加入的分類。請先到「<a href="/admin/face-settings">分類和排列</a>」新增分類。</p>` : may.map((c) => html`<label class="check"><input type="checkbox" name="category" value="${c.code}"${ticked.includes(c.code) ? html` checked` : html``}> ${c.name}</label>`)}</fieldset>`;
};

/** Why a face was not listed again, as the page says it. */
export const RELIST_PROBLEMS: Readonly<Record<"no_category" | "unknown_category" | "official_only", string>> = {
  no_category: "這張卡面不屬於任何分類，要先選至少一個才能重新上架。",
  unknown_category: "找不到選取的分類。請重新選擇。",
  official_only: OFFICIAL_ONLY,
};

interface Removal {
  readonly reason: UnlistReason | null;
  readonly actor: RemovalActor;
  readonly decision?: Decision;
}

const UNCONFIRMED = "卡面異動的結果尚未確認，請稍後再查。";
export function unconfirmedFacePage(frame: Frame, back: string): Promise<string> {
  return layout("卡面", frame, html`<h1>卡面</h1>
<p role="status">${UNCONFIRMED}</p>
<p><a class="back" href="${back}">回卡面</a></p>`);
}

const HOLD = "限制重新上架";
const RELEASE = "解除限制";
const NO_RELIST = "解除限制不會自動恢復授權或上架。";

function decisionSummary(decision?: Decision): Html {
  if (!decision) return html``;
  const restriction = restrictionOf(decision);
  return html`${restriction === "released" ? html`<p>已解除限制</p>` : restriction ? html`<p><strong>${HOLD}</strong> · ${UNLIST_REASON_NAMES[restriction]}</p>` : ""}
<p class="due">處理依據：${visibleText(decision.basis)}</p>`;
}

function removalReason(removal?: Removal): string | null {
  if (removal?.actor === "designer") return "設計師自行下架";
  return removal?.reason ? UNLIST_REASON_NAMES[removal.reason] : null;
}

function faceAction(face: Face, removal?: Removal): Html {
  const path = `/admin/faces/${face.code}`;
  if (face.unlistedAt === null) return html`<p><a class="press" href="${path}/unlist">下架</a></p>`;
  const reason = removal?.actor ? removalReason(removal) : null;
  if (isSubmission(face)) return html`<p>下架原因：${reason ?? "下架者不明"}</p>
${decisionSummary(removal?.decision)}
<p>${AUTHORIZATION_REQUIRED}</p>
<p><a class="press" href="${path}/unlist">${held(removal?.decision) ? RELEASE : HOLD}</a></p>`;
  return html`${removal?.reason ? html`<p>下架原因：${UNLIST_REASON_NAMES[removal.reason]}</p>` : ""}
<p><a class="press" href="${path}/relist">重新上架</a></p>`;
}

type Grid = AdminFaces & { pending: readonly string[]; reasons: Record<string, Removal> };

/** A missing entry is zero only after the proof log has caught up. */
export function chosenCount(uses: Record<string, number> | null, code: string): number | null {
  return uses === null ? null : Object.hasOwn(uses, code) ? uses[code]! : 0;
}

export function historyOf(records: FaceHistory) {
  return {
    listings: records.listings.map(({ time, action, removal }) => {
      const date = taiwanTimeWithZone(time);
      if (action === "list") return `${date} 上架`;
      const reason = removalReason(removal);
      return reason ? `${date} 下架 · ${reason}` : `${date} 下架`;
    }),
    decisions: records.decisions.map(({ time, reason, basis }) =>
      `${taiwanTimeWithZone(time)} ${reason ? UNLIST_REASON_NAMES[reason] : RELEASE} · 處理依據：${visibleText(basis)}`),
  };
}

export interface GridFace {
  code: string;
  name: string;
  credit: string;
  designer: string | null;
  categories: { code: string; name: string }[];
  status: "listed" | "unlisted" | "restricted" | "unknown";
  count: number | null;
  isDefault: boolean;
}

/** An inert template keeps the full picture off the network until the
 * maintainer opens it. The server owns the card layout and action forms. */
function faceItem(face: Face, count: number | null, now: Grid, activeDefault: string | null): Html {
  const removal = Object.hasOwn(now.reasons, face.code) ? now.reasons[face.code] : undefined;
  const inSeries = now.series.find((s) => s.code === face.series);
  const designer = face.designer === null ? "未記錄設計師編號" : designerLabel(face.designer);
  const categories = now.categories.filter(c => c.faces.includes(face.code)).map(c => ({ code: c.code, name: visibleText(c.name) }));
  const pending = now.pending.includes(face.code);
  const listed = face.unlistedAt === null;
  const restricted = !listed && held(removal?.decision);
  const summary: GridFace = {
    code: face.code, name: visibleText(face.name), credit: visibleText(face.credit), designer: face.designer, categories, count,
    status: pending ? "unknown" : listed ? "listed" : restricted ? "restricted" : "unlisted",
    isDefault: face.code === activeDefault,
  };
  const credit = face.creditUrl === "" ? html`${summary.credit}` : html`<a href="${face.creditUrl}" rel="noreferrer">${summary.credit}</a>`;
  const picturePath = `/admin/faces/${face.code}/picture`;
  return html`<template data-face="${JSON.stringify(summary)}">
<p><strong>${summary.name}</strong> <code>${face.code}</code> ${pending ? "" : listed ? html`<span class="state">上架中</span>` : html`<span class="state state-new">已下架</span>`}${summary.isDefault ? html` <span class="state state-done">預設</span>` : html``}</p>
${pending ? html`<p role="status">尚未確認上次操作的結果。請稍後再查。</p>` : ""}
<div class="preview">${proofCard(checkWords("alice"), { face: pictureFaceOf(face), picturePath })}</div>
<p class="sample">範例島民編號 7K2Q9FM4XD 開頭</p>
<p>繪：${credit}</p>
<p>${designer}${inSeries === undefined ? html`` : html` · 系列「${visibleText(inSeries.name)}」`}</p>
<p>${categories.length === 0 ? "不屬於任何分類" : `分類：${categories.map(c => c.name).join("、")}`}</p>
<p>授權：${LICENCE_NAMES[face.licence]}</p>
<p class="usage">${count === null ? "目前無法讀取選用數。" : `有 ${count} 張島民證明選用這張卡面。`}</p>
<p class="due">選用數只計入目前有帳號的島民證明。島民證明自動顯示預設卡面時，不計入預設卡面的選用數。</p>
${pending || listed ? "" : now.defaultFace && now.pending.includes(now.defaultFace) ? html`<p>暫時無法確認卡面狀態。</p>` : html`<p>這張卡面已下架，選用它的島民證明會改為顯示${activeDefault ? "" : "程式繪製的"}預設卡面。</p>`}
${restricted && !pending ? html`<p>這張卡面目前無法重新上架。</p>` : ""}
${pending ? "" : faceAction(face, removal)}
<details><summary>技術資料</summary>
<p>${face.ink === "light" ? "白色的字" : "墨色的字"} · ${shadeUnderWords(face) !== "none" ? "加漸層" : "不加漸層"}</p>
<code>faces/${face.sha256}.png</code></details>
</template>`;
}

export function facesPage(frame: Frame, now: Grid | null, uses: Record<string, number> | null): Promise<string> {
  const listed = now?.faces.filter(f => f.unlistedAt === null) ?? [];
  const activeDefault = listed.find(f => f.code === now?.defaultFace && !now.pending.includes(f.code))?.code ?? null;
  return layout("卡面", frame, html`<section id="catalog">
<div class="catalog-title"><h1>卡面</h1><a class="press" href="/admin/faces/list">上架一張卡面</a></div>
<p class="due">${now && !now.pending.length ? `上架中 ${listed.length} 張，下架 ${now.faces.length - listed.length} 張。` : ""}每次上下架都會記在資料網域的 <code>${FACES_KEY}</code>，任何人都看得到。</p>
${now ? html`<div id="face-grid"><p>讀取中…</p></div>
${now.faces.map(f => faceItem(f, chosenCount(uses, f.code), now, activeDefault))}` : html`<p role="alert">暫時無法確認卡面狀態。</p><button>重新載入</button>`}
</section>`, FACE_WORKSPACE_ASSETS);
}

/** What the form that lists a face is filled in with: each field as it was typed, "" for a choice that was not made. */
export interface FaceForm {
  readonly code: string;
  readonly name: string;
  readonly credit: string;
  readonly creditUrl: string;
  readonly ink: string;
  readonly shade: string;
  readonly licence: string;
  readonly series: string;
  readonly categories: readonly string[];
}

/** The form as it opens: the standard shade and the licence of a face this project provides (#943). */
const NEW_FACE: FaceForm = { code: "", name: "", credit: "", creditUrl: "", ink: "", shade: DEFAULT_SHADE, licence: "iamreal-only" satisfies Licence, series: "", categories: [] };

export function officialPreview(face: FaceFields & { sha256: string }, now: FacesNow, categories: readonly string[]): string {
  const series = now.series.find(s => s.code === face.series);
  const names = now.categories.filter(c => categories.includes(c.code)).map(c => visibleText(c.name)).join("、");
  return html`<h2 tabindex="-1">${LISTING_COPY.confirm}</h2>
<div class="preview">${proofCard(checkWords("alice"), { face: pictureFaceOf(face), picturePath: "about:blank" })}</div>
<p class="due">範例島民編號 7K2Q9FM4XD 開頭</p>
<h3>上架後不能改</h3>
<p>${visibleText(face.name)} <code>${face.code}</code> · ${designerLabel(OFFICIAL)}</p>
<p>繪：${visibleText(face.credit)}${face.creditUrl ? html` · ${face.creditUrl}` : ""}</p>
<p>${series ? html`系列「${visibleText(series.name)}」` : "不屬於任何系列"}</p>
<p>授權：${LICENCE_NAMES[face.licence]}</p>
<p>${face.ink === "light" ? "白色的字" : "墨色的字"} · 字後面的漸層（只在字色為白色時套用）：${SHADE_LEVELS[face.shade].label}</p>
<p>圖檔：<span data-picture-name></span></p>
<h3>上架後還能改</h3>
<p>分類：${names}</p>`.text;
}

// The official face form (design/copy/faces.md, 字後面的漸層).

/**
 * The form that lists a face (`GET /admin/faces/list`), filled in with
 * `form`; after one that was refused, with what was wrong (`problem`). What
 * may be changed later is apart from what never is, which a maintainer reads
 * before the button. The picture is the last field: no browser fills a file
 * in again, and the fields before it are read even when it is too large
 * (index.ts, `fieldsBeforePicture`).
 */
export function listFacePage(frame: Frame, now: FacesNow, form: FaceForm = NEW_FACE, problem: string | null = null): Promise<string> {
  const shade = isShade(form.shade) ? form.shade : DEFAULT_SHADE;
  const radio = (name: "ink" | "licence", value: string, label: string): Html => html`<label><input type="radio" name="${name}" value="${value}" required${form[name] === value ? html` checked` : html``}> ${label}</label>`;
  return layout(
    "上架一張卡面",
    frame,
    html`<p><a class="back" href="/admin/faces">${LISTING_COPY.cancel}</a></p>
<div class="head"><h1>上架一張卡面</h1></div>
${problem === null ? html`` : html`<div class="wrong" role="alert">
<p><strong>沒有上架。</strong>${problem}</p>
<p>請核對其他欄位，並重新選擇圖檔。</p>
</div>`}
<div id="official-listing" data-copy="${JSON.stringify(LISTING_COPY)}">
<p class="wrong" role="alert" tabindex="-1" hidden></p>
<p role="status"></p>
<form class="sections" method="post" action="/admin/faces/list" enctype="multipart/form-data">
<section class="panel">
<h2>上架後還能改</h2>
${categoryBoxes(now, OFFICIAL, form.categories)}
</section>
<section class="panel">
<h2>上架後不能改</h2>
<p>這一段的每一項，包括圖檔，上架後都不能改。填錯了只能下架，用另一個代號重新上架一張。</p>
<label class="field"><span>名稱（最多 ${NAME_MOST} 個字）</span><input type="text" name="name" value="${form.name}" required maxlength="${NAME_MOST}" autocomplete="off"></label>
<label class="field"><span>代號（小寫英文、數字、連字號，最多 ${MAX_FACE_ID_LENGTH} 個字元；留空時，伺服器會在檢查時產生代號）</span><input type="text" name="code" value="${form.code}" maxlength="${MAX_FACE_ID_LENGTH}" autocomplete="off"></label>
<p class="field"><span>設計師</span>${designerLabel(OFFICIAL)}</p>
<label class="field"><span>系列（限島民證明提供的系列）</span><select name="series"><option value="">不屬於任何系列</option>${now.series.filter((s) => s.designer === OFFICIAL).map((s) => html`<option value="${s.code}"${form.series === s.code ? html` selected` : html``}>${s.name}</option>`)}</select></label>
<label class="field"><span>署名（最多 ${CREDIT_MOST} 個字）</span><input type="text" name="credit" value="${form.credit}" required maxlength="${CREDIT_MOST}" autocomplete="off"></label>
<label class="field"><span>署名的連結（https:// 開頭，可以留空）</span><input type="text" name="credit_url" value="${form.creditUrl}" inputmode="url" autocomplete="off"></label>
<fieldset><legend>字的顏色</legend><div class="choices">${radio("ink", "light", "白色")}${radio("ink", "dark", "墨色")}</div></fieldset>
<label class="field"><span>字後面的漸層（只在字色為白色時套用）</span><select name="shade" required>${SHADE_ORDER.map((level) => html`<option value="${level}"${shade === level ? html` selected` : html``}>${SHADE_LEVELS[level].label}</option>`)}</select></label>
<fieldset class="licence"><legend>授權</legend>
<p>島民證明提供的新卡面選「${LICENCE_NAMES["iamreal-only"]}」；同一張圖已經以 Apache License 2.0 公開過的，選「${LICENCE_NAMES.repository}」。上架後不能改。</p>
<div class="choices">${radio("licence", "iamreal-only", LICENCE_NAMES["iamreal-only"])}${radio("licence", "repository", LICENCE_NAMES.repository)}${radio("licence", "face-terms", LICENCE_NAMES["face-terms"])}</div>
<p class="another">現在選的不是「${LICENCE_NAMES["iamreal-only"]}」。授權上架後不能改，送出前再看一次。</p></fieldset>
<label class="field"><span>圖檔：PNG，${FACE_WIDTH} × ${FACE_HEIGHT} 像素，最大 ${FACE_MOST_BYTES / 1024 / 1024} MB</span><input type="file" name="picture" accept="image/png" required></label>
</section>
<section class="panel">
<p class="due">檢查圖檔的格式和大小，並核對代號是否用過。短帳號名稱和 30 個字元的帳號名稱各量一次，每一塊字和記號的對比都須達 ${CONTRAST_LEAST}:1。下架卡面用過的代號也不能再用。卡面未通過檢查時，畫面會標出需修正的項目。</p>
<p><button type="submit" disabled>${LISTING_COPY.check}</button></p>
<noscript><p>${LISTING_COPY.scriptRequired}</p></noscript>
</section>
</form>
<section class="panel official-confirmation" hidden>
<div class="review-content"></div>
<p class="listing-actions"><button type="button" data-publish>${LISTING_COPY.confirm}</button>
<button class="press" type="button" data-edit>${LISTING_COPY.edit}</button>
<button class="press" type="button" data-recheck hidden>${LISTING_COPY.recheck}</button></p>
</section>
</div>`, FACE_WORKSPACE_ASSETS,
  );
}

function decisionForm(face: Face, decision?: Decision): Html {
  const down = face.unlistedAt !== null;
  const release = held(decision);
  const reasons = down ? UNLIST_REASONS.filter(isViolation) : UNLIST_REASONS;
  return html`<form class="delete review" method="post" action="/admin/faces/${face.code}/unlist">
${release ? html`<input type="hidden" name="action" value="release"><p>${NO_RELIST}</p>` : html`<fieldset><legend>${down ? "限制原因" : "下架原因"}</legend>
${reasons.map((reason) => html`<label class="check"><input type="radio" name="reason" value="${reason}" required> ${UNLIST_REASON_NAMES[reason]}</label>`)}
</fieldset>`}
${isSubmission(face) ? html`<input type="hidden" name="version" value="${decision?.id ?? 0}">
${release ? "" : html`<p>「侵權」只適用於著作權爭議。其他權利爭議請選「其他內容問題」。</p>`}
${down ? "" : html`<p>選擇「帳號控制權有疑慮」、「侵權」、「法律要求」或「其他內容問題」時，本網站會在卡面下架後限制重新上架。</p>`}
<label>處理依據（僅供維護者查看）
<textarea name="basis" maxlength="${BASIS_LIMIT}" rows="3" required></textarea></label>` : ""}
<p><button type="submit">${release ? RELEASE : down ? HOLD : "下架"}</button></p></form>`;
}

/**
 * The page that asks before a face is unlisted (`GET
 * /admin/faces/{code}/unlist`): `cards` is how many cards are drawn with it
 * by their own choice, null if that cannot be told now. Unlisting the default
 * face, or one of the row, is not refused; the page says what it does.
 */
export function unlistPage(frame: Frame, now: FacesNow, face: Face, cards: number | null, decision?: Decision): Promise<string> {
  if (face.unlistedAt !== null) {
    const title = held(decision) ? RELEASE : HOLD;
    return layout(title, frame, html`<p><a class="back" href="/admin/faces#face-${face.code}">回卡面</a></p>
<div class="head"><h1>${title}</h1></div>
<div class="sections"><section class="panel">
<h2>${face.name} · <code>${face.code}</code></h2>
${decisionSummary(decision)}
${decisionForm(face, decision)}
</section></div>`);
  }
  const set = now.faces.find((f) => f.code === now.defaultFace && f.unlistedAt === null);
  return layout(
    `下架「${face.name}」`,
    frame,
    html`<p><a class="back" href="/admin/faces">← 不下架，回卡面</a></p>
<div class="head"><h1>下架「${face.name}」</h1></div>
<div class="face asked">
${thumbnail(face)}
<div>
<p>代號 <code>${face.code}</code></p>
<p>選了它、現在有帳號的島民證明：${cards === null ? "現在算不出來有幾張" : html`<strong>${cards} 張</strong>`}。</p>
<p>下架之後，選了它的島民證明顯示預設的卡面，${set === undefined || set.code === face.code ? "那時是程式畫的那一張" : `現在是「${set.name}」`}。重新上架，就回到這一張。</p>
${set?.code === face.code ? html`<p><strong>它就是現在預設的卡面。</strong>沒有選卡面的島民證明，和選的卡面已經下架的，現在也顯示它，不算在上面的張數裡。下架之後，它們都顯示程式畫的那一張（點排成的台灣）。</p>` : html``}
${now.row.includes(face.code) ? html`<p><strong>它在「你的島民證明」那一排裡。</strong>下架之後那一排不列出它，重新上架就回來。</p>` : html``}
</div>
</div>
<div class="sections">
<section class="panel">
<h2>收回公開圖檔</h2>
<p>下架後，後台會保留圖檔供重新上架。等最後一張使用這個圖檔的卡面下架後，我們才會收回原網址的圖檔。快取中的圖檔可能暫時還能下載。</p>
<p>公開清單會保留上架紀錄，並新增一筆下架紀錄。下架原因只記在後台。</p>
${decisionForm(face, decision)}
</section>
</div>`,
  );
}

export function relistPage(frame: Frame, now: AdminFaces, face: Face, chosen: readonly string[] = [], message?: string): Promise<string> {
  const current = now.categories.filter(c => c.faces.includes(face.code));
  const canChoose = now.categories.some(c => mayBeIn(c.code, face.designer));
  return layout(
    `重新上架「${face.name}」`,
    frame,
    html`<p><a class="back" href="/admin/faces#face-${face.code}">${LISTING_COPY.cancel}</a></p>
<div class="head"><h1>重新上架「${visibleText(face.name)}」</h1></div>
${message ? html`<p class="wrong" role="alert">${message}</p>` : ""}
<div class="official-confirmation">
<div class="preview">${proofCard(checkWords("alice"), { face: pictureFaceOf(face), picturePath: `/admin/faces/${face.code}/picture` })}</div>
<p class="due">範例島民編號 7K2Q9FM4XD 開頭</p>
<p>代號 <code>${face.code}</code></p>
<p>${face.ink === "light" ? "白色的字" : "墨色的字"} · 字後面的漸層：${SHADE_LEVELS[shadeUnderWords(face)].label}</p>
</div>
<form class="sections" method="post" action="/admin/faces/${face.code}/relist">
<section class="panel">
${current.length ? html`<p>分類：${current.map(c => visibleText(c.name)).join("、")}</p>` : categoryBoxes(now, face.designer, chosen)}
<p><button type="submit"${!current.length && !canChoose ? html` disabled` : ""}>重新上架</button></p>
</section>
</form>`, html`<link rel="stylesheet" href="/admin/faces/app.css">`,
  );
}
