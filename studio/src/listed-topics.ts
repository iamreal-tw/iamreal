import { html } from "../../worker/src/pages/html.ts";
import type { ListedTopics } from "../../worker/src/studio-listing.ts";
import { SUBMIT_BUTTON } from "./controls.tsx";
import { page } from "./pages.ts";
import type { StudioSetting } from "./setting.ts";
import { subjectBoxes, TOPIC_MESSAGES } from "./subject-boxes.ts";
import type { Work } from "./work.ts";

const problems = {
  missing: "請勾選至少一個題材。",
  stale: "題材清單或作品資料已變更。請核對目前的選擇，再重新儲存。",
  refused: "這件作品目前無法調整題材，請回到作品頁確認上架狀態。",
  invalid: TOPIC_MESSAGES.stale,
};

export function topicsPage(setting: StudioSetting, work: Work, query: string, topics: ListedTopics | null, problem?: keyof typeof problems): string {
  const path = `/works/${work.id}`;
  const message = topics?.choices.length === 0 ? TOPIC_MESSAGES.empty : problem && problems[problem];
  return page(setting, "調整題材", html`<div class="account-flow">
<h2>${work.name}</h2>
${message ? html`<p role="alert" class="problem">${message}</p>` : ""}
${topics?.choices.length ? html`<form method="post" action="${path}/topics${query}">
<input type="hidden" name="version" value="${topics.version}">
<fieldset><legend>請勾選至少一個題材，可複選。</legend>
<p class="note">你可以從開放投稿的題材中，重新選擇這件作品的題材。你無法在這裡調整其他分類或卡面排列。</p>
<div id="work-subjects">${subjectBoxes(problem === "missing" ? [] : topics.selected, topics.choices)}</div>
</fieldset>
<button type="submit" data-slot="button" class="${SUBMIT_BUTTON}">儲存題材</button>
</form>` : ""}
<p><a href="${path}${query}${topics ? "#topics" : ""}">查看作品</a></p>
</div>`);
}
