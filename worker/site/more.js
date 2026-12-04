// The proof log page's button under the list (design/copy/proof-log-page.md):
// pressed, the next records are listed below the ones there, and the page
// stays where it is. Without this script it is a link to the page that lists
// them, /proof-log?after=<seq>, and so it stays for a press that opens
// another tab.
//
// What is asked for is that page, and its rows are taken over as they are:
// they go on from the last record listed, whatever was written meanwhile. The
// page asked for is only read, so its own scripts do not run and it is not
// counted as one opened (spec/counts.md). The words are on the link in the
// page, as a script has none but ASCII.
"use strict";
(() => {
  const WAIT_MS = 20000;
  const link = document.querySelector(".log .more a");
  const list = document.querySelector(".log .rows");
  const said = document.querySelector(".log .said");
  if (!link || !list || !said) return;
  const words = link.textContent;
  const say = (text, failed) => {
    said.textContent = text;
    said.classList.toggle("failed", failed);
  };

  /** The rows after the last one listed, and the link to the ones after them, if there are any. */
  const next = async () => {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), WAIT_MS);
    try {
      const res = await fetch(link.href, { redirect: "error", signal: stop.signal });
      if (!res.ok) throw new Error(`status ${res.status}`);
      const page = new DOMParser().parseFromString(await res.text(), "text/html");
      const rows = page.querySelector(".log .rows");
      if (rows === null) throw new Error("no list");
      return { rows: Array.from(rows.children), more: page.querySelector(".log .more a") };
    } finally {
      clearTimeout(timer);
    }
  };

  let waiting = false;
  link.addEventListener("click", async (e) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (waiting) return;
    waiting = true;
    link.setAttribute("aria-disabled", "true");
    link.textContent = link.dataset.waiting;
    say(link.dataset.waiting, false);
    let got = null;
    try {
      got = await next();
    } catch {
      // Told below; the button can be pressed again.
    }
    waiting = false;
    link.removeAttribute("aria-disabled");
    link.textContent = words;
    if (got === null) {
      say(link.dataset.failed, true);
      return;
    }
    list.append(...got.rows);
    // On to the first new row, unless the visitor went somewhere else meanwhile. Safari does not focus a link that is pressed.
    const at = document.activeElement;
    const first = got.rows.length === 0 ? null : got.rows[0].querySelector("a");
    if (first !== null && (at === link || at === document.body)) first.focus({ preventScroll: true });
    say(link.dataset.added.replace("{n}", String(got.rows.length)), false);
    if (got.more === null) link.parentElement.remove();
    else link.setAttribute("href", got.more.getAttribute("href"));
  });
})();
