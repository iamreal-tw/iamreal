// The editor owns categories, their memberships and the recommendation row, and beside them the settings confirmed one by one.
import { CATEGORY_NAME_MOST, type Setting } from "../face-list.ts";
import { html } from "../pages/html.ts";
import { OFFICIAL_ONLY } from "./faces-page.ts";
import { type Frame, layout } from "./frame.tsx";
import { assetAddress } from "./assets.ts";

/** Why a setting was not taken, as the page says it. */
export const SETTING_PROBLEMS: Readonly<Record<Exclude<Setting, "done">, string>> = {
  code: "分類的代號只能是小寫英文、數字和連字號，1 到 40 個字元；popular 留給「熱門」，new-listings 留給「新上架」。",
  code_taken: "這個代號已經有分類用了。",
  name: `分類的名稱要填，最多 ${CATEGORY_NAME_MOST} 個字。`,
  unknown_face: "有一張卡面不在清單上。",
  limited_face: "限定卡面不能當預設卡面。",
  unlisted_face: "這張卡面已經下架了，不能當預設的卡面。",
  unknown_category: "這個分類已經不在了。",
  face_without_category: "有一張上架中的卡面只屬於這個分類。先把它放進別的分類。",
  official_only: OFFICIAL_ONLY,
};

/** Where a category (its code), or the row (null), is on the page, and where a face in it is: no code has a dot in it. */
export const listId = (category: string | null): string => (category === null ? "row" : `category.${category}`);
export const faceIdIn = (category: string | null, face: string): string => `${listId(category)}.${face}`;

/** The page of the settings beside the list of faces (`GET /admin/face-settings`): the editor draws the draft and the settings confirmed apart from it. */
export function arrangePage(frame: Frame): Promise<string> {
  return layout(
    "分類和排列",
    frame,
    html`<div class="head"><h1>分類和排列</h1>
</div>
<div id="arrangement"><p>讀取中…</p></div>`,
    html`<link rel="stylesheet" href="${assetAddress("/admin/face-settings/app.css")}"><script defer src="${assetAddress("/admin/face-settings/app.js")}"></script>`,
  );
}
