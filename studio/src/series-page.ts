import { html } from "../../worker/src/pages/html.ts";
import type { PublicSeries, SeriesOffer } from "../../worker/src/studio-listing.ts";
import { page } from "./pages.ts";
import type { StudioSetting } from "./setting.ts";
import type { Series, Work } from "./work.ts";

type SeriesForm = {
  offer: SeriesOffer & { choices: (PublicSeries & { label?: string })[] };
  drafts: readonly Series[];
  problem?: "invalid" | "duplicate" | "unclear";
  input?: string;
  selected?: string;
  rename?: boolean;
};

export function seriesPage(setting: StudioSetting, work: Work, query: string, state:
  SeriesForm | { refused: true }): string {
  const path = `/works/${work.id}`;
  const url = path + "/series" + query;
  const back = html`<p><a href="${path}${query}#series">查看作品</a></p>`;
  const title = "整理系列";
  if ("refused" in state) return page(setting, title, html`<p class="problem" role="alert">請回到作品頁確認目前的系列和上架狀態。</p>${back}`);
  const { offer, drafts, problem, input = "" } = state;
  const current = offer.choices.find(s => s.code === offer.current);
  const selected = state.selected ?? offer.current ?? "none";
  const option = (id: string, name: string) => html`<option value="${id}"${id === selected ? html` selected` : ""}>${name}</option>`;
  const version = html`<input type="hidden" name="version" value="${offer.version}">`;
  const nameField = (rename: boolean) => {
    const id = rename ? "group-name" : "new-series";
    const invalid = !!problem && !!state.rename === rename;
    const hint = "長度限制 40 個字元，不能換行、使用控制字元或在前後加空白。";
    return html`<label for="${id}">${rename ? "修改後的系列名稱" : "新系列的名稱（選「新的系列」時填寫）"}</label>
<input type="text" id="${id}" name="name" value="${invalid ? input : rename ? current?.name ?? "" : ""}" aria-describedby="${id}-hint"${invalid ? html` autofocus aria-invalid="true"` : ""}${rename ? html` required` : ""}>
<p id="${id}-hint"${invalid ? html` class="problem" role="alert"` : html` class="note"`}>${invalid && problem === "duplicate" ? "你已有同名的系列。請換個名稱，或從清單選擇要加入的系列。"
      : invalid && problem === "unclear" ? "你填了新系列的名稱，但沒有選「新的系列」。請選「新的系列」，或清空名稱。" : hint}</p>`;
  };
  return page(setting, title, html`
<h2>${work.name}</h2>
<p>同系列中已上架的作品會在你的設計師頁面一起顯示。</p>
<p class="note">加入後，系列名稱會公開。任何人都能從公開的上架紀錄查到歷次名稱和分組。</p>
<div class="series-forms">
<form action="${url}" method="post">
${version}
<div class="upload-series">
<label for="membership">這件作品要放在哪個系列？</label>
<select name="series" id="membership">
${option("none", "不屬於任何系列")}
${offer.choices.map(s => option(s.code, s.label ?? s.name))}
${drafts.map(d => option(d.id, d.name))}
${option("new", "新的系列")}
</select>
${current ? html`<p class="note">選擇「不屬於任何系列」再按「確認變更」，這件作品就會移出原系列。</p>` : ""}
</div>
${nameField(false)}
<p class="note">如果你只有一個同名系列，這件作品會加入該系列。若有多個，請依代號選擇。</p>
<button name="action" value="move">確認變更</button>
</form>
${current ? html`<form action="${url}" method="post">
<h2>修改整個系列的名稱</h2>
<p>${current.label ?? current.name}</p>
<p>改名後，這個系列裡的所有作品和草稿都會顯示新名稱。</p>
${version}<input type="hidden" name="series" value="${current.code}">
${nameField(true)}
<button name="action" value="rename">確認修改系列名稱</button>
</form>` : ""}
</div>
${back}`);
}
