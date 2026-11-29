// The frame every screen of the card proof shares: the header (the mark, the
// service's name and the site's) as wide as the site, and the one column the
// page sits in. On the screens where leaving loses nothing (the choice of a
// way, step 1, the last step) the header is one link to the home page, as on
// the visitor pages; on steps 2 to 6 it is not a link: leaving there drops
// the card read and the PIN typed (card-proof.md, on every step).
import { COPY } from "./copy.ts";
import { el, replace } from "./dom.ts";
import { logo } from "./logo.ts";

/** Puts the header and `children`, in the column, into `root`; `home`: the header links to the home page. */
export function frame(root: HTMLElement, home: boolean, ...children: HTMLElement[]): void {
  const parts = [logo(), el("b", {}, COPY.common.service_name), el("span", { class: "domain", attrs: { "data-site": "" } }, COPY.common.site_name)];
  const bar = el("div", { class: "bar" }, ...(home ? [el("a", { class: "home", attrs: { href: "/", "data-home": "" } }, ...parts)] : parts));
  replace(root, el("header", { class: "top" }, bar), el("div", { class: "col" }, ...children));
}
