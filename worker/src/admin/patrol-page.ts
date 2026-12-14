import { html } from "../pages/html.ts";
import type { patrolQueue } from "./face-patrol.ts";
import { type Frame, layout } from "./frame.tsx";
import { taiwanTimeWithZone } from "./time.ts";

type Case = Awaited<ReturnType<typeof patrolQueue>>[number];
const fields = { image: "圖檔", name: "作品名稱", series: "系列名稱", terms: "請確認這次上架的授權是否涵蓋巡查。" };
const results = { dismissed: "無須處理", handled: "已處理" };
const time = (ms: number) => taiwanTimeWithZone(new Date(ms).toISOString());

function item(c: Case) {
  const image = `/admin/patrol/image?code=${c.code}&version=${c.version}`;
  return html`<li class="face panel" id="${c.code}" tabindex="-1">
<a href="${image}"><img src="${image}" loading="lazy" alt="查看原圖"></a>
<div>
<h2>${c.name} <span class="marks">${c.code}</span></h2>
${c.series === null ? html`` : html`<p>系列名稱　${c.series}</p>`}
<p><a class="back" href="/admin/faces#face-${c.code}">管理卡面</a></p>
<p>${c.parts.map(part => html`<span class="state${c.result ? "" : " state-pending"}">${fields[part]}</span>`)}</p>
<p class="due">建立時間　${time(c.created)}　保存期限　${time(c.expires)}</p>
${c.result ? html`<strong>${results[c.result]}</strong>` : html`<form method="post" action="/admin/patrol">
<input type="hidden" name="code" value="${c.code}">
<input type="hidden" name="version" value="${c.version}">
<button name="result" value="dismissed">${results.dismissed}</button>
<button name="result" value="handled">${results.handled}</button>
</form>`}
</div></li>`;
}

export function patrolPage(frame: Frame, cases: Case[]) {
  const pending = cases.filter(c => !c.result);
  const resolved = cases.filter(c => c.result);
  return layout("作品巡查", frame, html`<h1>作品巡查</h1>
<p>請核對目前上架的圖文。記錄查核結果不會讓作品下架。</p>
<p><a class="back" href="/admin/faces">管理卡面</a></p>
<h2>待處理</h2>
${pending.length ? html`<ul class="faces">${pending.map(item)}</ul>` : html`<p class="none">目前沒有待處理的疑慮。</p>`}
${resolved.length ? html`<h2>查核結果</h2><ul class="faces">${resolved.map(item)}</ul>` : html``}`);
}

export function staleCasePage(frame: Frame) {
  return layout("作品巡查", frame, html`<h1>作品巡查</h1>
<p>這筆巡查案件已結案或到期，或是作品已變更。請回到清單查看。</p>
<a class="back" href="/admin/patrol">回到作品巡查</a>`);
}
