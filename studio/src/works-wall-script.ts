// The wall's location belongs to this tab. URL filters still work without
// storage, and each account's saved place contains only a filter and position.
export const WORKS_WALL_SCRIPT = String.raw`
(() => {
  const wall = document.querySelector("[data-wall-owner]");
  if (!wall) return;
  const key = "studio-wall:" + wall.dataset.wallOwner;
  const filter = wall.dataset.wallFilter;
  let saved;
  try {
    saved = JSON.parse(sessionStorage.getItem(key));
  } catch {
    return;
  }
  const url = new URL(location.href);
  const workHash = /^#work-[0-9a-f]{32}$/;
  const explicitWork = workHash.test(url.hash) ? url.hash : "";
  const returning = !url.searchParams.has("state");
  const work = explicitWork || (returning && !url.hash ? saved?.work ?? "" : "");
  if (returning && ((saved?.filter && saved.filter !== "all") || work !== explicitWork)) {
    url.searchParams.set("state", saved?.filter ?? "all");
    if (work) url.hash = work;
    location.replace(url);
    return;
  }

  const selected = work ? document.getElementById(work.slice(1)) : null;
  if (explicitWork && !selected && filter !== "all") {
    // A work can move to a different state while its detail is open.
    url.searchParams.set("state", "all");
    location.replace(url);
    return;
  }

  let selection = selected ? work : "";
  wall.addEventListener("click", event => {
    const link = event.target.closest(".works > li > a[id]");
    if (link && !event.defaultPrevented && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      selection = "#" + link.id;
    }
  });
  addEventListener("pagehide", () => {
    try {
      const anchor = selection ? document.getElementById(selection.slice(1)) : null;
      const top = anchor?.getBoundingClientRect().top ?? null;
      sessionStorage.setItem(key, JSON.stringify({ filter, scroll: scrollY, work: selection, top }));
    } catch {
      // A browser may block web storage. Links and native navigation still work.
    }
  });

  if (saved?.filter !== filter || (url.hash && !explicitWork) || (explicitWork && work !== saved.work)) return;
  // Wait until the browser has applied the fragment and its own history
  // restoration. A selected work can have moved after an edit.
  addEventListener("pageshow", event => {
    if (event.persisted) return;
    requestAnimationFrame(() => scrollTo(0, selected && saved.top !== null && saved.top < innerHeight && selected.getBoundingClientRect().height + saved.top > 0
      ? scrollY + selected.getBoundingClientRect().top - saved.top
      : saved.scroll));
  });
})();
`;
