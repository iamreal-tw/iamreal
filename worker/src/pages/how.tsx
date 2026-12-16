// How it works (/how): design/copy/how.md. A fact page in paragraphs for
// whoever wants to know how a proof works and how far to trust it, written
// for a curious reader rather than as a formal document (how.md, 寫法): what
// the card signs, how a proof shows a real card without showing whose, what
// is public, the two things anyone can check, and what a proof proves and
// does not, told from the wrong reading first; then three ways on. No button
// to get one (#713).
//
// Each section is laid out its own way (design/DESIGN.md, 版面): the card's
// two texts side by side, the two pictures (how.md, 示意圖), the two things
// as big numbers; in section 6 the questions as small headings, the quiz's
// statements each marked (O) or (X) with why under it, and the points led by
// their first sentence in bold in two columns.
import type { Document } from "./layout.ts";
import { fromReact } from "./react.ts";
import { Sketch } from "./sketch.tsx";

/** The link preview (how.md, 連結被貼出去時的預覽): the <title> is it followed by ｜島民證明. */
const TITLE = "島民證明如何運作";

/** Where the source is: the GitHub repository, as the foot's GitHub 原始碼. */
const GITHUB = "https://github.com/iamreal-tw/iamreal";

/** Picture 1 (how.md, 示意圖): the proof made on your device, checked by the server, written into the public proof log. */
const ROUTE = (
  <Sketch kind="route-picture" title="證明怎麼送出去（示意）" told="在你的手機或電腦上，卡片簽署，裝置產生零知識證明；帳號和零知識證明送到伺服器，伺服器檢查之後，寫入公開的證明紀錄，任何人都可以下載。">
    <div className="route">
      <div className="stop"><span className="stop-name">你的手機或電腦</span><span className="drawn device"><span className="phone"></span><span className="citizen-card"><span className="chip"></span></span></span><span className="stop-does">卡片簽署，裝置產生零知識證明</span></div>
      <div className="hop"><span className="hop-what">帳號和零知識證明</span></div>
      <div className="stop"><span className="stop-name">伺服器</span><span className="drawn server"><i></i><i></i><i className="short"></i></span><span className="stop-does">檢查證明</span></div>
      <div className="hop"><span className="hop-what">寫入</span></div>
      <div className="stop"><span className="stop-name">證明紀錄</span><span className="drawn log"><span className="sheet"><i></i><i className="short"></i></span><span className="sheet"><i></i><i className="short"></i></span><span className="sheet"><i></i><i className="short"></i></span></span><span className="stop-does">永久公開，任何人都可以下載</span></div>
    </div>
  </Sketch>
);

/** Picture 2 (how.md, 示意圖): one record of the proof log, @alice's, with what is not in it under it. */
const RECORD = (
  <Sketch kind="record-picture" title="一筆證明紀錄（示意）" told="一筆證明紀錄，寫著日期 2026-12-06、Threads 帳號 @alice、島民編號 7K2Q9FM4XD 開頭的一串字、一長串代表零知識證明的字，和幾項檢查用的資料。" note="裡面沒有姓名、身分證字號，也沒有憑證。">
    <dl className="record-items">
      <div><dt>日期</dt><dd>2026-12-06</dd></div>
      <div><dt>Threads 帳號</dt><dd>@alice</dd></div>
      <div><dt>島民編號</dt><dd className="code">7K2Q9FM4XD…</dd></div>
      <div><dt>零知識證明</dt><dd className="code proof-text">pU3KGCUwux1tEyze1iN7LtkeP3IfyxlxF0SU1kk8nVw0YL4xIB5p/tqg7ui5mX9cfCmZ/a/lkyU81lSv…</dd></div>
      <div><dt>檢查用的資料</dt><dd><span className="blank"></span><span className="blank short"></span></dd></div>
    </dl>
  </Sketch>
);

const CONTENT = (
  <>
    <section className="intro">
      <h1 className="title">島民證明如何運作</h1>
      <p>接下來說明島民證明怎麼運作，包括卡片（自然人憑證）、你的裝置（手機或電腦）和伺服器各自做了什麼，哪些資料會公開，以及島民證明證明了什麼、有哪些限制。</p>
      <p>想知道更多細節，可以檢視我們公開的<a href={GITHUB}>程式碼</a>和<a href="/proof-log">證明紀錄</a>。</p>
    </section>
    <section className="part signs">
      <h2>卡片簽了什麼</h2>
      <p>每次取得或更新島民證明，你的自然人憑證卡片會簽署兩段文字。</p>
      <div className="texts">
        <p>第一段是固定的文字。同一張卡片每次簽署這段文字，得到的簽章都一樣，島民編號就是從這個簽章算出來的。所以一張卡片只會有一個島民編號，而且只有持卡人算得出來。</p>
        <p>第二段是你填的 Threads 帳號，加上伺服器發出的一串亂數。亂數每次都不同，所以這段文字的簽章證明卡片是在這一次簽署的，不是拿以前的簽章重送。</p>
      </div>
      <p>卡片的私鑰存在晶片裡，拿不出來，所以每一次都需要卡片和 PIN 碼。</p>
    </section>
    <section className="part device">
      <h2>怎麼確認島民證明是真的，又看不出是誰的自然人憑證</h2>
      <p className="says">答案是密碼學技術「零知識證明」：它能向別人證明一件事是真的，卻不用把原始證據拿出來給對方看。</p>
      <p>你的裝置讀取卡片上的自然人憑證，拿到卡片的簽章之後，會在裝置上產生一份零知識證明，內容大致是：「有一張內政部簽發給本國國民、還在效期內、沒有列在廢止清冊上的自然人憑證，簽署了上面那兩段文字。」伺服器檢查這份證明，就能知道這件事是真的，但看不出是哪一張卡片，也看不到卡片上的姓名、卡號。</p>
      {ROUTE}
      <p>取得或更新島民證明時，你的姓名、憑證和卡片的簽章只在你的裝置上使用，PIN 碼只送給卡片（用電腦時經過內政部的讀卡元件）；這些都不會傳送到伺服器。用電腦和讀卡機時，本網站透過內政部的讀卡元件讀取卡片，和其他使用自然人憑證的網站相同。</p>
    </section>
    <section className="part public">
      <h2>哪些資料會公開</h2>
      <p>伺服器確認證明通過檢查後，把這一次的結果寫入證明紀錄。證明紀錄永久公開，只增加、不修改，任何人都可以下載、查核。一筆紀錄大致像這樣：</p>
      {RECORD}
      <div className="texts">
        <p>從證明紀錄看得出：某一天，有一張在效期內、不在當時廢止清冊上的自然人憑證對應了哪一個 Threads 帳號，以及同一張卡片以前對應過哪些帳號。但看不出是哪一張自然人憑證，也看不出持卡人是誰。</p>
        <p>本網站每天公布一個「指紋」，代表到那一天為止的全部紀錄和它們的順序。任何人都能把某一天的指紋存下來，之後拿它和證明紀錄比對，查出到那一天為止的紀錄有沒有被刪除或調換順序。</p>
      </div>
      <p>另外，伺服器會留下連線紀錄，頁面和 app 會傳送使用統計。這些資料不公開，項目和保存期限見<a href="/privacy">隱私權說明</a>。</p>
    </section>
    <section className="part verifiable">
      <h2>任何人都可以自己檢查證明紀錄</h2>
      <p>任何人都可以下載證明紀錄，用公開的程式重新檢查，確認兩件事：</p>
      <ol className="two">
        <li>每一筆紀錄都來自一張內政部簽發、當時在效期內、不在廢止清冊上的本國國民自然人憑證。</li>
        <li>一張自然人憑證同一時間只對應一個 Threads 帳號，而且最多只能改成別的 Threads 帳號 5 次。</li>
      </ol>
    </section>
    <section className="part proves">
      <h2>島民證明證明了什麼</h2>
      <h3>假設有一張島民證明，Threads 帳號寫著 @alice，下列敘述何者正確？</h3>
      <ul className="quiz">
        <li className="right"><p className="statement"><span className="mark">(O)</span> 有人用一張內政部簽發給本國國民的自然人憑證，表示 Threads 的 @alice 是台灣人</p><p>關於 @alice，島民證明只說了這件事。零知識證明讓人確認用的是一張真的自然人憑證，卻看不出是哪一張、是誰的。用卡片的人也不一定是卡片的主人：卡片可能被借用、出售或遺失。</p></li>
        <li><p className="statement"><span className="mark">(X)</span> alice 是台灣人</p><p>島民證明只說「有人這樣表示」。我們規定只能填自己的帳號，但無法事先檢查，所以可能有人填上 @alice。不過一張自然人憑證在 Threads 只能對應一個帳號，用在別人的帳號上，就不能同時用在自己的帳號上。</p></li>
        <li><p className="statement"><span className="mark">(X)</span> alice 是一個真人</p><p>alice 可能是真人，也可能是 AI，或把帳號交給 AI 經營；也可能是別人填上了 @alice。</p></li>
        <li><p className="statement"><span className="mark">(X)</span> alice 有自然人憑證</p><p>你無法判斷。用的卡片可能是別人的，也可能是別人填上了 @alice。</p></li>
        <li><p className="statement"><span className="mark">(X)</span> alice 知道這張島民證明</p><p>取得這張島民證明的人，可能不是 alice。alice 承不承認這張島民證明，看下一題。</p></li>
        <li><p className="statement"><span className="mark">(X)</span> 寫著 @alice 的島民證明只有一張</p><p>任何人都能用自己的自然人憑證取得一張寫著 @alice 的島民證明，我們無法事先檢查帳號是誰的，所以同一個帳號可能有好幾張島民證明。</p></li>
      </ul>
      <h3>假設出現了兩張都寫著 @alice 的島民證明，哪一張是 alice 承認的？</h3>
      <p>光看島民證明本身無法判斷，因為兩張都通過檢查。要看 @alice 的 Threads 個人檔案：放了哪一張島民證明的連結，就表示 alice 承認哪一張；另一張沒有得到 alice 的承認。</p>
      <h3>如果從島民證明看不出 alice 是不是台灣人、是不是真人，那島民證明有什麼用？</h3>
      <ul className="points">
        <li>建立 Threads 帳號不需要自然人憑證，但要有一萬張島民證明，得先有一萬張本國國民的自然人憑證。</li>
        <li>一張自然人憑證在 Threads 同一時間只對應一個帳號，最多只能改 5 次，每一次都永久公開。同一個島民編號的紀錄都來自同一張卡片，看得出這張卡片前後對應過哪些帳號。</li>
        <li>在自己的 Threads 個人檔案放上島民證明的連結，等於告訴大家：「有人用一張本國國民的自然人憑證，表示我是台灣人；這張自然人憑證在 Threads 唯一的名額就給了我這個帳號。」要同時假造很多這樣的帳號，每一個帳號都得用上一張不同的自然人憑證。</li>
        <li>使用的人越多，一串留言裡個人檔案放了島民證明連結的帳號就越多，大家看留言時就多一份可以查證的資訊。</li>
      </ul>
      <h3>如果島民證明用到的密碼技術被破解，我的個資會洩漏嗎？</h3>
      <p>要看被破解的是哪一種。和這個問題有關的密碼技術有兩種：</p>
      <ul className="leads">
        <li><strong>卡片上的 RSA 金鑰被破解：拿得到你憑證的人，查得出你的卡片對應過哪些帳號。</strong>證明紀錄裡沒有姓名，也沒有憑證。要把紀錄對回某個人，得先有那個人的憑證（上面有姓名和公鑰），再用破解的私鑰替他的卡片簽出那段固定的文字，算出島民編號。所以風險來自拿得到你憑證公鑰的人，例如簽發憑證的內政部。內政部另外有公開的憑證查詢服務：憑證預設不公布；如果你設成公布，知道你姓名的人也查得到你的憑證。卡片上的 RSA 2048 位元金鑰目前沒有已知的破解方法。<a href="https://grca.nat.gov.tw/download/gpki_CP_v2.0.3.pdf">政府的憑證政策</a>建議自 2035 年 1 月 1 日起不再使用 RSA 金鑰；這是建議汰換的時間，不是預估被破解的時間。金鑰真的被破解時，所有使用自然人憑證的服務都會受影響，不只島民證明。</li>
        <li><strong>零知識證明用到的橢圓曲線被破解：可能出現假的島民證明（見下一題）；照設計，已經公開的證明不會因此洩漏你的憑證。</strong>證明裡不公開的資料，由產生證明時抽的亂數遮住；照設計，這種遮法即使橢圓曲線被破解、算力再強，也看不穿。我們用 AI 檢查了產生證明的程式，沒有找到會洩漏憑證的地方；這項檢查還沒有外部專家確認。</li>
      </ul>
      <h3>有沒有可能出現假的島民證明？</h3>
      <p>有可能，在下面三種情況：證明用到的密碼技術被破解、產生或檢查證明的程式有漏洞，或內政部發證用的金鑰外洩。這時有人可能做出通過檢查的假島民證明，而且從證明紀錄分不出哪幾張是假的。</p>
      <p>我們得知後，會先暫停開放取得和更新島民證明，再依問題的性質決定怎麼處理，例如把出問題的那一版程式產生的紀錄或全部的紀錄一起作廢，或讓所有人重新取得島民證明（每張卡片會換成新的島民編號）。我們不會只挑某幾筆紀錄作廢，因為別人無法檢查我們挑得對不對。</p>
      <h3>為什麼建議每三個月要更新島民證明？</h3>
      <ul className="points">
        <li>卡片後來被廢止，島民證明不會跟著改變。為了保持匿名，我們不知道每張島民證明背後是哪一張卡片，也就沒辦法事後持續檢查那張卡片的憑證有沒有列進廢止清冊。卡片被廢止之後，通常要幾小時、最長一天多，廢止清冊上才會列出這張憑證。</li>
        <li>所以島民證明需要持卡人定期更新，證明這張憑證還不在廢止清冊上，建議至少每三個月一次。很久沒有更新的島民證明，卡片可能已經被廢止，例如掛失；也可能只是持卡人還沒更新。</li>
      </ul>
      <h3>其他限制</h3>
      <ul className="leads">
        <li><strong>能讓你的卡片簽章的人，查得出這張卡片對應過哪些 Threads 帳號。</strong>例如拿到卡片和 PIN 碼的人，或在你插著卡、輸入 PIN 碼時要求卡片簽章的假網站、惡意程式。他們能讓卡片簽出那段固定的文字，算出同一個島民編號，再對照證明紀錄。卡片和 PIN 碼要像提款卡和密碼一樣保管好。</li>
        <li><strong>從證明紀錄看得出你的自然人憑證大約何時簽發。</strong>紀錄裡寫著簽發這張憑證的內政部金鑰是第幾代。同一個島民編號前後兩筆紀錄的代數不同，就看得出這張憑證在這中間展期過。</li>
        <li><strong>用電腦和讀卡機時，你的資料會經過內政部的讀卡元件。</strong>這個元件在你自己的電腦上執行，會經手自然人憑證、PIN 碼和簽章。我們沒有檢查過它會不會保存或傳送這些資料。</li>
        <li><strong>島民證明的演算法還沒有經過外部專家審查。</strong>目前只由 AI 做過設計層面的檢查。</li>
      </ul>
    </section>
    <section className="part next">
      <h2>想知道更多</h2>
      <ul className="ways">
        <li><a href="/verify">如何驗證證明紀錄</a></li>
        <li><a href="/developers">用島民證明開發服務</a></li>
        <li><a href={GITHUB}>GitHub 原始碼</a></li>
      </ul>
    </section>
  </>
);

export async function howPage(): Promise<Document> {
  return { title: TITLE, kind: "how", content: await fromReact(CONTENT) };
}
