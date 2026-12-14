// The editor owns categories, their memberships and the recommendation row.
import { CATEGORY_NAME_MOST, type FacesNow, SERIES_NAME_MOST, type SeriesMade, type Setting } from "../face-list.ts";
import { type AdminFaces } from "../studio-topics.ts";
import { type Html, html } from "../pages/html.ts";
import { OFFICIAL_ONLY, designerLabel, thumbnail } from "./faces-page.ts";
import { type Frame, layout } from "./frame.tsx";

/** Why a setting was not taken, as the page says it. */
export const SETTING_PROBLEMS: Readonly<Record<Exclude<Setting, "done">, string>> = {
  code: "分類的代號只能是小寫英文、數字和連字號，1 到 40 個字元；popular 留給「熱門」，new-listings 留給「新上架」。",
  code_taken: "這個代號已經有分類用了。",
  name: `分類的名稱要填，最多 ${CATEGORY_NAME_MOST} 個字。`,
  unknown_face: "有一張卡面不在清單上。",
  unlisted_face: "這張卡面已經下架了，不能當預設的卡面。",
  unknown_category: "這個分類已經不在了。",
  face_without_category: "有一張上架中的卡面只屬於這個分類。先把它放進別的分類。",
  official_only: OFFICIAL_ONLY,
};

/** Why a series was not made or named, as the page says it. */
export const SERIES_PROBLEMS: Readonly<Record<Extract<SeriesMade, { made: false }>["why"], string>> = {
  designer: "設計師編號的格式不對。",
  name: `系列的名稱要填，最多 ${SERIES_NAME_MOST} 個字，不能換行。`,
  unknown: "沒有這個系列。",
  not_written: "公開的清單檔現在寫不進去，系列沒有變。請稍後再試。",
};

/** Where a category (its code), or the row (null), is on the page, and where a face in it is: no code has a dot in it. */
export const listId = (category: string | null): string => (category === null ? "row" : `category.${category}`);
export const faceIdIn = (category: string | null, face: string): string => `${listId(category)}.${face}`;

/** The default face, and the listed ones it may be. */
function defaultSection(now: FacesNow): Html {
  const set = now.faces.find((f) => f.code === now.defaultFace);
  const choices = now.faces.filter((f) => f.unlistedAt === null);
  return html`<section class="panel" id="default">
<h2>預設的卡面</h2>
<p>沒有選卡面的島民證明，和選的卡面下架了的，顯示這一張。</p>
${set === undefined ? html`<p>現在是<strong>程式畫的那一張</strong>（點排成的台灣）。</p>` : html`<div class="now">${thumbnail(set)}<p>${set.unlistedAt === null ? html`現在是<strong>「${set.name}」</strong>。` : html`設定的是「${set.name}」，它下架了，所以現在顯示<strong>程式畫的那一張</strong>。`}</p></div>`}
<details class="more"><summary>換一張</summary>
<form method="post" action="/admin/face-settings/default">
<div class="pick"><label><input type="radio" name="face" value="" required${now.defaultFace === null ? html` checked` : html``}><span>程式畫的那一張（點排成的台灣）</span></label>${choices.map((f) => html`<label><input type="radio" name="face" value="${f.code}" required${f.code === now.defaultFace ? html` checked` : html``}>${thumbnail(f)}<span>${f.name}</span></label>`)}</div>
<p><button type="submit">存預設的卡面</button></p>
</form></details>
</section>`;
}

/** The page of the settings beside the list of faces (`GET /admin/face-settings`). */
export function arrangePage(frame: Frame, now: AdminFaces): Promise<string> {
  return layout(
    "分類和排列",
    frame,
    html`<div class="head"><h1>分類和排列</h1>
</div>
<div id="arrangement"><p>讀取中…</p></div>
<details id="other-settings" class="more"><summary>管理預設卡面和系列</summary>
<p class="due">這些設定分別儲存。排列草稿還沒儲存時，會在新分頁開啟設定結果。</p>
<div class="arrange">
${defaultSection(now)}
<section class="panel" id="series">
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
</div></details>`,
    html`<link rel="stylesheet" href="/admin/face-settings/app.css"><script defer src="/admin/face-settings/app.js"></script>`,
  );
}
