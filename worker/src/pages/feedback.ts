// The feedback page (/feedback): design/copy/feedback.md. Every page's foot
// links here (home.md, 頁尾). The page is the form; its script
// (/feedback.js, site/feedback.js) sends it to `POST /api/v1/feedback`
// (docs/api/feedback.md) and shows the answer. Every sentence the script
// shows is on the form's element here, as data-*, so that the words are all
// feedback.md's and the script holds none. Without the script the form has
// no button, and <noscript> says why; the button is disabled as well as
// hidden, so that Enter in a box does not send the form either.
//
// The page is the same for everyone: what the script will send of the
// device is worked out in the browser and shown there, not here; so is a
// request ID, which a card proof that stopped puts after the address's #
// (feedback.md, 從過卡出錯的畫面打開時), and which the server gets only as
// a part of the text, if the sender leaves it there. So are the screenshots:
// the script makes each anew in the browser when it is chosen (ADR-0041),
// and lists them in the empty list here.
import { MESSAGE_MOST } from "../feedback-limits.ts";
import { html } from "./html.ts";
import type { Document } from "./layout.ts";

/** The names the page writes for the browser's and the operating system's codes (feedback.md, the table under 頁面). */
export const DEVICE_NAMES: Readonly<Record<string, string>> = {
  chrome: "Chrome",
  edge: "Edge",
  firefox: "Firefox",
  safari: "Safari",
  samsung: "Samsung Internet",
  windows: "Windows",
  macos: "macOS",
  linux: "Linux",
  chromeos: "ChromeOS",
  android: "Android",
  ios: "iOS",
  other: "其他",
};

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

/** 4,000, as feedback.md writes it. */
const MESSAGE_MOST_WRITTEN = MESSAGE_MOST.toLocaleString("en-US");

export function feedbackPage(): Document {
  const messages = Object.entries(MESSAGES).map(([name, sentence]) => html` data-message-${name}="${sentence}"`);
  const content = html`<section class="intro">
<h1 class="title">意見回饋</h1>
<p>哪裡不好用、哪裡看不懂，或有改進的想法，歡迎告訴我們。</p>
</section>
<form id="feedback" method="post" action="/feedback" novalidate data-names="${JSON.stringify(DEVICE_NAMES)}" data-client="網頁版" data-browser-word="瀏覽器" data-os-word="作業系統" data-joiner="、" data-sending="送出中……" data-remove="移除" data-request-line="請求編號：{request_id}"${messages}>
<label for="feedback-message">想告訴我們的事</label>
<textarea id="feedback-message" name="message" rows="10" aria-describedby="feedback-message-note"></textarea>
<p class="small count" hidden><span data-count>0</span> / ${MESSAGE_MOST_WRITTEN}</p>
<p class="small" id="feedback-message-note">最多 ${MESSAGE_MOST_WRITTEN} 字。請不要寫下 PIN 或身分證字號。</p>
<p class="small" id="feedback-request-note" data-request-note hidden>第一行是過卡出錯時畫面上的請求編號。附上這個編號，我們可能查得到那一次過卡送出的島民編號和帳號；不想附上，送出前刪除這一行即可。</p>
<label for="feedback-email">Email（選填）</label>
<input type="email" id="feedback-email" name="email" maxlength="254" autocomplete="email" aria-describedby="feedback-email-note">
<p class="small" id="feedback-email-note">需要進一步了解時，我們會寫信給你。不填也可以送出。</p>
<label for="feedback-pick">截圖（選填）</label>
<button type="button" id="feedback-pick" class="pick" aria-describedby="feedback-screenshots-note feedback-screenshots-made" hidden>選擇截圖</button>
<input type="file" id="feedback-screenshots" accept="image/png,image/jpeg" multiple hidden>
<p class="small" id="feedback-screenshots-note">最多三張，PNG 或 JPEG。截圖中可能有真實姓名、PIN 的長度等個資，介意的話，請先自行打上馬賽克。我們處理時，可能把回饋的文字和截圖交給 AI 工具。</p>
<p class="small" id="feedback-screenshots-made">送出前，會在你的裝置上拿掉圖片裡的拍攝地點、拍攝裝置等資料，太大的圖片會先縮小。</p>
<ul class="screenshots" data-screenshots></ul>
<p class="device" data-device hidden>送出時會一起帶上：<span data-device-list></span></p>
<p class="small who">回饋不會公開，收到 90 天後自動刪除。我們處理時，可能把回饋，包括你填的 Email 和附上的截圖，交給 AI 工具（Anthropic 的 Claude）；交給 AI 工具的資料不受 90 天的限制。　<a href="/privacy#feedback">隱私權說明</a></p>
<p class="error" data-error role="alert" hidden></p>
<button type="submit" class="button" disabled hidden>送出</button>
<noscript><p class="error">這一頁要開啟 JavaScript 才能送出。</p></noscript>
</form>
<p class="done" data-done role="status" hidden>收到了，謝謝你的回饋。</p>`;
  return { title: "意見回饋", preview: false, feedback: true, kind: "feedback", content };
}
