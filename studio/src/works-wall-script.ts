// The wall's location belongs to this tab. URL filters still work without
// storage, and each account's saved place contains only a filter and position.
export const WORKS_WALL_SCRIPT = String.raw`
(() => {
  const wall = document.querySelector("#works.wall");
  if (!wall) return;
  // A pointer activation need not focus the invoker before the browser opens
  // the popover. Focus it so Escape returns there for every input method.
  wall.addEventListener("click", event => {
    const trigger = event.target.closest(".wall-more > button");
    if (trigger && !trigger.nextElementSibling.matches(":popover-open")) {
      trigger.focus({ preventScroll: true });
    }
  });
  // A nested confirmation does not restore focus like the first popover does.
  wall.addEventListener("toggle", event => {
    const confirmation = event.target;
    const focused = document.activeElement;
    if (event.newState === "closed" && confirmation.matches(".wall-delete > [popover]")
        && confirmation.closest(".wall-actions:popover-open")
        && (focused === document.body || confirmation.contains(focused))) {
      confirmation.previousElementSibling.focus({ preventScroll: true });
    }
  }, true);
  if (!wall.hasAttribute("data-wall-owner")) return;
  const key = "studio-wall:" + wall.dataset.wallOwner;
  const pane = wall.closest(".desk-content");
  const results = () => wall.querySelector("#wall-works");
  const filter = results().dataset.wallFilter;
  let saved;
  try {
    saved = JSON.parse(sessionStorage.getItem(key));
  } catch {
    return;
  }
  const url = new URL(location.href);
  const fromHistory = performance.getEntriesByType("navigation")[0]?.type === "back_forward";
  const entry = history.state?.studioWall;
  const previous = fromHistory ? (entry?.key === key ? entry : null) : saved;
  const workHash = /^#work-[0-9a-f]{32}$/;
  const explicitWork = workHash.test(url.hash) ? url.hash : "";
  const returning = !fromHistory && !url.searchParams.has("state");
  const orderResult = url.searchParams.get("order");
  const returningFromOrder = (orderResult === "saved" || orderResult === "cancelled") && previous?.filter === filter;
  const work = fromHistory ? previous?.work || explicitWork
    : explicitWork || ((returning || returningFromOrder) && !url.hash ? saved?.work ?? "" : "");
  if (returning && ((saved?.filter && saved.filter !== "all") || work !== explicitWork)) {
    url.searchParams.set("state", saved?.filter ?? "all");
    if (work) url.hash = work;
    location.replace(url);
    return;
  }

  const selected = work ? document.getElementById(work.slice(1)) : null;
  if (explicitWork && !selected && results().dataset.wallOmitted?.split(" ").includes(work.slice("#work-".length))) {
    // A work can move to a different state while its detail is open.
    url.searchParams.set("state", "all");
    location.replace(url);
    return;
  }

  let selection;
  function select(link) {
    if (selection) delete selection.dataset.wallCurrent;
    selection = link;
    if (selection) selection.dataset.wallCurrent = "";
  }
  select(selected);
  wall.addEventListener("click", event => {
    const link = event.target.closest(".works > li > a[id], .wall-actions > a");
    if (link && !event.defaultPrevented && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      select(link.closest("li").querySelector(":scope > a[id]"));
    }
  });
  function rememberPosition() {
    if (pane.hidden) return;
    try {
      // Batch upload can replace the results and move to the draft filter.
      const current = selection && document.getElementById(selection.id);
      const position = {
        filter: results().dataset.wallFilter,
        scroll: scrollY,
        work: current ? "#" + current.id : "",
        top: current?.getBoundingClientRect().top ?? null,
      };
      sessionStorage.setItem(key, JSON.stringify(position));
      if (location.pathname === "/") history.replaceState({ ...history.state, studioWall: { ...position, key } }, "");
    } catch {
      // A browser may block web storage. Links and native navigation still work.
    }
  }
  // Keep the wall's scroll position when the desk switches to its reader.
  pane.addEventListener("desk:hide", rememberPosition);
  addEventListener("pagehide", rememberPosition);

  if (url.searchParams.has("submitted") || previous?.filter !== filter || (!fromHistory && ((url.hash && !explicitWork) || (explicitWork && work !== previous.work)))) return;
  // Wait until the browser has applied the fragment and its own history
  // restoration. A selected work can have moved after an edit.
  addEventListener("pageshow", event => {
    if (event.persisted) return;
    requestAnimationFrame(() => {
      const box = selected?.getBoundingClientRect();
      const top = previous.top;
      const staysInView = box && top !== null && top < innerHeight && box.height + top > 0;
      scrollTo(0, staysInView ? scrollY + box.top - top : previous.scroll);
    });
  });
})();
`;
