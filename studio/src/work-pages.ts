// The pages of a designer's works (#769): the designer's own page once the
// account is approved, and the page of one work. Their words are
// design/copy/studio.md's ("核准之後", "一件作品", "作品的錯誤訊息"), line for line
// (test/copy.test.ts).
import { CHECK_ACCOUNTS, CONTRAST_LEAST, contrastShown, leastOf, tooFaint } from "../../worker/src/face-check.ts";
import { FACE_HEIGHT, FACE_MOST_BYTES, FACE_WIDTH, NAME_MOST } from "../../worker/src/face-list.ts";
import type { WordBlock } from "../../worker/src/pages/card-image.ts";
import { Html, html } from "../../worker/src/pages/html.ts";
import type { PngRefusal } from "../../worker/src/png-read.ts";
import type { Account } from "./account.ts";
import { accountPart, page } from "./pages.ts";
import type { StudioSetting } from "./setting.ts";
import { SUBJECTS, UPLOADS_PER_DAY, type UploadRefusal, WORKS_MOST, type Work, type WorkFields } from "./work.ts";

const MEGABYTES = FACE_MOST_BYTES / 1024 / 1024;

/** Why a work was not added or changed, as the page says it. */
export const WORK_PROBLEMS = {
  no_file: "請選擇圖檔。",
  too_large: `圖檔超過 ${MEGABYTES} MB，請縮小檔案之後再上傳。`,
  not_png: "這個檔案不是完整的 PNG，請重新輸出成 PNG。",
  size: `圖的尺寸不是寬 ${FACE_WIDTH}、高 ${FACE_HEIGHT} 像素，請改成這個尺寸之後再輸出。`,
  format: "無法讀取這種 PNG，請輸出成 8 位元的 RGB 或 RGBA，不要選交錯（interlaced）。",
  transparent: "圖上有透明的地方。卡面要鋪滿整張卡，請填滿之後再輸出。",
  damaged: "無法讀取這個圖檔，檔案可能已經損壞，請重新輸出。",
  works: `還沒上架的作品已經有 ${WORKS_MOST} 件。請先刪除一件，才能再上傳新的作品。`,
  studio_full: "設計師後台存放作品的空間已經滿了，目前無法上傳新的作品。請寫信到隱私權說明上的聯絡信箱告訴我們。",
  uploads: `今天已經上傳 ${UPLOADS_PER_DAY} 次，達到每天的上限，請明天再上傳。`,
  busy: "同時上傳的人太多，請過一分鐘再上傳。",
  name: `作品的名稱最多 ${NAME_MOST} 個字，不能換行。`,
  confirm: "請先勾選「確定刪除這件作品」。",
} as const satisfies Record<PngRefusal | UploadRefusal, string> & Record<string, string>;
export type WorkProblem = keyof typeof WORK_PROBLEMS;

/** The problem on a page; where it says 隱私權說明, that links to the site's. */
function problemOf(setting: StudioSetting, problem: WorkProblem | null): Html {
  if (problem === null) return new Html("");
  const [before = "", after] = WORK_PROBLEMS[problem].split("隱私權說明");
  return html`<p class="problem" role="alert">${before}${after === undefined ? "" : html`<a href="https://${setting.site}/privacy">隱私權說明</a>${after}`}</p>`;
}

/** Where the template for a face's artist is (design/face-template/, #724): the PSD to be downloaded, and the directory with the other files and what they are. */
export const TEMPLATE = {
  psd: "https://github.com/iamreal-tw/iamreal/raw/main/design/face-template/face-template.psd",
  all: "https://github.com/iamreal-tw/iamreal/tree/main/design/face-template",
} as const;

/** The field that takes a picture. `id` tells two of a page apart. */
const pictureField = (id: string): Html => html`<label for="${id}">圖檔</label>
<input id="${id}" name="picture" type="file" accept="image/png" required aria-describedby="${id}-note">
<p class="note" id="${id}-note">PNG，sRGB，寬 ${FACE_WIDTH}、高 ${FACE_HEIGHT} 像素，最大 ${MEGABYTES} MB。圖檔不含卡上的字和記號，也不切圓角。</p>`;

/** What a work is called while it has no name. */
const nameOf = (work: Work): string => (work.name === "" ? "還沒有名稱的作品" : work.name);

const canBeRead = (work: Work): boolean => tooFaint(work.contrasts).length === 0;

/** The designer's own page (`/`) once the account is approved: the form that uploads a work, the works, the account (design/copy/studio.md, "核准之後"). */
export function deskPage(setting: StudioSetting, account: Account, works: readonly Work[], problem: WorkProblem | null = null): string {
  // An account with as many works as it may have gets no form, and the page says why.
  const full = works.length >= WORKS_MOST;
  return page(
    setting,
    "設計師後台",
    html`${problemOf(setting, full ? "works" : problem)}
<section>
<h2>上傳卡面</h2>
<p>上傳之後，你會看到卡面配上字的預覽，以及卡上的字是否讀得清楚的檢查結果。</p>
${full ? new Html("") : html`<form method="post" action="/works" enctype="multipart/form-data">
${pictureField("picture")}
<button type="submit">上傳</button>
</form>`}
<p>還沒開始畫？請下載樣板：<a href="${TEMPLATE.psd}">分層的 PSD</a>、<a href="${TEMPLATE.all}">其他格式和說明</a></p>
</section>
<section>
<h2>你的作品</h2>
<p>還沒上架的作品：${works.length} 件，最多 ${WORKS_MOST} 件。</p>
${works.length === 0 ? new Html("") : html`<ul class="works">
${works.map((w) => html`<li><a href="/works/${w.id}"><img src="/works/${w.id}/thumbnail.png" alt="" width="180" height="114"><span>${nameOf(w)}</span></a>
<p class="note">${canBeRead(w) ? "草稿，字和記號都清楚" : "草稿，有字或記號不清楚"}</p></li>`)}
</ul>`}
</section>
<section>
<h2>帳號</h2>
${accountPart(account)}
</section>`,
  );
}

/** What each block of the card's words is called. */
const BLOCKS: Readonly<Record<WordBlock, string>> = { mark: "左上角記號裡的台灣島", name: "左上角的「島民證明」", ordinal: "右上角的「第 N 張」", signed: "右上角的日期", say: "帳號名稱上方的那一句話", account: "帳號名稱" };

/** How well the words can be read on a work: one sentence, or each block that cannot be, how far it is from CONTRAST_LEAST and what can be done. */
function checked(work: Work): Html {
  const faint = tooFaint(leastOf(work.contrasts));
  if (faint.length === 0) return html`<p>卡上的字和記號都清楚，和後面的圖的對比都達到 ${CONTRAST_LEAST} 以上。</p>`;
  const [picture, words, island] = work.ink === "light" ? ["太亮", "白色的字", "淺色的島"] : ["太暗", "墨色的字", "墨色的島"];
  return html`<div class="problem" role="status">
<p>下列的字或記號不清楚，位置在預覽上用紅框標示：</p>
<ul>
${faint.map((c) => html`<li>${BLOCKS[c.block]}後面的圖${picture}，${c.block === "mark" ? `${island}看` : `${words}讀`}不清楚（對比 ${contrastShown(c.contrast)}，要 ${CONTRAST_LEAST} 以上）。</li>`)}
</ul>
<p>你可以換字的顏色${work.ink === "light" && !work.shade ? "、加上漸層" : ""}，或修改圖檔之後再換圖。</p>
</div>`;
}

/** The page of a work (`/works/<ID>`; design/copy/studio.md, "一件作品"). `typed` is what a form sent that is not taken, to show again. */
export function workPage(setting: StudioSetting, work: Work, problem: WorkProblem | null = null, typed: WorkFields = work): string {
  const [short, long] = CHECK_ACCOUNTS;
  // The address of a preview changes with the work, so that a browser never shows the one before.
  const preview = (which: "short" | "long", account: string, says: string): Html => html`<figure>
<img src="/works/${work.id}/${which}.png?v=${work.revision}" alt="用這張圖當卡面、帳號是 @${account} 的島民證明卡" width="1200" height="630">
<figcaption class="note">${says}</figcaption>
</figure>`;
  const ink = (value: Work["ink"], says: string): Html => html`<label class="check"><input type="radio" name="ink" value="${value}"${new Html(typed.ink === value ? " checked" : "")}> ${says}</label>`;
  return page(
    setting,
    nameOf(work),
    html`${problemOf(setting, problem)}
${checked(work)}
<div class="previews">
${preview("short", short, "短的帳號")}
${preview("long", long, `${long.length} 個字元的帳號（Threads 帳號的長度上限）`)}
</div>
<p class="note">卡上的帳號、「第 N 張」和日期都是例子。</p>
<form method="post" action="/works/${work.id}">
<label for="name">名稱</label>
<input id="name" name="name" type="text" autocomplete="off" value="${typed.name}" aria-describedby="name-note">
<p class="note" id="name-note">作品上架時顯示的名稱，最多 ${NAME_MOST} 個字。</p>
<fieldset>
<legend>字的顏色</legend>
${ink("light", "白色")}
${ink("dark", "墨色（接近黑色）")}
</fieldset>
<fieldset>
<legend>漸層</legend>
<label class="check"><input type="checkbox" name="shade" value="yes"${new Html(typed.shade ? " checked" : "")}> 在白色的字後面加一層深色的漸層</label>
<p class="note">畫卡片時，漸層加在圖和字的中間，不會改動你的圖檔。墨色的字後面沒有漸層。</p>
</fieldset>
<fieldset>
<legend>分類</legend>
<p class="note">這張圖畫的是什麼？可複選。</p>
${Object.entries(SUBJECTS).map(([code, says]) => html`<label class="check"><input type="checkbox" name="subject" value="${code}"${new Html((typed.subjects as readonly string[]).includes(code) ? " checked" : "")}> ${says}</label>`)}
</fieldset>
<button type="submit">儲存</button>
<p class="note">儲存之後，預覽和檢查的結果會跟著更新。</p>
</form>
<section>
<h2>換圖</h2>
<p>換一張圖之後，名稱、字的顏色、漸層和分類都不變。</p>
<form method="post" action="/works/${work.id}/picture" enctype="multipart/form-data">
${pictureField("picture")}
<button type="submit" class="quiet">換圖</button>
</form>
</section>
<section>
<h2>刪除</h2>
<p>刪除之後無法恢復。</p>
<form method="post" action="/works/${work.id}/delete">
<label class="check"><input type="checkbox" name="confirm" value="yes" required> 確定刪除這件作品</label>
<button type="submit" class="quiet">刪除</button>
</form>
</section>
<p><a href="/">回到設計師後台</a></p>`,
  );
}
