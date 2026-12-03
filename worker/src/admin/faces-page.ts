// The admin's page of faces (README.md, "卡面的清單"; #687, 定了的, 6): the
// list, the form that lists a face, the buttons that unlist one and list it
// again, and the settings beside the list (the categories, the row under
// "你的島民證明", the default face). The maintainers' page, so its words are
// written here, as the other pages of the admin (pages.ts).
//
// Nothing here changes a listed face's picture, name or credit: there is no
// form for it, and no route (routes.ts). A face's name and credit are a
// maintainer's words, or a designer's by the designers' back end (#764):
// each is put in with `html`, which escapes it, and a credit's link is an
// https address (face-list.ts, `wrongField`). A picture is an <img> of the
// admin's own address for it (index.ts), which answers the copy the Worker
// itself made as `image/png`.
import { CONTRAST_LEAST, type BlockContrast, contrastShown, tooFaint } from "../face-check.ts";
import { CATEGORY_NAME_MOST, CREDIT_MOST, FACES_KEY, FACE_HEIGHT, FACE_MOST_BYTES, FACE_WIDTH, type Face, type FacesNow, type Licence, type ListRefusal, NAME_MOST, SERIES_NAME_MOST, type Series, type SeriesMade, type Setting } from "../face-list.ts";
import { OFFICIAL } from "../generated-id.ts";
import { MAX_FACE_ID_LENGTH } from "iamreal-protocol/like-scope.ts";
import { type Html, html } from "../pages/html.ts";
import { shaded } from "../pages/proof-card.ts";
import type { WordBlock } from "../pages/card-image.ts";
import { type Frame, layout } from "./frame.ts";

/** What each licence is called. */
const LICENCE_NAMES: Readonly<Record<Licence, string>> = { repository: "程式庫的授權", "face-terms": "給設計師的條款", "iamreal-only": "只供島民證明使用" };

/** What each block of the card's words is called. */
const BLOCK_NAMES: Readonly<Record<WordBlock, string>> = { mark: "左上角的記號", name: "「島民證明」", ordinal: "第幾張", signed: "簽署的日期", say: "那一句話", account: "帳號名稱" };

/** `2026-12-02T03:04:05Z` as `2026-12-02 03:04 UTC`. */
const shortTime = (time: string): string => `${time.slice(0, 10)} ${time.slice(11, 16)} UTC`;

/** Why a face was not listed, as the page says it: which check it was. */
export function listProblem(why: ListRefusal, contrasts?: readonly BlockContrast[]): string {
  if (why === "contrast" && contrasts !== undefined) {
    const faint = tooFaint(contrasts).map((c) => `${BLOCK_NAMES[c.block]} ${contrastShown(c.contrast)}（用 @${c.account} 量）`);
    return `字和後面的圖對比不到 ${CONTRAST_LEAST}:1：${faint.join("、")}。換字的顏色、加漸層，或換一張圖。`;
  }
  const problems: Readonly<Record<ListRefusal, string>> = {
    code: `代號只能是小寫英文、數字和連字號，1 到 ${MAX_FACE_ID_LENGTH} 個字元，頭尾不能是連字號；island 留給程式畫的那一張。留空的話，伺服器在上架時產生一個。`,
    code_taken: "這個代號已經有卡面用了（下架的也算）。",
    name: `名稱要填，最多 ${NAME_MOST} 個字，不能換行。`,
    credit: `署名要填，最多 ${CREDIT_MOST} 個字，不能換行。`,
    credit_url: "署名的連結要是 https:// 開頭的網址，或留空。",
    ink: "沒有選字的顏色。",
    shade: "沒有選加不加漸層。",
    licence: "沒有選授權。",
    political: "沒有選是不是政治類。",
    designer: "沒有設計師編號，或格式不對。",
    series: "沒有這個系列，或它不是島民證明提供的系列。",
    categories: "至少要勾一個分類；勾的分類要是清單上有的。",
    too_large: `圖檔超過 ${FACE_MOST_BYTES / 1024 / 1024} MB。`,
    not_png: "圖檔不是 PNG。",
    size: `圖要是 ${FACE_WIDTH} × ${FACE_HEIGHT} 像素。`,
    format: "PNG 要是 8 位元的 RGB 或 RGBA，不交錯（non-interlaced）。",
    transparent: "圖有透明的像素；卡面要鋪滿整張卡。",
    damaged: "圖檔讀不出來，可能壞了。",
    contrast: `字和後面的圖對比不到 ${CONTRAST_LEAST}:1。`,
    not_written: "儲存桶寫不進去，沒有上架。請再試一次。",
  };
  return problems[why];
}

/** Why a setting was not taken, as the page says it. */
export const SETTING_PROBLEMS: Readonly<Record<Exclude<Setting, "done">, string>> = {
  code: "分類的代號只能是小寫英文、數字和連字號，1 到 40 個字元。",
  name: `分類的名稱要填，最多 ${CATEGORY_NAME_MOST} 個字；順序要是整數。`,
  unknown_face: "有一個代號不是清單上的卡面，或同一個代號寫了兩次。",
  unknown_category: "沒有這個分類。",
  face_without_category: "這樣改會讓一張卡面不屬於任何分類。先把它放進別的分類。",
};

/** Who made a face or has a series, as the page says it: 島民證明提供 for `official`, which is no designer, or a designer number. */
const designerLabel = (designer: string): Html | string => (designer === OFFICIAL ? "島民證明提供" : html`設計師編號 <code>${designer}</code>`);

/** Why a series was not made or named, as the page says it. */
export const SERIES_PROBLEMS: Readonly<Record<Extract<SeriesMade, { made: false }>["why"], string>> = {
  designer: "設計師編號的格式不對。",
  name: `系列的名稱要填，最多 ${SERIES_NAME_MOST} 個字，不能換行。`,
  unknown: "沒有這個系列。",
  not_written: "公開的清單檔現在寫不進去，系列沒有變。請稍後再試。",
};

const codes = (faces: readonly string[]): string => faces.join(" ");

/** One face of the list: its picture, what was said of it when it was listed, and the button that unlists it or lists it again. */
function faceItem(face: Face, isDefault: boolean, series: readonly Series[]): Html {
  const inSeries = series.find((s) => s.code === face.series);
  const designer = face.designer === null ? "設計師編號沒有記" : designerLabel(face.designer);
  const listed = face.unlistedAt === null;
  const credit = face.creditUrl === "" ? html`${face.credit}` : html`<a href="${face.creditUrl}" rel="noreferrer">${face.credit}</a>`;
  return html`<li class="face${listed ? "" : " unlisted"}">
<img src="/admin/faces/${face.code}/picture" alt="" width="240" height="151" loading="lazy">
<div>
<p><strong>${face.name}</strong> <code>${face.code}</code> ${listed ? html`<span class="state">上架中</span>` : html`<span class="state state-new">已下架</span>`}${isDefault ? html` <span class="state state-done">預設</span>` : html``}</p>
<p class="due">${designer}${inSeries === undefined ? html`` : html` · 系列「${inSeries.name}」`}</p>
<p class="due">繪：${credit} · ${face.ink === "light" ? "白色的字" : "墨色的字"} · ${shaded(face) ? "加漸層" : "不加漸層"} · ${LICENCE_NAMES[face.licence]} · ${face.political ? "政治類" : "不是政治類"}</p>
<p class="due">${shortTime(face.listedAt)} 上架${face.unlistedAt === null ? html`` : html` · ${shortTime(face.unlistedAt)} 下架`} · <code>faces/${face.sha256}.png</code></p>
<form class="delete" method="post" action="/admin/faces/${face.code}/${listed ? "unlist" : "relist"}"><p><button type="submit">${listed ? "下架" : "重新上架"}</button></p></form>
</div>
</li>`;
}

/**
 * The page of faces (`GET /admin/faces`): the list, the form that lists a
 * face, and the settings beside the list.
 */
export function facesPage(frame: Frame, now: FacesNow): string {
  const listed = now.faces.filter((f) => f.unlistedAt === null);
  const radio = (name: string, value: string, label: string, chosen = false): Html => html`<label><input type="radio" name="${name}" value="${value}" required${chosen ? html` checked` : html``}> ${label}</label>`;
  return layout(
    "卡面",
    frame,
    html`<div class="head">
<h1>卡面</h1>
<p class="due">上架中 ${listed.length} 張，下架 ${now.faces.length - listed.length} 張。上架之後，圖、名稱、署名都不能改：要改就上架一張新的，把舊的下架。</p>
</div>
<div class="one">
<div>
<section class="panel">
<h2>清單</h2>
${now.faces.length === 0 ? html`<p class="none">還沒有卡面。</p>` : html`<ul class="faces">
${now.faces.map((f) => faceItem(f, f.code === now.defaultFace, now.series))}
</ul>`}
<p class="due">下架之後，選了它的島民證明顯示預設的卡面；重新上架就回到它。每一次上架、下架，資料網域的 <code>${FACES_KEY}</code> 多一行，任何人都看得到。</p>
</section>
<section class="panel" id="arrange">
<h2>分類</h2>
${now.categories.map(
  (c) => html`<form method="post" action="/admin/face-settings/category">
<input type="hidden" name="code" value="${c.code}">
<label class="field"><span>分類 <code>${c.code}</code> 的名稱</span><input type="text" name="name" value="${c.name}" required maxlength="${CATEGORY_NAME_MOST}" autocomplete="off"></label>
<label class="field"><span>順序（整數，小的在前）</span><input type="text" name="position" value="${c.position}" required inputmode="numeric" autocomplete="off"></label>
<label class="field"><span>卡面的代號，照顯示的順序，用空白隔開</span><input type="text" name="faces" value="${codes(c.faces)}" autocomplete="off"></label>
<p><button type="submit">存這個分類</button></p>
</form>
<form class="delete" method="post" action="/admin/face-settings/category/remove"><input type="hidden" name="code" value="${c.code}"><p><button type="submit">拿掉分類「${c.name}」</button></p></form>`,
)}
<form method="post" action="/admin/face-settings/category">
<label class="field"><span>新分類的代號（小寫英文、數字、連字號）</span><input type="text" name="code" required maxlength="40" autocomplete="off"></label>
<label class="field"><span>名稱</span><input type="text" name="name" required maxlength="${CATEGORY_NAME_MOST}" autocomplete="off"></label>
<label class="field"><span>順序（整數，小的在前）</span><input type="text" name="position" value="${Math.max(0, ...now.categories.map((c) => c.position)) + 1}" required inputmode="numeric" autocomplete="off"></label>
<input type="hidden" name="faces" value="">
<p><button type="submit">加一個分類</button></p>
</form>
</section>
<section class="panel">
<h2>系列</h2>
<p class="due">同一位設計師（或島民證明提供）的一套卡面。這裡建立的是島民證明提供的系列，每個系列的名稱都在這裡改；卡面屬於哪個系列在上架時選，之後不能改。</p>
${now.series.map(
  (s) => html`<form method="post" action="/admin/face-settings/series"><input type="hidden" name="code" value="${s.code}">
<label class="field"><span><code>${s.code}</code> · ${designerLabel(s.designer)} · ${String(now.faces.filter((f) => f.series === s.code).length)} 張</span><input type="text" name="name" required maxlength="${SERIES_NAME_MOST}" autocomplete="off" value="${s.name}"></label>
<p><button type="submit">改名</button></p></form>`,
)}
<form method="post" action="/admin/face-settings/series"><input type="hidden" name="code" value="">
<label class="field"><span>新系列的名稱（島民證明提供的）（最多 ${SERIES_NAME_MOST} 個字）</span><input type="text" name="name" required maxlength="${SERIES_NAME_MOST}" autocomplete="off"></label>
<p><button type="submit">建立系列</button></p></form>
</section>
<section class="panel">
<h2>「你的島民證明」那一排</h2>
<form method="post" action="/admin/face-settings/row">
<label class="field"><span>卡面的代號，照顯示的順序，用空白隔開</span><input type="text" name="faces" value="${codes(now.row)}" autocomplete="off"></label>
<p><button type="submit">存這一排</button></p>
</form>
</section>
<section class="panel">
<h2>預設的卡面</h2>
<form method="post" action="/admin/face-settings/default">
<label class="field"><span>沒有選卡面的島民證明，和選的卡面下架了的，顯示這一張。留空是程式畫的那一張（點排成的台灣）。預設的這一張下架時，也顯示程式畫的。</span><input type="text" name="face" value="${now.defaultFace ?? ""}" autocomplete="off"></label>
<p><button type="submit">存預設的卡面</button></p>
</form>
</section>
</div>
<aside>
<section class="panel">
<h2>上架一張卡面</h2>
<form method="post" action="/admin/faces/list" enctype="multipart/form-data">
<label class="field"><span>圖檔：PNG，${FACE_WIDTH} × ${FACE_HEIGHT} 像素，最大 ${FACE_MOST_BYTES / 1024 / 1024} MB</span><input type="file" name="picture" accept="image/png" required></label>
<label class="field"><span>代號（小寫英文、數字、連字號，最多 ${MAX_FACE_ID_LENGTH} 個字元；定了不能改。留空的話，伺服器在上架時產生一個）</span><input type="text" name="code" maxlength="${MAX_FACE_ID_LENGTH}" autocomplete="off"></label>
<label class="field"><span>名稱（最多 ${NAME_MOST} 個字）</span><input type="text" name="name" required maxlength="${NAME_MOST}" autocomplete="off"></label>
<label class="field"><span>署名（最多 ${CREDIT_MOST} 個字）</span><input type="text" name="credit" required maxlength="${CREDIT_MOST}" autocomplete="off"></label>
<label class="field"><span>署名的連結（https:// 開頭，可以留空）</span><input type="text" name="credit_url" inputmode="url" autocomplete="off"></label>
<fieldset><legend>字的顏色</legend><div class="choices">${radio("ink", "light", "白色")}${radio("ink", "dark", "墨色")}</div></fieldset>
<fieldset><legend>字後面的漸層（只有白色字的卡面會加）</legend><div class="choices">${radio("shade", "yes", "加")}${radio("shade", "no", "不加")}</div></fieldset>
<fieldset><legend>授權（上架後不能改；島民證明提供的卡面用第一種）</legend><div class="choices">${radio("licence", "iamreal-only", LICENCE_NAMES["iamreal-only"], true)}${radio("licence", "repository", LICENCE_NAMES.repository)}${radio("licence", "face-terms", LICENCE_NAMES["face-terms"])}</div></fieldset>
<label class="field"><span>系列（島民證明提供的；上架後不能改）</span><select name="series"><option value="">不屬於任何系列</option>${now.series.filter((s) => s.designer === OFFICIAL).map((s) => html`<option value="${s.code}">${s.name}</option>`)}</select></label>
<fieldset><legend>是不是政治類</legend><div class="choices">${radio("political", "no", "不是")}${radio("political", "yes", "是")}</div></fieldset>
<fieldset><legend>分類（至少一個）</legend>${now.categories.length === 0 ? html`<p class="none">還沒有分類，先在左邊加一個。</p>` : now.categories.map((c) => html`<label class="check"><input type="checkbox" name="category" value="${c.code}"> ${c.name}</label>`)}</fieldset>
<p class="due">上架時檢查：格式和大小、配上字之後每一塊字和記號的對比（短的帳號和 30 個字元的帳號各量一次，至少 ${CONTRAST_LEAST}:1）、代號沒有用過（下架的卡面用過的也算）。不合格的不會上架，會說是哪一項。</p>
<p><button type="submit">上架</button></p>
</form>
</section>
</aside>
</div>`,
  );
}
