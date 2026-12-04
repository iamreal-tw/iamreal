// How it works (/how): design/copy/how.md. A fact page in paragraphs for
// whoever wants to know how a proof works and how far to trust it: what the
// card signs, what the device works out, what goes into the proof log, the
// two things anyone can verify, and the nine things a proof cannot
// guarantee; then three ways on. No button to get one (#713).
//
// Each section is laid out its own way (design/DESIGN.md, 版面): the card's
// two texts side by side, the fields of a record as rows, the two things as
// big numbers, the nine things in two columns, each led by its first
// sentence in bold.
import { html } from "./html.ts";
import type { Document } from "./layout.ts";

/** The link preview (how.md, 連結被貼出去時的預覽): the <title> is it followed by ｜島民證明. */
const TITLE = "島民證明如何運作";

/** Where the source is: the GitHub repository, as the foot's GitHub 原始碼. */
const GITHUB = "https://github.com/iamreal-tw/iamreal";

const CONTENT = html`<section class="intro">
<h1 class="title">島民證明如何運作</h1>
<p>這一頁說明取得一張島民證明時，卡片、你的裝置和伺服器各自做了什麼，哪些資料會公開，以及島民證明無法保證的事。程式碼、規格和證明紀錄都是公開的；下面講到程式和證明紀錄的部分，都可以對照檢查。</p>
</section>
<section class="part signs">
<h2>卡片簽署兩段文字</h2>
<p>每次取得或更新島民證明，卡片會簽署兩段文字。</p>
<div class="texts">
<p>第一段是固定的文字。同一張卡片每次簽署這段文字，得到的簽章都相同，島民編號就是從這個簽章算出來的，所以一張卡片只有一個島民編號，而且只有持卡人算得出來。</p>
<p>第二段每次都不同，由伺服器當次發出的題目和你填的帳號算出。卡片簽署這一段，證明卡片當下在場，也把帳號寫進證明裡。</p>
</div>
<p>卡片的私鑰無法從卡片裡取出，所以每一次都需要卡片和 PIN 碼。</p>
</section>
<section class="part device">
<h2>你的裝置產生一份零知識證明</h2>
<p class="says">你的裝置讀取卡片上的憑證，下載內政部簽署的廢止清冊，自行驗證清冊的簽章，然後產生一份零知識證明（zero-knowledge proof）。這份證明說的是：有一張卡片簽署了上面那兩段文字，這張卡片上的本國國民自然人憑證由內政部簽發、在效期內、不在廢止清冊上。</p>
<p>取得或更新島民證明時，自然人憑證的內容（包括姓名、憑證序號和公鑰）、卡片的簽章和 PIN 碼只在你的裝置上使用，不會傳送到伺服器。PIN 碼只在記憶體中停留到不需要再傳送給卡片為止；用 app 時，離開 app 或鎖上手機就會清除。</p>
<p>用電腦和讀卡機時，本網站透過內政部的讀卡元件讀取卡片上的自然人憑證、請卡片簽章，和其他使用自然人憑證的網站相同。元件在你自己的電腦上執行，會經手自然人憑證、PIN 碼、要簽署的內容和簽章。</p>
</section>
<section class="part written">
<h2>寫入證明紀錄的資料</h2>
<p>你的裝置送出證明，伺服器驗證之後，把下列資料寫入證明紀錄：</p>
<ul class="fields">
<li><strong>帳號</strong>：島民證明上寫的 Threads 帳號；停用島民證明時，這一項是空的</li>
<li><strong>島民編號</strong>：這張卡片在證明紀錄中的編號</li>
<li><strong>題目</strong>：伺服器為這一次取得或更新發出的一次性亂數，其中包含當天的日期</li>
<li><strong>發證金鑰是第幾代</strong>：這張自然人憑證由內政部第二代或第三代的發證金鑰簽發</li>
<li><strong>廢止清冊的樹根</strong>：代表這一次取得或更新所用的那一份廢止清冊</li>
<li>零知識證明，以及它用的是哪一版電路</li>
</ul>
<p>每一筆紀錄另外帶有它在證明紀錄中的序號，以及卡片簽署的那一段固定文字。</p>
<p>送出證明時，伺服器另外會留下一筆連線紀錄；頁面和 app 也會傳送使用統計。這些資料不公開，項目和保存期限見<a href="/privacy">隱私權說明</a>。</p>
</section>
<section class="part public">
<h2>證明紀錄永久公開</h2>
<div class="texts">
<p>寫入證明紀錄的資料會原樣公開。證明紀錄只增加、不修改，任何人都可以下載。本網站每天公布一個指紋，涵蓋到公布那一刻為止的全部紀錄和它們的順序；保存了某一天指紋的人，查得出那一天以前的紀錄有沒有被刪除或調換順序。</p>
<p>從證明紀錄看得到：某一天，有一張在效期內、不在當時廢止清冊上的自然人憑證對應了哪一個 Threads 帳號，以及同一張卡片以前對應過哪些帳號。看不出是哪一張卡片，也看不出持卡人是誰。</p>
</div>
</section>
<section class="part verifiable">
<h2>任何人都可以驗證兩件事</h2>
<p>下載證明紀錄，用公開的程式驗證。驗證通過，表示：</p>
<ol class="two">
<li>每一筆紀錄都來自一張內政部簽發、當時在效期內、不在廢止清冊上的本國國民自然人憑證。</li>
<li>一張自然人憑證在 Threads 同一時間只對應一個帳號，改成別的帳號沒有超過 5 次。</li>
</ol>
<p>驗證不需要經過我們。我們自己也每天用同一支程式驗證一次；它和伺服器的程式是分開寫成的兩份實作。只有驗證證明本身的那一段，兩邊用的是同一套 Barretenberg 程式。</p>
</section>
<section class="part limits">
<h2>島民證明無法保證的事</h2>
<ul class="nine">
<li><strong>帳號是誰的。</strong>沒有人檢查帳號屬於誰，所以本網站無法阻止有人填上別人的帳號。帳號主人是否承認，要看他的 Threads 個人檔案上有沒有這張島民證明的連結。</li>
<li><strong>使用卡片的人是不是卡片上的那個人。</strong>卡片可能被借用、出售或遺失。</li>
<li><strong>取得或更新島民證明那一天之後的事。</strong>證明確認的是那一天卡片上的自然人憑證在效期內，而且不在當時所用的廢止清冊上；清冊比實際的廢止晚幾小時到幾天。之後卡片上的自然人憑證是否被廢止，要等下一次更新島民證明才知道。</li>
<li><strong>對拿得到卡片的人保密。</strong>能讓這張卡片簽章的人，例如取得卡片和 PIN 碼的人，算得出同一個島民編號，再對照證明紀錄，就查得出這張卡片對應過哪些帳號。</li>
<li><strong>永久的匿名。</strong>從證明紀錄查不出是哪一張卡片，前提是卡片上的 RSA 2048 位元金鑰目前沒有已知的破解方法。證明紀錄永久公開；金鑰將來如果被破解，持有那張憑證公鑰的人（例如簽發憑證的內政部）就能查出它對應過哪些帳號。<a href="https://grca.nat.gov.tw/download/gpki_CP_v2.0.3.pdf">政府的憑證政策</a>建議用戶自 2035 年 1 月 1 日起不再使用 RSA 金鑰。這是建議汰換的時間，不是預估被破解的時間。</li>
<li><strong>永遠分得出真假。</strong>島民證明能通過驗證，靠的是證明所使用的密碼技術目前沒有已知的破解方法。這些技術將來如果被破解，就可能出現通過驗證的假島民證明；我們得知後會暫停開放取得和更新島民證明。</li>
<li><strong>隱藏自然人憑證大約何時簽發。</strong>紀錄裡看得出發證金鑰是第幾代；同一個島民編號前後兩筆紀錄的發證金鑰換了代，就看得出這張自然人憑證在這兩筆紀錄之間展期過。</li>
<li><strong>內政部讀卡元件的行為。</strong>我們沒有檢查過這個元件會不會保存或傳送它經手的資料。</li>
<li><strong>島民證明的演算法是否經過外部專家的審查。</strong>這套演算法由 AI 做過設計層面的檢查，還沒有外部的專家審查過。</li>
</ul>
</section>
<section class="part next">
<h2>接下來可以看</h2>
<ul class="ways">
<li><a href="/verify">如何驗證證明紀錄</a></li>
<li><a href="/developers">用島民證明開發服務</a></li>
<li><a href="${GITHUB}">GitHub 原始碼</a></li>
</ul>
</section>`;

export function howPage(): Document {
  return { title: TITLE, kind: "how", content: CONTENT };
}
