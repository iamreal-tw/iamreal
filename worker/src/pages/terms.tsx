// The terms of use, design/copy/terms.md: the five sections of the main text,
// each a heading and its paragraph, and three foldable parts of the same
// terms, each a <details> with its id (條款何時更新、哪一版適用 under the date,
// 帳號顯示設定 and 卡面使用 under the sections they belong to). A <details>
// opens without a script; the copy buttons' script (site/copy.js) opens the
// one the address names (/terms#display, which the notices of a stopped
// account link to), as browsers do not open a <details> that is itself the
// target.
import type { ReactNode } from "react";
import type { Document } from "./layout.ts";
import { fromReact } from "./react.ts";

const TITLE = "使用條款";

/** The day this edition of the terms applies from (terms.md: change it with the words). */
const EFFECTIVE = "生效日期：2026-12-18";

function Fold({ id, summary, children }: { id: string; summary: string; children: ReactNode }): ReactNode {
  return <details className="detail" id={id}><summary>{summary}</summary>{children}</details>;
}

export async function termsPage(): Promise<Document> {
  const content = await fromReact(
    <>
      <section className="intro">
        <h1 className="title">{TITLE}</h1>
        <p className="small">{EFFECTIVE}</p>
        <Fold id="changes" summary="條款何時更新、哪一版適用">
          <p>我們得因應法令、服務內容或安全需求修訂本條款，並於本頁公告新版條款及生效日期。修訂涉及你的權利或義務時，我們會在你使用受影響的功能前提示變更內容，經你同意後，新版條款即適用於該次及後續使用。</p>
          <p>本條款的歷次版本保存在公開的程式庫。　<a href="https://github.com/iamreal-tw/iamreal/commits/main/design/copy/terms.md">修改紀錄</a></p>
          <p>本條款依中華民國法律解釋。</p>
        </Fold>
      </section>
      <section className="part">
        <h2>取得島民證明</h2>
        <p>取得島民證明表示你同意本條款。請使用自己的自然人憑證，只填寫你有權登入且實際使用的 Threads 帳號，不得冒充他人、詐騙或誤導他人相信你是某個人。</p>
      </section>
      <section className="part">
        <h2>島民證明能證明什麼？</h2>
        <p>島民證明只代表有人用自然人憑證簽署，表示這個 Threads 帳號是台灣人。我們無法確認帳號屬於簽署人，請勿僅憑島民證明交易或轉帳。　<a href="/check">如何檢查島民證明</a></p>
      </section>
      <section className="part">
        <h2>有人填了我的 Threads 帳號，怎麼辦？</h2>
        <p>島民證明上的 Threads 帳號由持卡人填寫，你的帳號出現在證明上，不代表你已同意。你可以從該帳號私訊 @iamreal.tw，要求所有島民證明都不顯示你的帳號，或只在你指定的一張上顯示。</p>
        <Fold id="display" summary="帳號顯示設定">
          <p>我們只在下列情況停止顯示島民證明上的帳號：</p>
          <ul className="dots">
            <li>Threads 帳號可以要求我們不在任何島民證明上顯示該帳號，或只在指定的一張島民證明上顯示。請從該帳號私訊 @iamreal.tw，由我們確認後設定。設定沒有期限，也適用於之後簽署的島民證明。之後想變更顯示範圍或恢復顯示帳號，請從同一個帳號私訊 @iamreal.tw。我們會公開帳號、設定和設定日期；如果指定只在一張島民證明上顯示，也會公開指定的是哪一張。這些資料任何人都能下載。</li>
            <li>法院、檢察機關、警察機關或主管機關提出正式文件時，我們依文件所載範圍辦理。正式文件優先於帳號的設定。</li>
          </ul>
          <p>依正式文件停止顯示，只影響本網站和支援這項功能的 app 版本。停止顯示不會更改島民證明的紀錄。簽署人仍可簽署、改填帳號或停用島民證明。每次停止或恢復顯示，或依 Threads 帳號的要求變更顯示範圍時，我們都會公開一行處置紀錄，只列日期、動作和原因類別。</p>
          <p>依法必須停止提供某張島民證明紀錄裡的帳號名稱時，我們會在那份紀錄中遮蔽它，並公開記錄每次遮蔽和恢復。如果恢復名稱會改變任何一筆紀錄的有效與否、宣告種類或更換次數，我們就不恢復該名稱。遮蔽不影響紀錄的有效性和更換次數。遮蔽前已下載完整紀錄的人仍保有其中的帳號名稱，我們無法收回。</p>
          <p>我們公開哪些資料，以及你可以就自己的個人資料行使哪些權利，見<a href="/privacy">隱私權說明</a>。</p>
        </Fold>
      </section>
      <section className="part">
        <h2>我可以怎麼分享島民證明？</h2>
        <p>你可以儲存、分享或展示完整的島民證明，也可以在圖片外加上自己的評論。這項授權不包括把卡面單獨取出當作素材使用。</p>
        <Fold id="faces" summary="卡面使用">
          <ul className="dots">
            <li>你可以選用已上架的卡面來呈現島民證明。你的島民證明顯示帳號時，任何人都能查到它目前的卡面，以及哪些島民證明使用同一張卡面。</li>
            <li>外掛及其他外部服務可以在顯示島民證明時使用卡面，條件見<a href="https://github.com/iamreal-tw/iamreal/blob/main/design/face-terms.md#外部服務">卡面投稿及授權條款</a>。</li>
            <li>本條款未另行授權你將卡面與島民證明分開作為獨立素材使用、修改卡面的顏色或內容、重新投稿卡面、冒充設計師、移除署名、修改帳號或證明內容以誤導他人、用卡面製作實體商品，以及販售或轉授權卡面原圖。</li>
            <li>本條款不影響你依法進行合理使用、新聞報導或評論，也不影響你依法享有的其他權利。</li>
            <li>簽署人選用卡面，不表示設計師認同、支持或推薦島民證明上的帳號，也不表示設計師認同、支持或推薦該帳號的言論或行為。設計師不得因不認同特定簽署人而要求禁止該簽署人選用卡面。</li>
          </ul>
        </Fold>
      </section>
      <section className="part">
        <h2>服務與責任</h2>
        <p>服務可能中斷、修改或終止。我們不對因使用或無法使用本服務所造成的損失負責，但依法不得免除的責任不在此限。</p>
      </section>
    </>,
  );
  return { title: TITLE, kind: "terms", script: true, content };
}
