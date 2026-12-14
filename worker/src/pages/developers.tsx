// For developers: design/copy/developers.md. What is public, each item its
// name, its address in the monospace of an address (not a link: two are
// examples, three are directories) and what it is; what can be made of it,
// three side by side on a wide screen; and where the commitments are: the
// developer document on GitHub, which this page links to and does not
// repeat (#663).
//
// Section 2 ends with what a record checked: its `circuit` field, linked to
// the two files of the specification that say so (#711).
//
// The text of /llms.txt is in the same copy file and here too (`LLMS_TXT`):
// the same on every site, the production site's addresses in it.
import type { Document } from "./layout.ts";
import { fromReact } from "./react.ts";

/** Where the developer document is: the one place the commitments to developers are written (docs/developers.md). */
const DEVELOPER_DOCUMENT = "https://github.com/iamreal-tw/iamreal/blob/main/docs/developers.md";

/** Where the specification says what a record's `circuit` field is (#711). */
const SPEC_RECORD = "https://github.com/iamreal-tw/iamreal/blob/main/spec/record.md";
/** Where the specification says what each circuit checks (#711). */
const SPEC_PROOF_VERIFICATION = "https://github.com/iamreal-tw/iamreal/blob/main/spec/proof-verification.md";

export async function developersPage(): Promise<Document> {
  const content = await fromReact(
    <>
      <section className="intro">
        <h1 className="title">給開發者</h1>
        <p>證明紀錄、廢止清冊的存檔和宣告總覽都是公開的。任何人都可以用這些資料製作瀏覽器外掛、統計頁，或自己驗證證明紀錄，不需要申請或登入。</p>
      </section>
      <section className="published">
        <h2>公開了什麼</h2>
        <dl>
          <div><dt>島民證明</dt><dd><code>iamreal.tw/p/7K2Q9FM4XD</code></dd><dd>一張卡片現在宣告的帳號和上次過卡日。</dd></div>
          <div><dt>查詢頁</dt><dd><code>iamreal.tw/threads/@alice</code></dd><dd>現在宣告了這個 Threads 帳號的卡片。</dd></div>
          <div><dt>證明紀錄</dt><dd><code>data.iamreal.tw/proof-log/</code></dd><dd>每一次過卡寫入的紀錄和它的零知識證明，以及用來檢查紀錄有沒有被改過的雜湊清單和指紋檔。</dd></div>
          <div><dt>廢止清冊的存檔</dt><dd><code>data.iamreal.tw/crl/</code></dd><dd>從內政部下載的每一份廢止清冊的原始檔。</dd></div>
          <div><dt>宣告總覽</dt><dd><code>data.iamreal.tw/summary/</code></dd><dd>每天從證明紀錄算出一份，列出每張卡片宣告過的帳號和起訖日期，以及上次過卡日。</dd></div>
        </dl>
        <p>資料網域 <code>data.iamreal.tw</code> 的檔案，任何網站的頁面都可以在瀏覽器裡直接讀取。</p>
        <p className="limit">證明紀錄和宣告總覽記錄的是一張卡片（以匿名編號區分）在哪一天宣告了哪一個帳號，不說明誰控制那個帳號。</p>
        <p>證明紀錄裡的紀錄，不一定都由同一份電路檢查。一筆紀錄的證明檢查了什麼，以它的 <code>circuit</code> 欄位為準：這個欄位是驗證金鑰的 SHA-256 雜湊值，格式寫在 <a href={SPEC_RECORD}>spec/record.md</a>；每一份電路檢查的項目，列在 <a href={SPEC_PROOF_VERIFICATION}>spec/proof-verification.md</a>。你寫的程式讀取資料或重新驗證時，只接受能辨識的 <code>circuit</code>；遇到不能辨識的 <code>circuit</code>，不要把這一筆紀錄的證明當成已經驗證過。</p>
      </section>
      <section className="uses">
        <h2>可以做什麼</h2>
        <div className="use">
          <h3>瀏覽器外掛</h3>
          <p>最簡單的做法是在 Threads 的帳號旁邊放一個連結，連到查詢頁，不必下載任何資料。要直接顯示上次過卡日，可以每天下載一次宣告總覽，在自己的程式裡查；伺服器不會知道你查的是哪一個帳號。</p>
        </div>
        <div className="use">
          <h3>統計頁</h3>
          <p>在自己網站的頁面裡直接讀取宣告總覽和證明紀錄，不需要架設伺服器。</p>
        </div>
        <div className="use">
          <h3>獨立驗證</h3>
          <p>不想相信本網站算出的結果時，可以從證明紀錄自己重算。做法在「<a href="/verify">如何驗證證明紀錄</a>」。</p>
        </div>
      </section>
      <section className="document">
        <h2>開發者文件</h2>
        <p>對開發者的承諾、改動怎麼公布、下載和呈現時的建議，以及這些資料說明不了的事，都寫在 GitHub 上的開發者文件：<a href={DEVELOPER_DOCUMENT}>docs/developers.md</a></p>
      </section>
    </>,
  );
  return { title: "給開發者", kind: "developers", content };
}

/** /llms.txt (design/copy/developers.md, llms.txt; https://llmstxt.org/): where an AI assistant finds the developer document and the specification. */
export const LLMS_TXT = `# 島民證明 iamreal.tw

> 島民證明讓自然人憑證的持卡人，把一張卡片在 Threads 的名額公開宣告給一個帳號，並用零知識證明保護持卡人的身分。證明紀錄、廢止清冊的存檔和每天的宣告總覽都公開在 data.iamreal.tw，任何人都可以下載這些檔案，自己重算每張卡片的現況。

證明紀錄裡的紀錄，不一定都由同一份電路檢查。一筆紀錄的證明檢查了什麼，以它的 \`circuit\` 欄位為準：這個欄位是驗證金鑰的 SHA-256 雜湊值，格式寫在 [spec/record.md](https://raw.githubusercontent.com/iamreal-tw/iamreal/main/spec/record.md)；每一份電路檢查的項目，列在 [spec/proof-verification.md](https://raw.githubusercontent.com/iamreal-tw/iamreal/main/spec/proof-verification.md)。你寫的程式讀取資料或重新驗證時，只接受能辨識的 \`circuit\`；遇到不能辨識的 \`circuit\`，不要把這一筆紀錄的證明當成已經驗證過。

## 給開發者

- [給開發者](https://iamreal.tw/developers)：網站上的介紹，公開了什麼、可以做什麼
- [開發者文件](https://raw.githubusercontent.com/iamreal-tw/iamreal/main/docs/developers.md)：公開的網址和檔案、對開發者的承諾、怎麼下載、呈現時的建議、這些資料說明不了的事（繁體中文，Markdown）
- [規格](https://raw.githubusercontent.com/iamreal-tw/iamreal/main/spec/README.md)：紀錄的格式、紀錄規則、宣告總覽的唯一寫法（英文，Markdown）
`;
