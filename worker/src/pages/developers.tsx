// design/copy/developers.md: examples, public data and one optional prompt.
// The commitments live in the developer document on GitHub.
import { Button } from "iamreal-ui/button.tsx";
import type { Document } from "./layout.ts";
import { fromReact } from "./react.ts";

const DEVELOPER_DOCUMENT = "https://github.com/iamreal-tw/iamreal/blob/main/docs/developers.md";
const SUMMARY = "https://data.iamreal.tw/summary/latest.jsonl";
const TEST_SUMMARY = "https://test-data.iamreal.tw/summary/latest.jsonl";

const PROMPT = `請先閱讀 https://iamreal.tw/llms.txt 和其中的開發者文件，了解島民證明的公開資料、使用方式及注意事項。

請優先採用下載公開資料並在本機查詢的方式，避免對島民證明網站發送大量請求，並考量未來可能新增或調整的請求頻率限制。

接下來，請協助我開發以下服務：`;

export async function developersPage(): Promise<Document> {
  const content = await fromReact(
    <>
      <section className="intro">
        <h1 className="title">用島民證明開發服務</h1>
        <p>島民證明的資料是公開的，任何人都可以下載、分析，或用來開發自己的服務。不需要申請 API Key，也不需要註冊或登入。</p>
      </section>
      <section className="uses">
        <h2>你可以做什麼？</h2>
        <div className="use">
          <h3>瀏覽器外掛</h3>
          <p>瀏覽 Threads 的貼文和留言時，在帳號旁邊顯示島民證明的連結，以及上次用自然人憑證簽署的日期。</p>
        </div>
        <div className="use">
          <h3>留言區分析工具</h3>
          <p>輸入一則 Threads 貼文的網址，分析參與討論的帳號中，有多少個有島民證明、占多少比例。你也可以比較不同貼文的留言區。留言資料需要由你另外取得。</p>
        </div>
        <div className="use">
          <h3>統計網站</h3>
          <p>追蹤每天新增的島民證明數量、定期更新島民證明的比例，以及長期的變化趨勢。</p>
        </div>
        <div className="use">
          <h3>獨立驗證服務</h3>
          <p>自行下載並驗證每一筆證明紀錄，建立獨立的查詢網站，讓使用者不必依賴本網站提供的查詢結果。</p>
        </div>
      </section>
      <section className="published">
        <h2>如何取得資料？</h2>
        <h3>直接連到查詢頁</h3>
        <p>如果只需要提供查詢功能，不必下載任何資料。把 Threads 帳號放在下面的網址中即可。</p>
        <p><code>https://iamreal.tw/threads/@alice</code></p>
        <h3>下載宣告總覽</h3>
        <p>本網站通常每天更新一次宣告總覽。你可以查到每張卡片曾經對應的帳號、各帳號的起訖日期，以及上次用自然人憑證簽署的日期。已遮蔽的帳號只列出起訖日期。</p>
        <p><a href={SUMMARY}><code>{SUMMARY}</code></a></p>
        <p>開發時可以用測試資料，但測試資料隨時可能清空。</p>
        <p><a href={TEST_SUMMARY}><code>{TEST_SUMMARY}</code></a></p>
        <p>下載後就能在自己的程式裡查詢，不必為每個帳號向本網站發送請求。如果要顯示個別帳號的島民證明，請一併套用帳號擁有者的顯示設定。</p>
        <h3>下載完整的證明紀錄</h3>
        <p>如果你想自行驗證島民證明，也可以下載完整的證明紀錄、零知識證明和自然人憑證廢止清冊的存檔。</p>
        <p><a href="/verify">如何驗證證明紀錄</a></p>
      </section>
      <section className="document">
        <h2>開始開發</h2>
        <p>完整的資料格式、下載方式、程式範例及我們對開發者的承諾，請見<a href={DEVELOPER_DOCUMENT}>開發者文件</a>。</p>
        <p>如果你使用 AI 程式開發工具，也可以複製下面的提示詞，再告訴它你想做什麼。</p>
        <div className="prompt-box">
          <pre className="prompt" id="prompt">{PROMPT}</pre>
          <p className="copy-row"><Button variant="secondary" type="button" data-copy="prompt" data-copied="已複製" hidden>複製提示詞</Button></p>
        </div>
      </section>
    </>,
  );
  return { title: "用島民證明開發服務", kind: "developers", script: true, content };
}

/** /llms.txt (design/copy/developers.md, llms.txt; https://llmstxt.org/): where an AI assistant finds the developer document and the specification. */
export const LLMS_TXT = `# 島民證明 iamreal.tw

> 島民證明讓自然人憑證的持卡人，把一張卡片在 Threads 的名額公開宣告給一個帳號，並用零知識證明保護持卡人的身分。證明紀錄、廢止清冊的存檔和每天的宣告總覽都公開在 data.iamreal.tw，任何人都可以下載這些檔案，自己重算每張卡片的現況。

## 請求限制（Rate Limits）

島民證明是一項免費提供的公共服務。為了維持服務的穩定性及控制營運成本，我們可能隨時新增或調整網站及 API 的請求頻率限制。

請勿假設目前沒有請求限制的介面，未來仍可無限制使用。

本網站的 \`/api/v1/\` 介面供官方網站和 App 使用，不保證對外相容性。開發第三方服務時，請優先使用 \`data.iamreal.tw\` 提供的公開資料，並在自己的程式中完成查詢及分析。

**請將減少對島民證明網站的請求次數，列為設計服務架構時的基本原則。**

## 如何有效率地使用公開資料

開發瀏覽器外掛、留言區分析工具或其他需要查詢大量帳號的服務時，請遵循以下建議：

- 請勿針對每個帳號向島民證明網站發送查詢請求，也不要爬取網站的 HTML。
- 請下載宣告總覽（\`summary/latest.jsonl\`），在自己的程式中建立索引，並在本機查詢帳號。
- 宣告總覽通常每天更新一次。請將下載的資料保存在本機，每天更新一次即可，不必在每次開啟頁面或重新啟動程式時下載。
- 如果你的服務有自己的伺服器，建議由伺服器統一下載及更新資料，供所有使用者查詢。
- 顯示個別帳號的島民證明時，請另外取得並套用最新的帳號擁有者顯示設定（\`account-owner-settings.jsonl\`）。
- 下載檔案時請使用 \`ETag\` 和 \`If-None-Match\`，避免重複下載相同的內容。
- 如果只需要提供查詢連結，直接連到查詢頁即可，等使用者點擊後再開啟，不要預先載入。
- 收到 HTTP 429 或 503 時，請遵循 \`Retry-After\` 指示，避免立即重試。

以上做法可以減少不必要的網路請求、加快查詢速度，也有助於降低島民證明的維運成本。

證明紀錄裡的紀錄，不一定都由同一份電路檢查。一筆紀錄的證明檢查了什麼，以它的 \`circuit\` 欄位為準：這個欄位是驗證金鑰的 SHA-256 雜湊值，格式寫在 [spec/record.md](https://raw.githubusercontent.com/iamreal-tw/iamreal/main/spec/record.md)；每一份電路檢查的項目，列在 [spec/proof-verification.md](https://raw.githubusercontent.com/iamreal-tw/iamreal/main/spec/proof-verification.md)。你寫的程式讀取資料或重新驗證時，只接受能辨識的 \`circuit\`；遇到不能辨識的 \`circuit\`，不要把這一筆紀錄的證明當成已經驗證過。

## 給開發者

- [給開發者](https://iamreal.tw/developers)：網站上的介紹，公開了什麼、可以做什麼
- [開發者文件](https://raw.githubusercontent.com/iamreal-tw/iamreal/main/docs/developers.md)：公開的網址和檔案、對開發者的承諾、怎麼下載、呈現時的建議、這些資料說明不了的事（繁體中文，Markdown）
- [規格](https://raw.githubusercontent.com/iamreal-tw/iamreal/main/spec/README.md)：紀錄的格式、紀錄規則、宣告總覽的唯一寫法（英文，Markdown）
`;
