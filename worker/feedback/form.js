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
const form = document.getElementById("feedback");
if (form !== null) {
  const text = form.querySelector("textarea");
  const email = form.querySelector('input[type="email"]');
  const button = form.querySelector('button[type="submit"]');
  const count = form.querySelector("[data-count]");
  const told = form.querySelector("[data-error]");
  const device = form.querySelector("[data-device]");
  const done = document.querySelector("[data-done]");
  const words = form.dataset;
  const names = JSON.parse(words.names);

  const { browser, os } = familiesOf(navigator.userAgent);
  const versions = versionsOf(navigator.userAgent);
  const fields = { client: "web", browser, os, ...versions };
  const named = (code, version) => (version === undefined ? names[code] : `${names[code]} ${version}`);
  device.querySelector("[data-device-list]").textContent = `${words.browserWord} ${named(browser, versions.browser_version)}${words.joiner}${words.osWord} ${named(os, versions.os_version)}`;

  /** The sentence shown above the button, or none. */
  const tell = (sentence) => {
    told.textContent = sentence ?? "";
    told.hidden = sentence === undefined;
  };
  const tooLong = () => [...text.value].length > MESSAGE_MOST;
  const update = () => {
    count.textContent = String([...text.value].length);
    button.disabled = text.value.trim() === "" || tooLong();
    if (tooLong()) tell(words.messageTooLong);
    else if (told.textContent === words.messageTooLong) tell(undefined);
  };
  text.addEventListener("input", update);
  for (const shown of [button, device, count.parentElement]) shown.hidden = false;
  update();

  const CODES = { too_large: words.messageTooLong, rate_limited: words.messageRateLimited, full_today: words.messageFullToday, malformed: words.messageMalformed };
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    if (!email.checkValidity()) {
      tell(words.messageEmail);
      return;
    }
    tell(undefined);
    const label = button.textContent;
    button.textContent = words.sending;
    button.disabled = true;
    const body = JSON.stringify({ message: text.value, ...(email.value !== "" && { email: email.value }), ...fields });
    try {
      const res = await fetch("/api/v1/feedback", { method: "POST", body, headers: { "Content-Type": "application/json" }, credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer" });
      if (res.status === 204) {
        form.hidden = true;
        done.hidden = false;
        return;
      }
      let code = "";
      try {
        code = String((await res.json()).error);
      } catch {
        // An answer that is not the API's: the sentence for any other trouble.
      }
      tell(Object.hasOwn(CODES, code) ? CODES[code] : words.messageOther);
    } catch {
      tell(words.messageNetwork);
    }
    button.textContent = label;
    update();
  });
}
