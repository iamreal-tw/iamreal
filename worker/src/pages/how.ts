// How it works (/how): design/copy/how.md. A fact page in paragraphs for
// whoever wants to know how a proof works and how far to trust it, written
// for a curious reader rather than as a formal document (how.md, 寫法): what
// the card signs, how a proof shows a real card without showing whose, what
// is public, the two things anyone can check, and the nine limits; then
// three ways on. No button to get one (#713).
//
// Each section is laid out its own way (design/DESIGN.md, 版面): the card's
// two texts side by side, the two pictures (how.md, 示意圖), the two things
// as big numbers, the nine limits in two columns, each led by its first
// sentence in bold.
import { html } from "./html.ts";
import type { Document } from "./layout.ts";
import { sketch } from "./sketch.ts";

/** The link preview (how.md, 連結被貼出去時的預覽): the <title> is it followed by ｜島民證明. */
const TITLE = "島民證明如何運作";

/** Where the source is: the GitHub repository, as the foot's GitHub 原始碼. */
const GITHUB = "https://github.com/iamreal-tw/iamreal";

/** Picture 1 (how.md, 示意圖): the proof made on your device, checked by the server, written into the public proof log. */
const ROUTE = sketch(
  "route-picture",
  "證明怎麼送出去（示意）",
  "在你的手機或電腦上，卡片簽署，裝置產生零知識證明；帳號和零知識證明送到伺服器，伺服器檢查之後，寫入公開的證明紀錄，任何人都可以下載。",
  html`<div class="route">
<div class="stop"><span class="stop-name">你的手機或電腦</span><span class="drawn device"><span class="phone"></span><span class="citizen-card"><span class="chip"></span></span></span><span class="stop-does">卡片簽署，裝置產生零知識證明</span></div>
<div class="hop"><span class="hop-what">帳號和零知識證明</span></div>
<div class="stop"><span class="stop-name">伺服器</span><span class="drawn server"><i></i><i></i><i class="short"></i></span><span class="stop-does">檢查證明</span></div>
<div class="hop"><span class="hop-what">寫入</span></div>
<div class="stop"><span class="stop-name">證明紀錄</span><span class="drawn log"><span class="sheet"><i></i><i class="short"></i></span><span class="sheet"><i></i><i class="short"></i></span><span class="sheet"><i></i><i class="short"></i></span></span><span class="stop-does">永久公開，任何人都可以下載</span></div>
</div>`,
);

/** Picture 2 (how.md, 示意圖): one record of the proof log, @alice's, with what is not in it under it. */
const RECORD = sketch(
  "record-picture",
  "一筆證明紀錄（示意）",
  "一筆證明紀錄，寫著日期 2026-12-06、Threads 帳號 @alice、島民編號 7K2Q9FM4XD 開頭的一串字、一長串代表零知識證明的字，和幾項檢查用的資料。",
  html`<dl class="record-items">
<div><dt>日期</dt><dd>2026-12-06</dd></div>
<div><dt>Threads 帳號</dt><dd>@alice</dd></div>
<div><dt>島民編號</dt><dd class="code">7K2Q9FM4XD…</dd></div>
<div><dt>零知識證明</dt><dd class="code proof-text">pU3KGCUwux1tEyze1iN7LtkeP3IfyxlxF0SU1kk8nVw0YL4xIB5p/tqg7ui5mX9cfCmZ/a/lkyU81lSv…</dd></div>
<div><dt>檢查用的資料</dt><dd><span class="blank"></span><span class="blank short"></span></dd></div>
</dl>`,
  "裡面沒有姓名、身分證字號，也沒有憑證。",
);

const CONTENT = html`<section class="intro">
<h1 class="title">島民證明如何運作</h1>
<p>接下來說明島民證明怎麼運作，包括卡片、你的裝置和伺服器各自做了什麼，哪些資料會公開，以及島民證明的限制。</p>
<p>想知道更多細節，可以檢視我們公開的<a href="${GITHUB}">程式碼</a>和<a href="/proof-log">證明紀錄</a>。</p>
</section>
<section class="part signs">
<h2>卡片簽了什麼</h2>
<p>每次取得或更新島民證明，你的自然人憑證卡片會簽署兩段文字。</p>
<div class="texts">
<p>第一段是固定的文字。同一張卡片每次簽署這段文字，得到的簽章都一樣，島民編號就是從這個簽章算出來的。所以一張卡片只會有一個島民編號，而且只有持卡人算得出來。</p>
<p>第二段是你填的 Threads 帳號，加上伺服器這一次發出的一串亂數。亂數每次都不同，所以這段文字的簽章證明卡片是在這一次當場簽署的，不是拿以前的簽章重送。</p>
</div>
<p>卡片的私鑰存在晶片裡，拿不出來，所以每一次都需要卡片和 PIN 碼。</p>
</section>
<section class="part device">
<h2>怎麼確認是真的卡片，又看不出是誰</h2>
<p class="says">答案是「零知識證明」：它能向別人證明一件事是真的，卻不用把證據拿出來給對方看。</p>
<p>你的裝置讀取卡片上的自然人憑證，在裝置上產生一份零知識證明，內容大致是：「有一張內政部簽發給本國國民、還在效期內、沒有列在廢止清冊上的自然人憑證，簽署了上面那兩段文字。」伺服器檢查這份證明，就知道這件事是真的，但看不出是哪一張卡片，也看不到卡片上的姓名。</p>
${ROUTE}
<p>取得或更新島民證明時，你的姓名、憑證、卡片的簽章和 PIN 碼都只在你的裝置上使用，不會傳送到伺服器。用電腦和讀卡機時，本網站透過內政部的讀卡元件讀取卡片，和其他使用自然人憑證的網站相同。</p>
</section>
<section class="part public">
<h2>哪些資料會公開</h2>
<p>伺服器檢查證明沒有問題之後，把這一次的結果寫入證明紀錄。證明紀錄永久公開，只增加、不修改，任何人都可以下載。一筆紀錄大致像這樣：</p>
${RECORD}
<div class="texts">
<p>從證明紀錄看得出：某一天，有一張在效期內、不在當時廢止清冊上的自然人憑證對應了哪一個 Threads 帳號，以及同一張卡片以前對應過哪些帳號。看不出是哪一張卡片，也看不出持卡人是誰。</p>
<p>本網站每天公布一個「指紋」，代表到那一天為止的全部紀錄和它們的順序。保存了某一天指紋的人，查得出到那一天為止的紀錄有沒有被刪除或調換順序。</p>
</div>
<p>另外，伺服器會留下連線紀錄，頁面和 app 會傳送使用統計。這些資料不公開，項目和保存期限見<a href="/privacy">隱私權說明</a>。</p>
</section>
<section class="part verifiable">
<h2>任何人都可以自己檢查證明紀錄</h2>
<p>任何人都可以下載證明紀錄，用公開的程式重新檢查，確認兩件事：</p>
<ol class="two">
<li>每一筆紀錄都來自一張內政部簽發、當時在效期內、不在廢止清冊上的本國國民自然人憑證。</li>
<li>一張自然人憑證在 Threads 同一時間只對應一個帳號，改成別的帳號最多 5 次。</li>
</ol>
</section>
<section class="part limits">
<h2>島民證明的限制</h2>
<ul class="nine">
<li><strong>島民證明上寫的帳號，不一定是持卡人自己的帳號。</strong>島民證明的意思是：有人用一張自然人憑證，表示 Threads 的 @alice 是台灣人。我們規定持卡人只能填自己的帳號，但無法事先檢查，所以還是可能有人填上別人的帳號。@alice 的 Threads 個人檔案上如果放了這張島民證明的連結，就表示這個帳號的主人也承認這張島民證明。一張自然人憑證在 Threads 只能對應一個帳號，用在別人的帳號上，就不能同時用在自己的帳號上。</li>
<li><strong>取得島民證明的人，不一定是卡片的主人。</strong>島民證明只確認用的是一張真的自然人憑證；卡片可能被借用、出售或遺失。</li>
<li><strong>卡片後來被廢止，島民證明不會跟著改變。</strong>為了保持匿名，我們不知道每張島民證明背後是哪一張卡片，也就沒辦法事後持續檢查那張卡片是不是還有效。卡片被廢止之後，通常要幾小時、最長一天多，廢止清冊上才會有它。所以島民證明需要持卡人定期更新，建議至少每三個月一次。很久沒有更新的島民證明，卡片可能已經被廢止，例如掛失；也可能只是持卡人還沒更新。</li>
<li><strong>能讓你的卡片簽章的人，查得出這張卡片對應過哪些 Threads 帳號。</strong>例如拿到卡片和 PIN 碼的人，或在你插著卡、輸入 PIN 碼時要求卡片簽章的假網站、惡意程式。他們能讓卡片簽出那段固定的文字，算出同一個島民編號，再對照證明紀錄。卡片和 PIN 碼要像提款卡和密碼一樣保管好。</li>
<li><strong>卡片的金鑰將來如果被破解，拿得到你憑證的人就查得出你的卡片對應過哪些帳號。</strong>證明紀錄裡沒有姓名，也沒有憑證。要把紀錄對回某個人，得先有那個人的憑證（上面有姓名和公鑰），再用破解的金鑰替他的卡片簽出那段固定的文字，算出島民編號。所以風險來自拿得到你憑證的人，例如簽發憑證的內政部。內政部另外有公開的憑證查詢服務：憑證預設不公布；如果你設成公布，知道你姓名的人也查得到你的憑證。卡片上的 RSA 2048 位元金鑰目前沒有已知的破解方法。<a href="https://grca.nat.gov.tw/download/gpki_CP_v2.0.3.pdf">政府的憑證政策</a>建議自 2035 年 1 月 1 日起不再使用 RSA 金鑰；這是建議汰換的時間，不是預估被破解的時間。金鑰真的被破解時，所有使用自然人憑證的服務都會受影響，不只島民證明。證明紀錄永久公開，已經公開的紀錄無法撤回。</li>
<li><strong>將來有可能出現假的島民證明。</strong>如果證明用到的密碼技術被破解、程式有漏洞，或內政部的發證金鑰外洩，有人可能做出通過檢查的假島民證明；我們得知後，會暫停開放取得和更新島民證明。已經公開的證明，會不會因此洩漏你的憑證？我們用 AI 檢查了產生證明的程式，沒有找到會洩漏憑證的地方；這項檢查還沒有外部專家確認。</li>
<li><strong>從證明紀錄看得出你的自然人憑證大約何時簽發。</strong>紀錄裡寫著簽發這張憑證的內政部金鑰是第幾代。同一個島民編號前後兩筆紀錄的代數不同，就看得出這張憑證在這中間展期過。</li>
<li><strong>用電腦和讀卡機時，你的資料會經過內政部的讀卡元件。</strong>這個元件在你自己的電腦上執行，會經手自然人憑證、PIN 碼和簽章。我們沒有檢查過它會不會保存或傳送這些資料。</li>
<li><strong>島民證明的演算法還沒有經過外部專家審查。</strong>目前只由 AI 做過設計層面的檢查。</li>
</ul>
</section>
<section class="part next">
<h2>想知道更多</h2>
<ul class="ways">
<li><a href="/verify">如何驗證證明紀錄</a></li>
<li><a href="/developers">用島民證明開發服務</a></li>
<li><a href="${GITHUB}">GitHub 原始碼</a></li>
</ul>
</section>`;

export function howPage(): Document {
  return { title: TITLE, kind: "how", content: CONTENT };
}
