// The frame every screen of the card proof shares: the header (the mark, the
// service's name and the site's) as wide as the site, and the one column the
// page sits in. On the screens where leaving loses nothing (the choice of a
// way, step 1) the header is one link to the home page, as on the visitor
// pages; on the steps after them it is not a link: leaving steps 2 to 5
// drops the certificate read and the PIN typed, and steps 6 and 7 still show
// the faces and how to put the proof on the profile (card-proof.md, on every
// step).
import { COPY } from "./copy.ts";
import { el, replace } from "./dom.ts";
import { logo } from "./logo.ts";

/** Puts the header and `children`, in the column, into `root`; `home`: the header links to the home page. */
export function frame(root: HTMLElement, home: boolean, ...children: HTMLElement[]): void {
  const parts = [logo(), el("b", {}, COPY.common.service_name), el("span", { class: "domain", attrs: { "data-site": "" } }, COPY.common.site_name)];
  const bar = el("div", { class: "bar" }, ...(home ? [el("a", { class: "home", attrs: { href: "/" } }, ...parts)] : parts));
  replace(root, el("header", { class: "top" }, bar), el("div", { class: "col" }, ...children));
}
