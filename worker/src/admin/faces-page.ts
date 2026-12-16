// The admin's pages of faces (README.md, "卡面的清單"; #687, 定了的, 6;
// #935): the list, the form that lists a face, and the one that asks which
// categories a face that is in none is listed again into (#936). The pages
// that ask before a face's offering or ban changes are face-actions.tsx; the
// settings beside the list are arrange-page.ts.
//
// Nothing here changes a listed face's picture, name or credit: there is no
// form for it, and no route (routes.ts). A face's name and credit are a
// maintainer's words, or a designer's by the designers' back end (#764):
// each is put in with `html`, which escapes it, and a credit's link is an
// https address (face-list.ts, `wrongField`). A picture is an <img> of the
// admin's own address for it (index.ts), which answers what the Worker drew
// itself, as `image/png`: the copy made when the face was listed, or the
// thumbnail drawn from it.
import { type FaceHistory, type RemovalActor, isSubmission } from "../face-hold.ts";
import type { Offering } from "../studio-listing.ts";
import contract from "../../../design/face-contract.json" with { type: "json" };
import { visibleText } from "../visible-text.ts";
import { checkWords, CONTRAST_LEAST, type BlockContrast, contrastShown, tooFaint } from "../face-check.ts";
import { CREDIT_MOST, FACES_KEY, FACE_HEIGHT, FACE_MOST_BYTES, FACE_WIDTH, type Face, type FaceFields, type FacesNow, type Licence, type ListRefusal, NAME_MOST, OFFICIAL_CATEGORY, type UnlistReason, mayBeIn } from "../face-list.ts";
import type { AdminFaces } from "../studio-topics.ts";
import { OFFICIAL } from "../generated-id.ts";
import { MAX_FACE_ID_LENGTH } from "iamreal-protocol/face-id.ts";
import { type Html, html } from "../pages/html.ts";
import { DEFAULT_SHADE, SHADE_LEVELS, isShade } from "../face-shade.ts";
import { proofCard, pictureFaceOf, shadeUnderWords } from "../pages/proof-card.ts";
import type { WordBlock } from "../pages/card-image.ts";
import { type Frame, layout } from "./frame.tsx";
import { taiwanTimeWithZone } from "./time.ts";
import { assetAddress } from "./assets.ts";

/** What each licence is called. */
const LICENCE_NAMES: Readonly<Record<Licence, string>> = { repository: "程式庫的授權", "face-terms": "給設計師的條款", "iamreal-only": "只供島民證明使用" };

/** The reasons of the takedowns from before bans, as their history shows them (design/copy/admin.md). */
const UNLIST_REASON_NAMES: Readonly<Record<UnlistReason, string>> = {
  designer_request: "設計師要求",
  curation: "策展",
  technical: "技術問題暫停",
  account_control: "帳號控制權有疑慮",
  copyright: "侵權",
  legal: "法律要求",
  other_content: "其他內容問題",
};
export const AUTHORIZATION_REQUIRED = "投稿卡面不能從管理後台重新上架。";
export const faceWorkspaceAssets = () => html`<link rel="stylesheet" href="${assetAddress("/admin/faces/app.css")}"><script defer src="${assetAddress("/admin/faces/app.js")}"></script>`;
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
export const OFFICIAL_ONLY = `代號 ${OFFICIAL_CATEGORY} 的分類只放官方卡面，設計師的卡面放不進去。`;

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
    series: "沒有這個系列，或它不是官方卡面的系列。",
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

/**
 * Who made a face or has a series, as the page says it: 島民證明 for `official`, which is no designer, or a designer number.
 * The same words are the credit a new official face starts with (`NEW_FACE`, #1778): the name the pages give this project.
 */
const OFFICIAL_LABEL = "島民證明";
export const designerLabel = (designer: string): Html | string => (designer === OFFICIAL ? OFFICIAL_LABEL : html`設計師編號 <code>${designer}</code>`);

/** The picture of a face of the list, small. */
export const thumbnail = (face: Face): Html => html`<img src="/admin/faces/${face.code}/thumbnail" alt="" width="240" height="151" loading="lazy">`;

/** The categories a maintainer may put a face of `designer`'s into, for the forms that list a face and list one again (admin-ui/official-listing.tsx). */
export const categoriesFor = (now: FacesNow, designer: string | null): Category[] =>
  now.categories.filter((c) => mayBeIn(c.code, designer)).map((c) => ({ code: c.code, name: visibleText(c.name) }));

/** Why a face was not listed again, as the page says it. */
export const RELIST_PROBLEMS: Readonly<Record<"no_category" | "unknown_category" | "official_only", string>> = {
  no_category: "這張卡面不屬於任何分類，要先選至少一個才能重新上架。",
  unknown_category: "找不到選取的分類。請重新選擇。",
  official_only: OFFICIAL_ONLY,
};

const UNCONFIRMED = "卡面異動的結果尚未確認，請稍後再查。";
export function unconfirmedFacePage(frame: Frame, back: string): Promise<string> {
  return layout("卡面", frame, html`<h1>卡面</h1>
<p role="status">${UNCONFIRMED}</p>
<p><a class="back" href="${back}">回卡面</a></p>`);
}

/** A face's handling as the grid reads it (faces.ts, `adminGrid`). */
interface Handling {
  readonly offering: Offering;
  readonly banned: boolean;
}

/** Who stopped a face's offering, as its details say (design/copy/admin.md, 卡面網格與詳情). */
function stoppedBy(offering: Offering): string | null {
  if (offering.state === "offered") return null;
  const { by } = offering;
  return by === "designer" ? "由設計師停止提供。" : by === "maintainer" ? "由維護者停止提供。" : "設計師帳號已刪除或停用，這張卡面停止提供。";
}

/**
 * The buttons of a face's details: its offering and its ban apart, each to
 * the page that asks before it changes (face-actions.tsx). A face taken off
 * the list before bans keeps what it had: an official one is listed again.
 */
function faceAction(face: Face, handling: Handling): Html {
  const path = `/admin/faces/${face.code}`;
  const legacy = face.unlistedAt !== null && !handling.banned;
  if (legacy) return isSubmission(face) ? html`<p>${AUTHORIZATION_REQUIRED}</p>` : html`<p><a class="press" href="${path}/relist">重新上架</a></p>`;
  // A banned face's offering stays as it was until the ban is lifted (faces.ts, `changeOffering`).
  if (handling.banned) return html`<p><a class="press" href="${path}/ban">解除禁止</a></p>`;
  const { offering } = handling;
  const offer = offering.state === "offered" ? html`<a class="press" href="${path}/offering">停止提供</a>` :
    offering.by === "account" ? html`` : html`<a class="press" href="${path}/offering">恢復提供</a>`;
  return html`<p>${offer} <a class="press" href="${path}/ban">禁止使用</a></p>`;
}

type Grid = AdminFaces & { pending: readonly string[]; handling: Record<string, Handling> };

/** A missing entry is zero only after the proof log has caught up. */
export function chosenCount(uses: Record<string, number> | null, code: string): number | null {
  return uses === null ? null : Object.hasOwn(uses, code) ? uses[code]! : 0;
}

/** The reason of a takedown from before bans, as its history shows it. */
function removalReason(removal?: { reason: UnlistReason | null; actor: RemovalActor }): string | null {
  if (removal?.actor === "designer") return "設計師自行下架";
  return removal?.reason ? UNLIST_REASON_NAMES[removal.reason] : null;
}

/** A face's history as the details list it: its lines of the public file, and the holds and releases of the takedowns from before bans. */
export function historyOf(records: FaceHistory) {
  return {
    listings: records.listings.map(({ time, action, ban, removal }) => {
      const date = taiwanTimeWithZone(time);
      if (ban) return `${date} ${ban === "ban" ? "禁止使用" : "解除禁止"}`;
      if (action === "list") return `${date} 上架`;
      const reason = removalReason(removal);
      return reason ? `${date} 下架 · ${reason}` : `${date} 下架`;
    }),
    decisions: records.decisions.map(({ time, reason, basis }) =>
      `${taiwanTimeWithZone(time)} ${reason ? UNLIST_REASON_NAMES[reason] : "解除限制"} · 處理依據：${visibleText(basis)}`),
  };
}

export interface GridFace {
  code: string;
  name: string;
  credit: string;
  designer: string | null;
  categories: { code: string; name: string }[];
  status: "offered" | "stopped" | "banned" | "unlisted" | "unknown";
  count: number | null;
  isDefault: boolean;
}

/** An inert template keeps the full picture off the network until the
 * maintainer opens it. The server owns the card layout and action forms. */
function faceItem(face: Face, count: number | null, now: Grid, activeDefault: string | null): Html {
  const handling = now.handling[face.code] ?? { offering: { state: "offered" }, banned: false };
  const inSeries = now.series.find((s) => s.code === face.series);
  const designer = face.designer === null ? "未記錄設計師編號" : designerLabel(face.designer);
  const categories = now.categories.filter(c => c.faces.includes(face.code)).map(c => ({ code: c.code, name: visibleText(c.name) }));
  const pending = now.pending.includes(face.code);
  const listed = face.unlistedAt === null;
  const { banned, offering } = handling;
  const summary: GridFace = {
    code: face.code, name: visibleText(face.name), credit: visibleText(face.credit), designer: face.designer, categories, count,
    status: pending ? "unknown" : banned ? "banned" : !listed ? "unlisted" : offering.state === "offered" ? "offered" : "stopped",
    isDefault: face.code === activeDefault,
  };
  const credit = face.creditUrl === "" ? html`${summary.credit}` : html`<a href="${face.creditUrl}" rel="noreferrer">${summary.credit}</a>`;
  const picturePath = `/admin/faces/${face.code}/picture`;
  return html`<template data-face="${JSON.stringify(summary)}">
<p><strong>${summary.name}</strong> <code>${face.code}</code> ${pending ? "" : html`<span class="${summary.status === "offered" ? "state" : "state state-new"}">${STATES[summary.status]}</span>`}${summary.isDefault ? html` <span class="state state-done">預設</span>` : html``}</p>
${pending ? html`<p role="status">尚未確認上次操作的結果。請稍後再查。</p>` : ""}
<div class="preview">${proofCard(checkWords("alice"), { face: pictureFaceOf(face), picturePath })}</div>
<p class="sample">範例島民編號 7K2Q9FM4XD 開頭</p>
<p>繪：${credit}</p>
<p>${designer}${inSeries === undefined ? html`` : html` · 系列「${visibleText(inSeries.name)}」`}</p>
<p>${categories.length === 0 ? "不屬於任何分類" : `分類：${categories.map(c => c.name).join("、")}`}</p>
<p>授權：${LICENCE_NAMES[face.licence]}</p>
<p class="usage">${count === null ? "目前無法讀取選用數。" : `有 ${count} 張島民證明選用這張卡面。`}</p>
<p class="due">選用數只計入目前有帳號的島民證明。島民證明自動顯示預設卡面時，不計入預設卡面的選用數。</p>
${pending || stoppedBy(offering) === null ? "" : html`<p>${stoppedBy(offering)!}</p>`}
${pending || listed ? "" : now.defaultFace && now.pending.includes(now.defaultFace) ? html`<p>暫時無法確認卡面狀態。</p>` :
  banned ? html`<p>${activeDefault ? "這張卡面禁止使用中，選用它的島民證明改顯示預設卡面。" : "這張卡面禁止使用中，選用它的島民證明改顯示程式繪製的卡面。"}</p>` :
  html`<p>這張卡面已下架，選用它的島民證明會改為顯示${activeDefault ? "" : "程式繪製的"}預設卡面。</p>`}
${pending ? "" : faceAction(face, handling)}
<details><summary>技術資料</summary>
<p>${face.ink === "light" ? "白色的字" : "墨色的字"} · ${shadeUnderWords(face) !== "none" ? "加漸層" : "不加漸層"}</p>
<code>faces/${face.sha256}.png</code></details>
</template>`;
}

/** What each state of a face is called in the grid and its details (design/copy/admin.md, 卡面網格與詳情). */
export const STATES: Readonly<Record<GridFace["status"], string>> = { offered: "提供中", stopped: "停止提供", banned: "禁止使用", unlisted: "已下架", unknown: "狀態未知" };

export function facesPage(frame: Frame, now: Grid | null, uses: Record<string, number> | null): Promise<string> {
  const listed = now?.faces.filter(f => f.unlistedAt === null) ?? [];
  const activeDefault = listed.find(f => f.code === now?.defaultFace && !now.pending.includes(f.code))?.code ?? null;
  return layout("卡面", frame, html`<section id="catalog">
<div class="catalog-title"><h1>卡面</h1><a class="press" href="/admin/faces/list">上架一張卡面</a></div>
<p class="due">${now && !now.pending.length ? `上架中 ${listed.length} 張，下架 ${now.faces.length - listed.length} 張。` : ""}每次上下架都會記在資料網域的 <code>${FACES_KEY}</code>，任何人都看得到。</p>
${now ? html`<div id="face-grid"><p>讀取中…</p></div>
${now.faces.map(f => faceItem(f, chosenCount(uses, f.code), now, activeDefault))}` : html`<p role="alert">暫時無法確認卡面狀態。</p><button>重新載入</button>`}
</section>`, faceWorkspaceAssets());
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
const NEW_FACE: FaceForm = { code: "", name: "", credit: OFFICIAL_LABEL, creditUrl: "", ink: "", shade: DEFAULT_SHADE, licence: "iamreal-only" satisfies Licence, series: "", categories: [] };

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

/** A category a face may be put into: its code and its name. */
export interface Category { readonly code: string; readonly name: string }

/** What the form that lists a face is drawn from (admin-ui/official-listing.tsx): what only the server knows. */
export interface ListingStart {
  readonly copy: typeof LISTING_COPY;
  /** What it is filled in with. */
  readonly form: FaceForm;
  /** Why the face that was sent was not listed, null if none was. */
  readonly problem: string | null;
  readonly categories: readonly Category[];
  /** This project's series, the only ones a face of its own may be in. */
  readonly series: readonly Category[];
  readonly licences: Readonly<Record<Licence, string>>;
  /** Who made the face: this project. */
  readonly official: string;
}

/**
 * The form that lists a face (`GET /admin/faces/list`), filled in with
 * `form`; after one that was refused, with what was wrong (`problem`). The
 * browser draws it (admin-ui/official-listing.tsx) with the shared
 * components, from what this page hands it: it checks the face with the
 * server before anything is listed, so it needs a script anyway. What may
 * be changed later is apart from what never is, which a maintainer reads
 * before the button. The picture is the last field: no browser fills a file
 * in again, and the fields before it are read even when it is too large
 * (index.ts, `fieldsBeforePicture`).
 */
export function listFacePage(frame: Frame, now: FacesNow, form: FaceForm = NEW_FACE, problem: string | null = null): Promise<string> {
  const start: ListingStart = {
    copy: LISTING_COPY,
    form: { ...form, shade: isShade(form.shade) ? form.shade : DEFAULT_SHADE },
    problem,
    categories: categoriesFor(now, OFFICIAL),
    series: now.series.filter((s) => s.designer === OFFICIAL).map((s) => ({ code: s.code, name: visibleText(s.name) })),
    licences: LICENCE_NAMES,
    official: OFFICIAL_LABEL,
  };
  return layout(
    "上架一張卡面",
    frame,
    html`<p><a class="back" href="/admin/faces">${LISTING_COPY.cancel}</a></p>
<div class="head"><h1>上架一張卡面</h1></div>
<div id="official-listing" data-start="${JSON.stringify(start)}"><noscript><p>${LISTING_COPY.scriptRequired}</p></noscript></div>`, faceWorkspaceAssets(),
  );
}

/** What the form that lists a face again is drawn from (admin-ui/official-listing.tsx). */
export interface RelistStart {
  readonly code: string;
  /** The names of the categories the face is in still: it is listed again into them, and none is asked. */
  readonly current: readonly string[];
  /** The categories it may be put into, when it is in none. */
  readonly categories: readonly Category[];
  readonly chosen: readonly string[];
}

export function relistPage(frame: Frame, now: AdminFaces, face: Face, chosen: readonly string[] = [], message?: string): Promise<string> {
  const start: RelistStart = {
    code: face.code,
    current: now.categories.filter(c => c.faces.includes(face.code)).map(c => visibleText(c.name)),
    categories: categoriesFor(now, face.designer),
    chosen,
  };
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
<div id="relist" data-start="${JSON.stringify(start)}"><noscript><p>${LISTING_COPY.scriptRequired}</p></noscript></div>`, faceWorkspaceAssets(),
  );
}
