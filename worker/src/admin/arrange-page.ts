// Measure the admin checks for #1611. Do not merge.
// The admin's page of the settings beside the list of faces (README.md,
// "卡面的清單"; #687, 定了的, 6; #936): the categories and the row under
// "你的島民證明", each with its faces in order, the series and the default
// face. Each button does one step (faces.ts), and leads back to where it was
// pressed: there is no script, and no field a face's code is typed in. The
// maintainers' page, so its words are written here, as the other pages of
// the admin (pages.ts).
import { CATEGORY_NAME_MOST, type Category, type Face, type FacesNow, OFFICIAL_CATEGORY, SERIES_NAME_MOST, type SeriesMade, type Setting, mayBeIn } from "../face-list.ts";
import { type AdminFaces, mayOpenTopic } from "../studio-topics.ts";
import { type Html, html } from "../pages/html.ts";
import { OFFICIAL_ONLY, designerLabel, thumbnail } from "./faces-page.ts";
import { type Frame, layout } from "./frame.ts";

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

/** The two buttons that move the one called `name` a step, at `i` of `order`: past which one each goes, and none past an end. */
const steps = (order: readonly { readonly code: string }[], i: number, name: string): Html => {
  const button = (says: string, field: "before" | "after", past: string | undefined): Html => html`<button type="submit" aria-label="${says}：${name}"${past === undefined ? html` disabled` : html` name="${field}" value="${past}"`}>${says}</button>`;
  return html`${button("往上", "before", order[i - 1]?.code)}
${button("往下", "after", order[i + 1]?.code)}`;
};

/** The faces of a category (its code), or of the row (null), in order, each with its buttons, and those that may be put in it. `mustStay` is whether a listed face may not be taken out: it is in no other category. */
function arranged(now: FacesNow, category: string | null, inIt: readonly string[], name: string, mustStay: (face: Face) => boolean): Html {
  const faces = inIt.map((code) => now.faces.find((f) => f.code === code)!);
  const listed = faces.filter((f) => f.unlistedAt === null);
  const unlisted = faces.filter((f) => f.unlistedAt !== null);
  const others = now.faces.filter((f) => f.unlistedAt === null && !inIt.includes(f.code) && (category === null || mayBeIn(category, f.designer)));
  const which = (face: Face): Html => html`<input type="hidden" name="category" value="${category ?? ""}"><input type="hidden" name="face" value="${face.code}">`;
  const drop = (face: Face): Html => html`<form class="mark" method="post" action="/admin/face-settings/faces/drop">${which(face)}
<button type="submit" aria-label="拿掉：${face.name}">拿掉</button>
</form>`;
  return html`${listed.length === 0 ? html`<p class="none">沒有上架中的卡面。</p>` : html`<ol class="arranged">
${listed.map(
  (f, i) => html`<li id="${faceIdIn(category, f.code)}">${thumbnail(f)}
<span class="what">${f.name} <code>${f.code}</code></span>
<form class="mark" method="post" action="/admin/face-settings/faces/move">${which(f)}
${steps(listed, i, f.name)}
</form>
${mustStay(f) ? html`<span class="mark due">只在這個分類</span>` : drop(f)}</li>`,
)}
</ol>`}
${unlisted.length === 0 ? html`` : html`<details class="more"><summary>下架的 ${unlisted.length} 張</summary>
<p class="due">不佔位置，重新上架時回到這裡。</p>
<ol class="arranged">
${unlisted.map(
  (f) => html`<li>${thumbnail(f)}
<span class="what">${f.name} <code>${f.code}</code></span>
${drop(f)}</li>`,
)}
</ol></details>`}
${others.length === 0 ? html`` : html`<details class="more"><summary>加卡面進來（${others.length} 張上架中的不在這裡）</summary>
<form method="post" action="/admin/face-settings/faces/add"><input type="hidden" name="category" value="${category ?? ""}">
<div class="pick">${others.map((f) => html`<label><input type="checkbox" name="face" value="${f.code}">${thumbnail(f)}<span>${f.name}</span></label>`)}</div>
<p><button type="submit">把勾選的加進${name}</button></p>
</form></details>`}`;
}

/** One category: its name, how many faces it has, its place, its faces, and what names it again or takes it away. */
function categorySection(now: AdminFaces, category: Category, at: number): Html {
  const { code, name } = category;
  const open = now.openTopics.includes(code);
  const isListed = new Set(now.faces.filter((f) => f.unlistedAt === null).map((f) => f.code));
  const elsewhere = new Set(now.categories.filter((c) => c.code !== code).flatMap((c) => c.faces));
  const listed = category.faces.filter((f) => isListed.has(f));
  const only = listed.filter((f) => !elsewhere.has(f)).length;
  const hidden = html`<input type="hidden" name="code" value="${code}">`;
  return html`<section class="category" id="${listId(code)}">
<div class="title"><h3>${name} <code>${code}</code></h3>
<span class="count">上架 ${listed.length} 張 · 下架 ${category.faces.length - listed.length} 張</span>
<form class="mark" method="post" action="/admin/face-settings/category/move">${hidden}
${steps(now.categories, at, `分類「${name}」`)}
</form></div>
${code === OFFICIAL_CATEGORY ? html`<p class="due">只放島民證明提供的卡面，設計師的卡面放不進來。</p>` : html``}
${mayOpenTopic(code) ? html`<form method="post" action="/admin/face-settings/category/submissions">${hidden}
<button type="submit" name="open" value="${open ? "no" : "yes"}">${open ? "停止接受投稿" : "開放投稿"}</button>
</form>` : ""}
${arranged(now, code, category.faces, `「${name}」`, (f) => !elsewhere.has(f.code))}
<details class="more"><summary>改名或拿掉這個分類</summary>
<form method="post" action="/admin/face-settings/category/name">${hidden}
<label class="field"><span>名稱（最多 ${CATEGORY_NAME_MOST} 個字）</span><input type="text" name="name" value="${name}" required maxlength="${CATEGORY_NAME_MOST}" autocomplete="off"></label>
<p><button type="submit">改名</button></p>
</form>
${only > 0 ? html`<p>有 ${only} 張上架中的卡面只屬於這個分類，先放進別的分類，才能拿掉它。</p>` : html`<form class="delete" method="post" action="/admin/face-settings/category/remove">${hidden}<p><button type="submit">拿掉分類「${name}」</button></p></form>`}
</details>
</section>`;
}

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
export function arrangePage(frame: Frame, now: AdminFaces): string {
  return layout(
    "分類和排列",
    frame,
    html`<div class="head"><h1>分類和排列</h1>
<p class="due">每一張上架中的卡面至少屬於一個分類。按下按鈕就存，順序是持卡人選卡面時看到的順序。</p></div>
<div class="arrange">
<section class="panel" id="categories">
<h2>分類</h2>
${now.categories.map((c, i) => categorySection(now, c, i))}
<details class="more"${now.categories.length === 0 ? html` open` : html``}><summary>加一個分類</summary>
<form method="post" action="/admin/face-settings/category/new">
<label class="field"><span>代號（小寫英文、數字、連字號；定了不能改）</span><input type="text" name="code" required maxlength="40" autocomplete="off"></label>
<label class="field"><span>名稱（最多 ${CATEGORY_NAME_MOST} 個字）</span><input type="text" name="name" required maxlength="${CATEGORY_NAME_MOST}" autocomplete="off"></label>
<p><button type="submit">加一個分類</button></p>
</form></details>
</section>
<section class="panel" id="${listId(null)}">
<h2>「你的島民證明」那一排</h2>
${arranged(now, null, now.row, "這一排", () => false)}
</section>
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
</div>`,
  );
}
