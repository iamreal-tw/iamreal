// Keep the desk and its forms alive while reading. The template is inert
// until it is opened, so opening the desk does not fetch the example images.
export const DESK_SCRIPT = String.raw`
(() => {
  const nav = document.querySelector("#desk-nav");
  const work = document.querySelector(".desk-content");
  const template = document.querySelector("#desk-guidelines");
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
  const workLink = nav.querySelector('a[aria-current="page"]');
  const readingLink = nav.querySelector('a[href="/guidelines"]');

  function markCurrent(link, current) {
    link.dataset.active = String(current);
    if (current) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }

  function moveToReading(hash) {
    const heading = reading.querySelector("h1");
    const target = hash ? reading.querySelector("#" + CSS.escape(hash.slice(1))) : null;
    const focus = target?.matches("li") ? target.querySelector("a") : target;
    (focus ?? heading).focus({ preventScroll: true });
    if (target) target.scrollIntoView();
    else window.scrollTo(0, hash ? 0 : readScroll);
  }

  function showReading(hash) {
    workScroll = window.scrollY;
    if (!reading) {
      const fragment = template.content.cloneNode(true);
      reading = fragment.firstElementChild;
      template.after(fragment);
    }
    work.hidden = true;
    reading.hidden = false;
    markCurrent(workLink, false);
    markCurrent(readingLink, true);
    document.title = reading.querySelector("h1").textContent + workTitle.slice(workTitle.indexOf("｜"));
    moveToReading(hash);
  }

  function showWork() {
    readScroll = window.scrollY;
    rememberReading();
    reading.hidden = true;
    work.hidden = false;
    markCurrent(readingLink, false);
    markCurrent(workLink, true);
    document.title = workTitle;
    const drawer = document.querySelector(".desk > .drawer-toggle");
    const focus = drawer.getClientRects().length ? drawer : trigger ?? workLink;
    focus.focus({ preventScroll: true });
    window.scrollTo(0, workScroll);
    window.dispatchEvent(new Event("studio:desk-resume"));
  }

  document.querySelector(".desk").addEventListener("click", event => {
    const link = event.target.closest("a[href]");
    if (!link || event.defaultPrevented || event.button !== 0 ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        link.target || link.hasAttribute("download")) return;
    const url = new URL(link.href);
    if (url.origin !== location.origin) return;

    if (url.pathname === "/guidelines" && !work.hidden) {
      event.preventDefault();
      if (nav.matches(":popover-open")) nav.hidePopover();
      workUrl = location.href;
      trigger = link;
      history.pushState(null, "", url);
      showReading(url.hash);
    } else if (work.hidden && nav.contains(link) && url.pathname === new URL(workUrl).pathname) {
      event.preventDefault();
      if (nav.matches(":popover-open")) nav.hidePopover();
      history.pushState(null, "", workUrl);
      showWork();
    }
  });

  window.addEventListener("popstate", () => {
    if (location.pathname === "/guidelines" && !work.hidden) {
      const hash = location.hash;
      showReading(hash);
      // Native history can restore its saved scroll after popstate.
      requestAnimationFrame(() => moveToReading(hash));
    } else if (location.pathname !== "/guidelines" && work.hidden) {
      showWork();
      requestAnimationFrame(() => window.scrollTo(0, workScroll));
    }
  });
})();
`;
