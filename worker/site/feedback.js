// Written by scripts/site-files.ts from protocol/src/families.ts, protocol/src/versions.ts and feedback/form.js: change those, not this file.
"use strict";
(() => {
// The browser and the operating system of a count (spec/counts.md,
// "Browsers", "Operating systems"), from a `User-Agent`: the one way both the
// card proof page (web/src/counts.ts, which also reads the versions with
// `browserOf`) and the visitors' pages (worker/site/count.js, written from
// this file by worker/scripts/site-files.ts) name them. Only the names are
// sent; the text itself is not.
//
// This file is also a part of a script that is no module: it imports
// nothing but types, and has nothing but these.

/**
 * The browsers a `User-Agent` is told apart by, in the order they are looked
 * for (Edge and Samsung Internet also write `Chrome/`, Chrome writes
 * `Safari/`). The first group is the major version; a browser the table does
 * not name (Opera) is `other`, and has none.
 */
const BROWSER_PATTERNS                                          = [
  ["edge", /\bEdg(?:e|A|iOS)?\/(\d+)/],
  ["samsung", /\bSamsungBrowser\/(\d+)/],
  ["other", /\b(?:OPR|Opera)\//],
  ["firefox", /\b(?:Firefox|FxiOS)\/(\d+)/],
  ["chrome", /\b(?:Chrome|CriOS)\/(\d+)/],
  ["safari", /\bVersion\/(\d+)[\d.]* .*Safari\//],
];

/** The browser, and the major version its pattern found, if any. */
function browserOf(userAgent        )                                                  {
  for (const [browser, re] of BROWSER_PATTERNS) {
    const m = re.exec(userAgent);
    if (m !== null) return { browser, major: m[1] };
  }
  return { browser: "other", major: undefined };
}

/** The browser and the operating system as the table names them, from a `User-Agent`. What it cannot tell is `other`. */
function familiesOf(userAgent        )                               {
  const has = (re        )          => re.test(userAgent);
  const { browser } = browserOf(userAgent);
  const os     = has(/\bAndroid\b/) ? "android" : has(/\b(?:iPhone|iPad|iPod)\b/) ? "ios" : has(/\bWindows NT\b/) ? "windows" : has(/\bCrOS\b/) ? "chromeos" : has(/\bMac OS X\b|\bMacintosh\b/) ? "macos" : has(/\bLinux\b/) ? "linux" : "other";
  return { browser, os };
}

// The browser's and the operating system's versions of a count or a
// feedback (spec/counts.md, "A version number"; ADR-0032, ADR-0041), from a
// `User-Agent`: the one way both the card proof page (web/src/counts.ts) and
// the feedback page (worker/site/feedback.js, written from this file by
// worker/scripts/site-files.ts) read them. Only the versions are sent; the
// text itself is not.
//
// This file is also a part of a script that is no module: what it imports
// is written into that script beside it (`VERSION`, and families.ts).

/** Browsers of Chromium's, whose `User-Agent` holds frozen system versions. */
const CHROMIUM                       = new Set(["chrome", "edge", "samsung"]);

/**
 * The browser's and the system's versions, from a `User-Agent`, as far as
 * it holds them (ADR-0032; the `User-Agent` only, and nothing else the
 * browser could be asked):
 *
 * - The browser: its major version, and nothing after it. A browser the
 *   table does not name has none.
 * - The system: only where the `User-Agent` holds the true one: Windows'
 *   NT number (10.0 is Windows 10 or 11), iOS but 18.6, and Android in a
 *   browser that is not Chromium's. Where it holds a frozen value, none is
 *   sent: none is better than a false one.
 *   - Chromium's reduced `User-Agent` writes literal values for macOS
 *     (10_15_7), ChromeOS and Android ("Android 10; K"), "they will not
 *     update even if a user is on an updated operating system"
 *     (https://www.chromium.org/updates/ua-reduction/).
 *   - Firefox caps macOS at 10.15 (https://bugzilla.mozilla.org/show_bug.cgi?id=1679929),
 *     and so does Safari, which "first started freezing the Mac OS string"
 *     in 2017: so no browser's macOS version is sent.
 *   - Safari on iOS 26 "no longer lists the current version of the
 *     operating system", and writes 18_6
 *     (https://webkit.org/blog/17333/webkit-features-in-safari-26-0/): a real
 *     18.6 is not told apart from it.
 *
 * A value not in the form of a version (VERSION) is left out, not shortened.
 */
function versionsOf(userAgent        )                                                    {
  const { browser, major } = browserOf(userAgent);
  const { os } = familiesOf(userAgent);
  const out                                                    = {};
  if (browser !== "other" && major !== undefined && VERSION.test(major)) out.browser_version = major;
  const ios = os === "ios" ? /\bOS (\d+(?:_\d+){0,2}) like Mac OS X/.exec(userAgent)?.[1]?.replaceAll("_", ".") : undefined;
  const system =
    os === "windows"
      ? /\bWindows NT (\d+\.\d+)/.exec(userAgent)?.[1]
      : ios !== undefined
        ? ios === "18.6"
          ? undefined
          : ios
        : os === "android" && !CHROMIUM.has(browser)
          ? /\bAndroid (\d+(?:\.\d+){0,2})/.exec(userAgent)?.[1]
          : undefined;
  if (system !== undefined && VERSION.test(system)) out.os_version = system;
  return out;
}

// From protocol/src/counts.ts and src/feedback-limits.ts: the form of a version; the longest text, in characters; the most screenshots, the largest, in bytes, and the longest side of one, in pixels.
const VERSION = /^[0-9]{1,5}(?:\.[0-9]{1,5}){0,3}$/;
const MESSAGE_MOST = 4000;
const SCREENSHOTS_MOST = 3;
const SCREENSHOT_MOST_BYTES = 1048576;
const SCREENSHOT_LONG_SIDE = 2000;

// The form of the feedback page (/feedback; design/copy/feedback.md,
// ADR-0041). It is the last part of site/feedback.js: scripts/site-files.ts
// writes that file from protocol/src/families.ts and protocol/src/versions.ts,
// with their types and imports taken off, the values they and this need (the
// form of a version `VERSION`, the longest text `MESSAGE_MOST`, the most
// screenshots `SCREENSHOTS_MOST`, the largest `SCREENSHOT_MOST_BYTES` and the
// longest side of one `SCREENSHOT_LONG_SIDE`), and this one. So the browser,
// the operating system and their versions are read here as the card proof
// page reads them for its counts (`familiesOf`, `versionsOf`).
//
// The page holds every sentence (design/copy/feedback.md), on the form's
// element as data-*; this script has none of its own. Without it the page
// is the form with no button to send it, and the sentence that says so
// (<noscript>).
//
// A screenshot is made anew here as soon as it is chosen (ADR-0041, "回饋收什麼"):
// drawn on a canvas, no longer than SCREENSHOT_LONG_SIDE on its long side,
// and saved from the canvas, which holds its pixels and nothing else of the
// file, so nothing of its EXIF (the place, the camera) is in what is sent.
// The browser's own canvas does it; nothing else is loaded. What is sent is
// what was made here, never the file chosen, nor its name.
//
// One request, to `POST /api/v1/feedback` of this site, when the button is
// pressed: the text, the email if one was written, and the device's fields
// the page shows before it is sent, as JSON; with the screenshots made here,
// if any, in a form of the two (docs/api/feedback.md). Nothing else: no ID of
// any kind, nothing kept in the browser, nothing of the page's address. The
// answer is read for its status and its error code only.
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
  const pick = form.querySelector("#feedback-pick");
  const files = form.querySelector('input[type="file"]');
  const list = form.querySelector("[data-screenshots]");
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
  /** The screenshots made anew, in the order chosen: each the name of the file it was made from, shown and not sent, and what was made. */
  const shots = [];
  /** How many chosen files are being made anew: until they are, the feedback is not sent. */
  let making = 0;
  /** The sentence shown above the button, or none. */
  const tell = (sentence) => {
    errorLine.textContent = sentence ?? "";
    errorLine.hidden = sentence === undefined;
    shownTooLong = false;
  };
  const tooLong = () => [...text.value].length > MESSAGE_MOST;
  const update = () => {
    counter.textContent = String([...text.value].length);
    if (!sending) button.disabled = text.value.trim() === "" || tooLong() || making > 0;
    pick.disabled = sending || shots.length + making >= SCREENSHOTS_MOST;
    if (tooLong()) {
      tell(sentences.messageTooLong);
      shownTooLong = true;
    } else if (shownTooLong) tell(undefined);
  };
  text.addEventListener("input", update);
  for (const shown of [button, deviceLine, counter.parentElement, pick]) shown.hidden = false;
  update();

  /** The list of the screenshots: each file's name, and its button that removes it. */
  const showShots = () => {
    list.replaceChildren(
      ...shots.map((shot) => {
        const item = document.createElement("li");
        const name = document.createElement("span");
        name.textContent = shot.name;
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "remove";
        remove.textContent = sentences.remove;
        remove.addEventListener("click", () => {
          const at = shots.indexOf(shot);
          if (at >= 0) shots.splice(at, 1);
          tell(undefined);
          showShots();
          update();
          pick.focus();
        });
        item.append(name, " ", remove);
        return item;
      }),
    );
  };

  /** The type a file is by its first bytes, as the back end reads them (src/feedback.ts, `screenshotTypeOf`): a PNG's signature, a JPEG's start, or null. */
  const typeOf = (head) => {
    const begins = (bytes) => head.length > bytes.length && bytes.every((b, i) => head[i] === b);
    return begins([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) ? "image/png" : begins([0xff, 0xd8, 0xff]) ? "image/jpeg" : null;
  };

  /** The picture of a file, turned as its EXIF says it is to be seen; a browser that does not know the option turns it so of its own. */
  const pictureOf = async (file) => {
    try {
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch (e) {
      if (e instanceof TypeError) return createImageBitmap(file);
      throw e;
    }
  };

  /** The canvas saved as `type`, or null if the browser saved it as another or not at all. */
  const save = (canvas, type, quality) => new Promise((done) => canvas.toBlob((blob) => done(blob !== null && blob.type === type ? blob : null), type, quality));

  /**
   * A picture made anew: no longer than SCREENSHOT_LONG_SIDE on its long
   * side, and no larger than SCREENSHOT_MOST_BYTES. A PNG stays a PNG if it
   * fits; else, and for a JPEG, it is a JPEG, of a lower quality and then
   * smaller until it fits. Null if it does not fit even then.
   */
  const makeAnew = async (picture, type) => {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    let scale = Math.min(1, SCREENSHOT_LONG_SIDE / Math.max(picture.width, picture.height));
    for (let round = 0; round < 6; round++, scale *= 0.7) {
      canvas.width = Math.max(1, Math.round(picture.width * scale));
      canvas.height = Math.max(1, Math.round(picture.height * scale));
      if (round === 0 && type === "image/png") {
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(picture, 0, 0, canvas.width, canvas.height);
        const made = await save(canvas, "image/png");
        if (made !== null && made.size <= SCREENSHOT_MOST_BYTES) return made;
      }
      // A JPEG has no transparency: what is transparent is white, as on the page.
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(picture, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.92, 0.85, 0.75, 0.6]) {
        const made = await save(canvas, "image/jpeg", quality);
        if (made !== null && made.size <= SCREENSHOT_MOST_BYTES) return made;
      }
    }
    return null;
  };

  /** One file chosen, made anew and listed; or the name of the sentence of why it is not. */
  const take = async (file) => {
    if (shots.length + making >= SCREENSHOTS_MOST) return "messageScreenshotsMost";
    making++;
    update();
    try {
      const type = typeOf(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
      if (type === null) return "messageScreenshotType";
      let picture;
      try {
        picture = await pictureOf(file);
      } catch {
        return "messageScreenshotType";
      }
      const made = await makeAnew(picture, type);
      picture.close();
      if (made === null) return "messageScreenshotTooLarge";
      shots.push({ name: file.name, made });
      showShots();
      return undefined;
    } catch {
      return "messageScreenshotType";
    } finally {
      making--;
      update();
    }
  };

  pick.addEventListener("click", () => files.click());
  files.addEventListener("change", async () => {
    const chosen = [...files.files];
    // So that the same file can be chosen again after it is removed.
    files.value = "";
    tell(undefined);
    let problem;
    for (const file of chosen) {
      const why = await take(file);
      problem ??= why;
    }
    if (problem !== undefined) tell(sentences[problem]);
    else update();
  });

  /** The request's body: the feedback's JSON alone, or with the screenshots in a form of the two (docs/api/feedback.md). */
  const bodyOf = () => {
    const feedback = JSON.stringify({ message: text.value, ...(email.value !== "" && { email: email.value }), ...fields });
    if (shots.length === 0) return { body: feedback, headers: { "Content-Type": "application/json" } };
    const sent = new FormData();
    sent.append("feedback", feedback);
    // A name of no meaning: the back end reads none, and the file's own is not sent.
    shots.forEach((shot, i) => sent.append("screenshot", shot.made, `screenshot-${i + 1}`));
    // The browser writes the form's type, with its boundary.
    return { body: sent, headers: {} };
  };

  const CODES = { rate_limited: sentences.messageRateLimited, full_today: sentences.messageFullToday, malformed: sentences.messageMalformed };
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
    update();
    try {
      const res = await fetch("/api/v1/feedback", { method: "POST", ...bodyOf(), credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer" });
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
      // Too large: the text, when it is over the limit; else a screenshot.
      if (code === "too_large") tell(tooLong() ? sentences.messageTooLong : sentences.messageScreenshotTooLarge);
      else tell(Object.hasOwn(CODES, code) ? CODES[code] : sentences.messageOther);
    } catch {
      tell(sentences.messageNetwork);
    } finally {
      sending = false;
    }
    button.textContent = label;
    update();
  });
}
})();
