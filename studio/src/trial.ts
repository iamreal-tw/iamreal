// Public trial. The only pictures in this page come from local blobs.
import contract from "../../design/face-contract.json" with { type: "json" };
import { CHECK_ACCOUNTS, checkWords } from "../../worker/src/face-check.ts";
import { threadsFormat } from "../../worker/src/face-list.ts";
import { SHADE_LEVELS } from "../../worker/src/face-shade.ts";
import { html } from "../../worker/src/pages/html.ts";
import { proofCard } from "../../worker/src/pages/proof-card.ts";
import { page } from "./pages.ts";
import { faceOf } from "./picture.ts";
import type { StudioSetting } from "./setting.ts";
import { SOURCE_IMAGE_COPY } from "./source-image-script.ts";
import { markedPreview } from "./work-pages.ts";
import { APPEARANCES, wordsForAppearance } from "./work.ts";

const { widthPx, heightPx } = contract.submission;
const [short, long] = CHECK_ACCOUNTS;
const contexts = [
  ["standard", "標準卡"], ["desktop", "網頁桌機"], ["phone", "網頁手機"],
  ["link", "連結預覽圖"], ["small", "選卡縮圖"], ["comment", "留言小卡"],
] as const;

// Inert until the browser fills every image with a local URL.
const cards = html`<template id="cards">
<div class="controls">
<fieldset id="preview-account-choice">
<legend>預覽用的帳號</legend>
<label><input name="preview" type="radio" value="${short}" autocomplete="off" checked>短的帳號（@${short}）</label>
<label><input name="preview" type="radio" value="${long}" autocomplete="off"> ${long.length} 個字元的帳號（Threads 帳號的長度上限）</label>
<label><input name="preview" type="radio" value="custom" autocomplete="off">自己輸入</label>
<div id="preview-custom-field" hidden>
<label for="preview-account">Threads 帳號</label>
<div class="preview-account-row">
<span aria-hidden="true">@</span>
<input id="preview-account" type="text" pattern="${threadsFormat.text}" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="preview-account-count preview-account-error">
<span class="note" id="preview-account-count"></span>
</div>
<p class="note" id="preview-account-error" role="status" data-empty="請輸入帳號。" data-long="帳號最多 ${threadsFormat.max} 個字元。" data-format="帳號只能用小寫英文字母、數字、句點和底線。"></p>
</div>
</fieldset>
<fieldset>
<legend>預覽情境</legend>
<div class="preview-context-options">
${contexts.map(([value, label]) => html`<label><input type="radio" name="context" value="${value}" autocomplete="off"${value === "standard" ? " checked" : ""}>${label}</label>`)}
</div>
</fieldset>
</div>
<div id="stage" data-preview-part="standard">
<div class="preview-card-window">
<div class="preview-card-stage">
<div id="current"></div>
<p class="preview-face-credit">卡面：試作卡面　繪：@${short}</p>
</div>
</div>
<div class="preview-thumbnails" hidden>${markedPreview(html`<img alt="選卡縮圖">`, "preview-thumbnail")}</div>
<div class="comment" hidden>${markedPreview(html`<img alt="留言小卡">`, "preview-comment-face")}</div>
</div>
<fieldset>
<legend>字色和漸層</legend>
<div class="appearance-options">
${APPEARANCES.map(appearance => {
    const name = appearance === "ink" ? "墨色字" : `白字・${SHADE_LEVELS[appearance].label}`;
    const face = faceOf(wordsForAppearance(appearance));
    return html`<div class="appearance-option">
<div aria-hidden="true">${markedPreview(proofCard(checkWords(short), { face, picturePath: "" }), "live-card")}</div>
<label><input type="radio" name="appearance" value="${appearance}" autocomplete="off"${appearance === contract.shade.defaultLevel ? " checked" : ""}><span class="appearance-name">${name}</span></label>
</div>`;
  })}
</div>
</fieldset>
</template>`;

export function trialPage(setting: StudioSetting): string {
  return page(setting, "試作卡面", html`
<div class="trial">
<aside>
<p>試作的圖檔、轉檔結果、自訂帳號和設定只在這個瀏覽器中使用，不會傳送到伺服器。</p>
<p><strong>離開試作頁後不會留下草稿。</strong></p>
<p>試作只供預覽，不檢查文字對比，也不會用掉上傳次數。</p>
<p>投稿前，請先完成 Threads 帳號確認。要投稿，請另行上傳圖檔。</p>
<div id="return">
<a id="login" href="/login#trial-entry">返回</a>
<a id="signup" href="/signup#trial-entry">返回</a>
<a id="waiting" href="/#trial-entry">返回</a>
<a id="guidelines" href="/guidelines#trial-entry">返回</a>
</div>
</aside>
<div id="canvas">
<noscript>啟用 JavaScript 後才能試作卡面。</noscript>
<div class="file-settings">
<div id="drop">
<strong>把圖檔拖到這裡</strong>
<button id="choose" type="button" aria-describedby="formats" data-replace="換圖" disabled>選擇圖檔</button>
<input id="picture" type="file" accept="${Object.values(contract.sourceImage.formats).join(",")}" autocomplete="off" hidden>
<p class="note" id="formats">${SOURCE_IMAGE_COPY.note}<br>寬 ${widthPx}、高 ${heightPx} 像素，或長寬比相同的較大尺寸。</p>
</div>
<p id="status" role="status" class="note"></p>
<p id="error" role="alert" class="problem"></p>
</div>
${cards}
<div id="preview"></div>
</div>
</div>`, { trial: true });
}
