// The admin's page of the settings beside the list of faces (README.md,
// "卡面的清單"; #687, 定了的, 6): the categories, the series, the row under
// "你的島民證明" and the default face, each with its form. The maintainers'
// page, so its words are written here, as the other pages of the admin
// (pages.ts).
import { CATEGORY_NAME_MOST, type FacesNow, SERIES_NAME_MOST, type SeriesMade, type Setting } from "../face-list.ts";
import { html } from "../pages/html.ts";
import { designerLabel } from "./faces-page.ts";
import { type Frame, layout } from "./frame.ts";

/** Why a setting was not taken, as the page says it. */
export const SETTING_PROBLEMS: Readonly<Record<Exclude<Setting, "done">, string>> = {
  code: "分類的代號只能是小寫英文、數字和連字號，1 到 40 個字元。",
  name: `分類的名稱要填，最多 ${CATEGORY_NAME_MOST} 個字；順序要是整數。`,
  unknown_face: "有一個代號不是清單上的卡面，或同一個代號寫了兩次。",
  unknown_category: "沒有這個分類。",
  face_without_category: "這樣改會讓一張卡面不屬於任何分類。先把它放進別的分類。",
};

/** Why a series was not made or named, as the page says it. */
export const SERIES_PROBLEMS: Readonly<Record<Extract<SeriesMade, { made: false }>["why"], string>> = {
  designer: "設計師編號的格式不對。",
  name: `系列的名稱要填，最多 ${SERIES_NAME_MOST} 個字，不能換行。`,
  unknown: "沒有這個系列。",
  not_written: "公開的清單檔現在寫不進去，系列沒有變。請稍後再試。",
};

const codes = (faces: readonly string[]): string => faces.join(" ");

/** The page of the settings beside the list of faces (`GET /admin/face-settings`). */
export function arrangePage(frame: Frame, now: FacesNow): string {
  return layout(
    "分類和排列",
    frame,
    html`<div class="head"><h1>分類和排列</h1></div>
<div class="sections">
<section class="panel">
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
</div>`,
  );
}
