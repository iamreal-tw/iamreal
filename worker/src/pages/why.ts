// Why a proof (/why): design/copy/why.md. The home page's 為什麼 and the
// three layers of its 一起能改變什麼, on a page of their own so that the home
// page can be shortened (#692); until it is, the home page has them too
// (home.ts, home.md).
//
// The page is of the home page's layer (docs/design/principles.md, 首頁和事實頁)
// and is laid out as the two sections are there: <body> has the home page's
// class too, so the style sheet's rules of the home page are its rules.
// Its name, the first line of section 1, is the <h1>, in the look of a kicker;
// section 2's first line is an <h2> in the same look.
import { type Html, html } from "./html.ts";
import type { Document } from "./layout.ts";

/** The link preview (why.md, 連結被貼出去時的預覽): the <title> is it followed by ｜島民證明. */
const TITLE = "為什麼需要島民證明？";

const CONTENT: Html = html`<section class="why">
<div class="in">
<div class="split">
<div class="head">
<h1 class="kicker">為什麼需要島民證明？</h1>
<p class="heading"><span class="line">我們看得見聲量，</span><span class="line">卻不一定看得清它的來源。</span></p>
<p class="lede">當一篇貼文有上千則留言，我們很難知道背後有多少不同的人參與。帳號可以被大量建立，聲量也可能受到協調操作。AI 只會讓這件事更便宜、更像真人。</p>
<p class="lede">我們可以立場不同、對社會議題有不同的看法。但知道彼此是同一國的人，討論才有意義。</p>
</div>
<ul class="cases">
<li class="case">
<p class="kind">一則「真心推薦」</p>
<blockquote>救命，這網站到底是在做功德還是怎樣<br>
居然到現在都沒什麼人推 ○○○<br>
專門幫你搞定英文搭配詞的神器，十萬多個單字全部免費刷到飽<br>
單字背一堆但組不起來的真的必試，趁它還沒被大家擠爆前先低調存起來</blockquote>
<p class="count">428 則留言</p>
<ul class="comments">
<li><i aria-hidden="true"></i>真的！我也在用，超好用</li>
<li><i aria-hidden="true"></i>先存起來 +1</li>
<li><i aria-hidden="true"></i>早知道就好了，謝分享</li>
</ul>
<p class="count"><span class="strip rings short" aria-hidden="true"></span>還有 425 則</p>
<p class="what">一則像真心推薦的行銷文案，下面一排附和的留言。</p>
</li>
<li class="case">
<p class="kind">一則「大家都不知道的真相」</p>
<blockquote>我一直以為大家都知道○○背後是誰在出錢，沒想到知道的人這麼少。</blockquote>
<p class="count">2,316 則留言</p>
<ul class="comments">
<li><i aria-hidden="true"></i>現在才知道，震驚到說不出話</li>
<li><i aria-hidden="true"></i>難怪最近越來越亂，原來有人在背後操作</li>
<li><i aria-hidden="true"></i>用 AI 查了一下，錢怎麼流的都查得到，大家自己去看</li>
</ul>
<p class="count"><span class="strip rings long" aria-hidden="true"></span>還有 2,313 則</p>
<p class="what">先說「大家都不知道」，再由一群講法各不相同的帳號接力補上「證據」，讓人覺得真相正在被揭開。</p>
</li>
</ul>
</div>
<p class="heading conclusion"><span class="line">我們需要更多可以驗證的資訊，</span><span class="line">而不只是猜測。</span></p>
</div>
</section>

<section class="together">
<div class="in">
<h2 class="kicker">我們一起，能改變什麼？</h2>
<div class="stack">
<div class="layer ground"><p class="when"><i></i>現在</p>
<b>查一個帳號有沒有台灣人背書</b>
<p>任何人都能查詢一個 Threads 帳號有沒有島民證明背書，也看得到每一張島民證明上次用自然人憑證確認是幾天前。</p></div>
<div class="layer up"><p class="when">之後</p>
<b>讓聲量更容易被檢視</b>
<p>任何人都能用本網站公開的資料開發服務或外掛，分析一則 Threads 貼文的留言裡，有島民證明的帳號比例。</p></div>
<div class="layer up"><p class="when">願景</p>
<b>真實台灣人的討論空間</b>
<p>其他網站可以整合或參考島民證明的技術，開設能驗證參與者持有自然人憑證的討論區，在不透露姓名、身分證字號的情況下，讓一張自然人憑證只能用來註冊一個帳號。</p></div>
</div>
<p class="closing">當更多人參與島民證明，它就有機會成為讓網路討論更容易被檢視的共同基礎。</p>
</div>
</section>`;

export function whyPage(): Document {
  return { title: TITLE, kind: "home why-page", content: CONTENT };
}
