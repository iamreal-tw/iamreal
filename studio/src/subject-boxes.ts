import { type Html, html } from "../../worker/src/pages/html.ts";
import type { Topics } from "./work.ts";

export const TOPIC_MESSAGES = {
  unavailable: "暫時無法取得分類清單，請稍後重新載入頁面。",
  empty: "目前沒有開放投稿的分類，請稍後再試。",
  stale: "所選的分類目前無法使用，請重新選擇。",
};

/** Never interpret an absent set of controls as the designer clearing the selection. A topic's description sits under its
 * checkbox, which it describes; it helps the choice and is no rule of review. */
export function subjectBoxes(ticked: readonly string[], topics: Topics): Html {
  if (!topics?.length) return html`<p class="problem" role="alert">${topics ? TOPIC_MESSAGES.empty : TOPIC_MESSAGES.unavailable}</p>
<input type="hidden" name="keep-subjects" value="yes">`;
  const stale = ticked.some(code => !topics.some(topic => topic.code === code));
  return html`${stale ? html`<p class="problem" role="alert">${TOPIC_MESSAGES.stale}</p>` : ""}
${topics.map(({ code, name, description }) => html`<div class="topic"><label class="check"><input type="checkbox"${description ? html` aria-describedby="topic-note-${code}"` : ""} name="subject" value="${code}"${ticked.includes(code) ? html` checked` : ""}> ${name}</label>${description ? html`
<p class="note topic-note" id="topic-note-${code}">${description}</p>` : ""}</div>`)}`;
}
