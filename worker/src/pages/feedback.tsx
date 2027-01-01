// The feedback page (/feedback): design/copy/feedback.md. Every page's foot
// links here (home.md, 頁尾). The page is the form; its script
// (/feedback.js, site/feedback.js) sends it to `POST /api/v1/feedback`
// (docs/api/feedback.md) and shows the answer. Every sentence the script
// shows is on the form's element here, as data-*, so that the words are all
// feedback.md's and the script holds none. Without the script the form has
// no button, and <noscript> says why; the button is disabled as well as
// hidden, so that Enter in a box does not send the form either. React
// written on the server (./react.ts), with the shared text boxes and buttons
// (design/ui); the form stays a native form.
//
// The page is the same for everyone: what the script will send of the
// device is worked out in the browser, not here, and not shown (the privacy
// page says what is sent: feedback.md; above 送出 the form says how long it
// is kept, and, folded, who else may keep it); a request ID is put in the box
// there too, from after the address's #, where a card proof that stopped
// puts it (feedback.md, 從過卡出錯的畫面打開時), and the server gets it only as
// a part of the text, if the sender leaves it there. So are the screenshots:
// the script makes each anew in the browser when it is chosen (ADR-0041),
// and shows what it made, a thumbnail each, in the empty list here.
import { Button } from "iamreal-ui/button.tsx";
import { InputGroup, InputGroupInput } from "iamreal-ui/input-group.tsx";
import { Textarea } from "iamreal-ui/textarea.tsx";
import { MESSAGE_MOST } from "../feedback-limits.ts";
import type { Document } from "./layout.ts";
import { html } from "./html.ts";
import { fromReact, raw } from "./react.ts";

/** The sentences under 附上截圖時 and 送出之後 (feedback.md), by what the script calls each: data-message-<name>. */
export const MESSAGES: Readonly<Record<string, string>> = {
  "screenshots-most": "最多附三張截圖。",
  "screenshot-type": "只能附 PNG 或 JPEG 的圖片。",
  "screenshot-too-large": "截圖太大，請換一張。",
  "too-long": "超過 4,000 字，請刪減後再送出。",
  email: "Email 的格式不對，請檢查後再送出。",
  network: "送不出去，請檢查網路連線後再試一次。",
  "rate-limited": "這個網路送出的請求太多，請過一分鐘再試。",
  "full-today": "現在收不下，請明天再試。",
  malformed: "送不出去，請重新整理頁面後再試一次。",
  other: "送不出去，請稍後再試。",
};

/**
 * Where the script writes how many characters there are: data-count with no
 * value, as the script reads it. React would write data-count="", which a
 * page counted would read as the name of an action (spec/counts.md).
 */
const COUNTER = raw(html`<span data-count>0</span>`);

/** 4,000, as feedback.md writes it. */
const MESSAGE_MOST_WRITTEN = MESSAGE_MOST.toLocaleString("en-US");

export async function feedbackPage(): Promise<Document> {
  const messages = Object.fromEntries(Object.entries(MESSAGES).map(([name, sentence]) => [`data-message-${name}`, sentence]));
  const content = await fromReact(
    <>
      <section className="intro">
        <h1 className="title">意見回饋</h1>
        <p>哪裡不好用、哪裡看不懂，或有改進的想法，歡迎告訴我們。</p>
      </section>
      <form id="feedback" method="post" action="/feedback" noValidate data-sending="送出中……" data-remove="移除" data-making="處理中" data-screenshot="截圖 {number}" data-remove-screenshot="移除截圖 {number}" data-request-line="請求編號：{request_id}" {...messages}>
        <label htmlFor="feedback-message">想告訴我們的事</label>
        <Textarea id="feedback-message" name="message" rows={10} aria-describedby="feedback-message-note" />
        <p className="small count" hidden>{COUNTER} / {MESSAGE_MOST_WRITTEN}</p>
        <p className="small" id="feedback-message-note">{`最多 ${MESSAGE_MOST_WRITTEN} 字。請不要寫下 PIN 碼或身分證字號。`}</p>
        <p className="small" id="feedback-request-note" data-request-note="" hidden>第一行是取得或更新島民證明出錯時，畫面上的請求編號。附上這個編號，我們可能查得到那一次送出的島民編號和帳號；不想附上，送出前刪除這一行即可。</p>
        <label htmlFor="feedback-email">Email（選填）</label>
        <InputGroup>
          <InputGroupInput type="email" id="feedback-email" name="email" maxLength={254} autoComplete="email" aria-describedby="feedback-email-note" />
        </InputGroup>
        <p className="small" id="feedback-email-note">需要進一步討論或回信時，請填寫 Email。不填也可以送出。</p>
        <label htmlFor="feedback-pick">截圖（選填）</label>
        <Button type="button" variant="secondary" id="feedback-pick" aria-describedby="feedback-screenshots-note" hidden>選擇截圖</Button>
        <input type="file" id="feedback-screenshots" accept="image/png,image/jpeg" multiple hidden />
        <p className="small" id="feedback-screenshots-note">最多三張，PNG 或 JPEG。處理回饋時，我們可能將截圖交給 AI 業者 Anthropic 的 Claude。截圖中的個資，介意的話請先自行打上馬賽克。</p>
        <ul className="screenshots" data-screenshots=""></ul>
        <p className="small privacy">回饋和截圖會在本站後台保存 90 天。</p>
        <details className="small kept">
          <summary>往來信件和 AI 業者的保存期限</summary>
          <p>處理回饋時，我們可能將文字、截圖、電子郵件地址、送出時自動附上的裝置與軟體資訊和收到的時間交給 Anthropic 的 Claude。Anthropic 依其條款保存收到的資料。我們與你在 Gmail 中的往來信件，以及維護者電腦上的 Claude 對話，不適用這 90 天的保存期限。</p>
          <p>文字和截圖裡有你自行提供的個人資料時，我們也會一併收到。送出前，請先確認其中沒有你不想提供的資料。完整說明見<a href="/privacy#feedback">隱私權說明</a>。</p>
        </details>
        <p className="error" data-error="" role="alert" hidden></p>
        <Button type="submit" size="lg" disabled hidden>送出</Button>
        <noscript><p className="error">這一頁要開啟 JavaScript 才能送出。</p></noscript>
      </form>
      <p className="done" data-done="" role="status" hidden>收到了，謝謝你的回饋。</p>
      <p className="small" data-face-back="" hidden><a>查看卡面</a></p>
    </>,
  );
  return { title: "意見回饋", preview: false, feedback: true, kind: "feedback", content };
}
