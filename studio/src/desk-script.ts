// Keep the desk and its forms alive while reading. The template is inert
// until it is opened, so opening the desk does not fetch the example images.
export const DESK_SCRIPT = String.raw`
(() => {
  const nav = document.querySelector("#desk-nav");
  const work = document.querySelector(".desk-content");
  const template = document.querySelector("#desk-guidelines");
  const drawer = document.querySelector(".desk > .drawer-toggle");
  let reading = document.querySelector(".desk-guidelines");
  const savedPosition = "studio-guidelines-scroll";
  const workTitle = document.title;
  let workUrl = location.href;
  let workScroll = 0;
  let trigger = null;

  function rememberReading() {
    try {
      sessionStorage.setItem(savedPosition, String(window.scrollY));
    } catch {
      // Navigation still works when browser storage is unavailable.
    }
  }

  function readingPosition() {
    try {
      return Number(sessionStorage.getItem(savedPosition)) || 0;
    } catch {
      return 0;
    }
  }

  let readScroll = readingPosition();
  if (!work && !location.hash && performance.getEntriesByType("navigation")[0]?.type === "navigate") {
    window.scrollTo(0, readScroll);
  }
  window.addEventListener("pagehide", () => {
    if (reading && !reading.hidden) rememberReading();
  });

  if (!work) return;
  // Carry the wall's original selection through switches, including across
  // filters. The fragment stays in this tab and never reaches the Worker.
  const back = work.querySelector(".work-identity > a");
  if (back) {
    if (/^#work-[0-9a-f]{32}$/.test(location.hash)) back.hash = location.hash;
    for (const link of work.querySelectorAll("#work-switcher a[data-leave]")) link.hash = back.hash;
  }
  const workLink = nav.querySelector('a[aria-current="page"]');
  const readingLink = nav.querySelector('a[href="/guidelines"]');

  function markCurrent(link, current) {
    link.dataset.active = String(current);
    if (current) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }

  function focusReading(hash, restore) {
    const heading = reading.querySelector("h1");
    const target = hash ? reading.querySelector("#" + CSS.escape(hash.slice(1))) : null;
    // A block's second ID is on an empty span: focus the block, or its rule's link.
    const block = target?.closest("li, p") ?? target;
    const focus = block?.querySelector(".rule-link") ?? block;
    (focus ?? heading).focus({ preventScroll: true });
    if (!restore) return;
    if (target) target.scrollIntoView();
    else window.scrollTo(0, hash ? 0 : readScroll);
  }

  function showReading(hash, restore = true) {
    workScroll = window.scrollY;
    if (!reading) {
      const fragment = template.content.cloneNode(true);
      reading = fragment.firstElementChild;
      // Following a resource must not replace a work with unconfirmed edits.
      if (reading.querySelector("[data-resume]")) {
        for (const link of reading.querySelectorAll('.guidelines a:not([href^="#"])')) link.target = "_blank";
      }
      template.after(fragment);
    }
    const resume = reading.querySelector("[data-resume]");
    if (resume) resume.href = workUrl;
    work.hidden = true;
    reading.hidden = false;
    markCurrent(workLink, false);
    markCurrent(readingLink, true);
    document.title = reading.querySelector("h1").textContent + workTitle.slice(workTitle.indexOf("｜"));
    focusReading(hash, restore);
  }

  function showWork(restore = true) {
    readScroll = window.scrollY;
    rememberReading();
    reading.hidden = true;
    work.hidden = false;
    markCurrent(readingLink, false);
    markCurrent(workLink, true);
    document.title = workTitle;
    const focus = drawer.getClientRects().length && nav.contains(trigger) ? drawer : trigger ?? workLink;
    focus.focus({ preventScroll: true });
    if (restore) window.scrollTo(0, workScroll);
  }

  document.querySelector(".desk").addEventListener("click", event => {
    const link = event.target.closest("a[href]");
    if (!link || event.defaultPrevented || event.button !== 0 ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        link.target || link.hasAttribute("download")) return;
    const url = new URL(link.href);
    if (url.origin !== location.origin) return;

    if (url.pathname === "/guidelines" && (!work.hidden || link === readingLink)) {
      event.preventDefault();
      if (nav.matches(":popover-open")) nav.hidePopover();
      if (work.hidden) {
        focusReading(location.hash, false);
        return;
      }
      workUrl = location.href;
      trigger = link;
      work.dispatchEvent(new Event("desk:hide"));
      history.replaceState({ ...history.state, deskScroll: window.scrollY }, "");
      history.pushState(null, "", url);
      showReading(url.hash);
    } else if (work.hidden && (link.hasAttribute("data-resume") ||
        (nav.contains(link) && url.pathname === workLink.pathname && !reading.querySelector("[data-resume]")))) {
      event.preventDefault();
      if (nav.matches(":popover-open")) nav.hidePopover();
      const address = new URL(workUrl);
      history.replaceState({ deskScroll: window.scrollY }, "");
      history.pushState(null, "", address.pathname === url.pathname ? address : url);
      showWork();
    }
  });

  window.addEventListener("popstate", event => {
    const toReading = location.pathname === "/guidelines";
    if (toReading === work.hidden) return;
    // Switching panes changes the page height, so restore the saved offset
    // after the browser has handled the history entry's fragment.
    const scroll = event.state?.deskScroll ?? (toReading ? readScroll : workScroll);
    if (toReading) {
      work.dispatchEvent(new Event("desk:hide"));
      showReading(location.hash, false);
    } else showWork(false);
    const address = location.href;
    requestAnimationFrame(() => {
      if (location.href === address) window.scrollTo(0, scroll);
    });
  });
})();

// Drag changes only the draft form. Saving still submits the original
// order alongside the reordered fields so the back end can check it.
(() => {
  const form = document.querySelector("[data-order-form]");
  if (!form) return;
  const list = form.querySelector("[data-order-list]");
  if (list.children.length < 2) return;
  const status = form.querySelector("[data-order-unsaved]");
  let dragged = null;
  let target = null;
  const rowOf = (event) => {
    const row = event.target.closest("li");
    return row?.parentElement === list ? row : null;
  };
  function highlight(row) {
    if (target) delete target.dataset.orderTarget;
    target = row;
    if (row) row.dataset.orderTarget = "";
  }

  for (const row of list.children) row.draggable = true;
  list.addEventListener("dragstart", event => {
    const row = rowOf(event);
    if (!row || !event.dataTransfer) return;
    dragged = row;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", row.querySelector('[name="face"]').value);
  });
  list.addEventListener("dragover", event => {
    if (!dragged || !event.dataTransfer) return;
    const row = rowOf(event);
    highlight(row === dragged ? null : row);
    if (!target) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  });
  list.addEventListener("dragleave", event => {
    if (!list.contains(event.relatedTarget)) highlight(null);
  });
  list.addEventListener("dragend", () => {
    dragged = null;
    highlight(null);
  });
  list.addEventListener("drop", event => {
    const row = rowOf(event);
    if (!dragged || !row || row === dragged) return;
    event.preventDefault();
    const rows = [...list.children];
    if (rows.indexOf(dragged) < rows.indexOf(row)) row.after(dragged);
    else row.before(dragged);
    [...list.children].forEach((item, index) => {
      item.querySelector("[data-position]").textContent = String(index + 1);
      item.querySelector('[data-move="up"]').hidden = index === 0;
      item.querySelector('[data-move="down"]').hidden = index === rows.length - 1;
    });
    status.textContent = status.dataset.orderUnsaved;
    dragged = null;
    highlight(null);
  });
})();
`;
