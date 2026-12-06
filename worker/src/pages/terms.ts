// The terms of use, design/copy/terms.md.
import { type Document } from "./layout.ts";
import { html } from "./html.ts";

const TITLE = "使用條款";

export function termsPage(): Document {
  const content = html`<section class="intro">
<h1 class="title">${TITLE}</h1>
<p class="small">生效日期：2026-12-06</p>
<p>取得島民證明，表示你同意本條款。</p>
</section>
<section class="part">
<h2>一、只能填你自己的帳號</h2>
<ul class="dots">
<li>請用自己的自然人憑證，填寫你有權登入且實際使用的帳號。</li>
<li>不得用島民證明冒充他人、詐騙，或誤導他人相信你是某個人。</li>
</ul>
</section>
<section class="part">
<h2>二、公開之後</h2>
<ul class="dots">
<li>你宣告的帳號和簽署日期等資料會寫入公開的證明紀錄。停用島民證明後，原本的紀錄仍會保留，無法刪改。</li>
<li>我們公開哪些資料，以及你可以就自己的個人資料行使哪些權利，見<a href="/privacy">隱私權說明</a>。</li>
</ul>
</section>
<section class="part">
<h2>三、島民證明不保證的事</h2>
<ul class="dots">
<li>島民證明只代表有人用自然人憑證自願簽署，表示這個帳號是台灣人。它不是 Threads 或政府核發的認證。</li>
<li>本網站無法確認簽署人就是帳號主人，也不保證帳號的言論、誠信、行為或交易安全。請勿僅憑島民證明交易或轉帳。</li>
<li>請勿以島民證明代替身分查核，也不要因為一個人沒有島民證明而拒絕他或給他不同待遇。</li>
</ul>
</section>
<section class="part">
<h2 id="display">四、停止顯示</h2>
<p>本網站只在下列情況停止顯示島民證明上的帳號：</p>
<ul class="dots">
<li>帳號主人可設定不顯示寫有該帳號的任何島民證明，或只顯示自己簽署的那張島民證明。設定沒有期限，也適用於日後的宣告。最近一次證明控制帳號的人可修改或取消設定。請從該 Threads 帳號私訊 @iamreal.tw，由我們確認後設定。查詢頁會顯示帳號主人的設定和日期。本網站不替指定的島民證明加註說明或標記。</li>
<li>法院、檢察機關、警察機關或主管機關提出正式文件時，本網站依文件所載範圍辦理。</li>
<li>被害人提供報案證明，且該帳號的個人檔案沒有連到該張島民證明時，本網站也可以停止顯示。帳號主人指定該張島民證明時恢復顯示，有正式文件時仍依文件辦理。</li>
</ul>
<p>帳號主人的設定適用於該帳號的全部島民證明。正式文件或報案證明只影響指定的宣告，有正式文件時依文件辦理。同一張島民證明的其他帳號不受影響。</p>
<p>每次停止或恢復顯示，以及設定或取消顯示範圍時，本網站都會公開日期（只到日）、動作及原因類別，不公開帳號或島民編號。</p>
<p>處置只影響本網站和支援這項功能的 app 版本的顯示。證明紀錄、島民證明總覽、獨立驗證及每日公開的證明資料都維持原樣。持卡人仍可簽署、改填帳號或停用島民證明。更換次數仍依證明紀錄計算。</p>
</section>
<section class="part">
<h2>五、服務和責任</h2>
<ul class="dots">
<li>本網站由個人經營，取得島民證明不收費。服務可能中斷、修改或終止。</li>
<li>在法律允許的範圍內，我們不對使用或無法使用本網站造成的損失負責。故意或重大過失造成的損失，以及依法不得免除的責任，不在此限。</li>
</ul>
</section>
<section class="part">
<h2>六、條款的修改</h2>
<p>本頁會標示修改日期，舊版保留在公開程式庫。你在條款修改後取得或更新島民證明時，適用新版條款。</p>
</section>
<section class="part">
<h2>七、適用的法律</h2>
<p>本條款依中華民國法律解釋。</p>
</section>`;
  return { title: TITLE, kind: "terms", content };
}
