// The form of the feedback page (/feedback; design/copy/feedback.md,
// ADR-0041). It is the last part of site/feedback.js: scripts/site-files.ts
// writes that file from protocol/src/families.ts and protocol/src/versions.ts,
// with their types and imports taken off, the two values they and this need
// (the form of a version `VERSION`, the longest text `MESSAGE_MOST`), and this
// one. So the browser, the operating system and their versions are read here
// as the card proof page reads them for its counts (`familiesOf`,
// `versionsOf`).
//
// The page holds every sentence (design/copy/feedback.md), on the form's
// element as data-*; this script has none of its own. Without it the page
// is the form with no button to send it, and the sentence that says so
// (<noscript>).
//
// One request, to `POST /api/v1/feedback` of this site, when the button is
// pressed: the text, the email if one was written, and the device's fields
// the page shows before it is sent. Nothing else: no ID of any kind, nothing
// kept in the browser, nothing of the page's address. The answer is read
// for its status and its error code only.
//
// A request ID after the address's # (a card proof that stopped opens the
// page so: design/copy/card-proof.md, feedback.md 從過卡出錯的畫面打開時;
// ADR-0041, 不和過卡連起來) is put in the box as its first line, with the
// sentence that says what it is for. It is read here and nowhere else: a
// browser does not send what is after the # to any server. It goes with the
// feedback only as a part of the text, if the sender leaves it there.
const REQUEST_ID = /^#([0-9a-f]{1,64})$/;
const form = document.getElementById("feedback");
if (form !== null) {
  const text = form.querySelector("textarea");
  const email = form.querySelector('input[type="email"]');
  const button = form.querySelector('button[type="submit"]');
  const counter = form.querySelector("[data-count]");
  const errorLine = form.querySelector("[data-error]");
  const deviceLine = form.querySelector("[data-device]");
  const received = document.querySelector("[data-done]");
  /** The page's words: every sentence this script shows. */
  const sentences = form.dataset;
  const names = JSON.parse(sentences.names);

  const { browser, os } = familiesOf(navigator.userAgent);
  const versions = versionsOf(navigator.userAgent);
  const fields = { client: "web", browser, os, ...versions };
  const nameOf = (code, version) => (version === undefined ? names[code] : `${names[code]} ${version}`);
  deviceLine.querySelector("[data-device-list]").textContent = `${sentences.client}${sentences.joiner}${sentences.browserWord} ${nameOf(browser, versions.browser_version)}${sentences.joiner}${sentences.osWord} ${nameOf(os, versions.os_version)}`;

  const requestId = REQUEST_ID.exec(location.hash)?.[1];
  if (requestId !== undefined && text.value === "") {
    text.value = `${sentences.requestLine.replace("{request_id}", requestId)}\n\n`;
    const note = form.querySelector("[data-request-note]");
    note.hidden = false;
    text.setAttribute("aria-describedby", `${text.getAttribute("aria-describedby")} ${note.id}`);
  }

  /** While the feedback is being sent: the button stays disabled, whatever is typed meanwhile. */
  let sending = false;
  /** Whether the sentence shown is the one this script showed for a text over the limit, which it takes away again when the text is within it. */
  let shownTooLong = false;
  /** The sentence shown above the button, or none. */
  const tell = (sentence) => {
    errorLine.textContent = sentence ?? "";
    errorLine.hidden = sentence === undefined;
    shownTooLong = false;
  };
  const tooLong = () => [...text.value].length > MESSAGE_MOST;
  const update = () => {
    counter.textContent = String([...text.value].length);
    if (!sending) button.disabled = text.value.trim() === "" || tooLong();
    if (tooLong()) {
      tell(sentences.messageTooLong);
      shownTooLong = true;
    } else if (shownTooLong) tell(undefined);
  };
  text.addEventListener("input", update);
  for (const shown of [button, deviceLine, counter.parentElement]) shown.hidden = false;
  update();

  const CODES = { too_large: sentences.messageTooLong, rate_limited: sentences.messageRateLimited, full_today: sentences.messageFullToday, malformed: sentences.messageMalformed };
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (sending || button.disabled) return;
    if (!email.checkValidity()) {
      tell(sentences.messageEmail);
      return;
    }
    tell(undefined);
    const label = button.textContent;
    button.textContent = sentences.sending;
    button.disabled = true;
    sending = true;
    const body = JSON.stringify({ message: text.value, ...(email.value !== "" && { email: email.value }), ...fields });
    try {
      const res = await fetch("/api/v1/feedback", { method: "POST", body, headers: { "Content-Type": "application/json" }, credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer" });
      if (res.status === 204) {
        form.hidden = true;
        received.hidden = false;
        return;
      }
      let code = "";
      try {
        code = String((await res.json()).error);
      } catch {
        // An answer that is not the API's: the sentence for any other trouble.
      }
      tell(Object.hasOwn(CODES, code) ? CODES[code] : sentences.messageOther);
    } catch {
      tell(sentences.messageNetwork);
    } finally {
      sending = false;
    }
    button.textContent = label;
    button.disabled = text.value.trim() === "" || tooLong();
  });
}
