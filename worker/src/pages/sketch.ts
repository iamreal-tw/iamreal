// The pictures of the pages that teach (design/copy/hang.md, 示意圖;
// design/copy/check.md, 示意圖; the profile is the home page's first
// screen's too, design/copy/home.md, and how to check a proof's first
// thing's): a rounded panel on the soft grey, its title a small line, its
// pieces drawn with the style sheet's classes and hidden from a screen
// reader, which is told the picture in words instead. No image, no inline
// style.
import { type Html, html } from "./html.ts";

/** A picture: its title, what a screen reader is told of it, its pieces (hidden from a screen reader) and, if it has one, the sentence under it. */
export function sketch(kind: string, title: string, told: string, pieces: Html, note?: string): Html {
  return html`<figure class="sketch ${kind}">
<figcaption>${title}</figcaption>
<p class="sr">${told}</p>
<div class="sketch-body" aria-hidden="true">
${pieces}
</div>
${note === undefined ? html`` : html`<p class="sketch-note">${note}</p>
`}</figure>`;
}

/** A small label under what it marks: in ink for what a visitor looks for, in raspberry for where to press (hang.md). */
export function tag(words: string, kind: "find" | "press"): Html {
  return html`<span class="tag${kind === "press" ? " press" : ""}">${words}</span>`;
}

/** What a profile drawing shows. */
export interface Profile {
  /** The display name, or null for a grey bar in its place. */
  name: string | null;
  /** The account, with its @. */
  account: string;
  /** The link under the bio, written without https://; the label of the frame around it if it has one; `framed` for the frame with no label (home.md, 第一屏); `marked` for the address on the highlighter yellow (check.md, 示意圖). */
  link?: { address: string; found?: string; framed?: boolean; marked?: boolean };
  /** The number of followers as words, null for a grey bar in its place, or none of the two for a profile that ends at its link. */
  followers?: string | null;
  /** The two buttons under the profile, the left one 編輯個人檔案 marked as where to press with this label (hang.md, 圖 1). */
  edit?: string;
}

/** The example profile: a white card with a thin frame, nothing of Threads' own look. */
export function profile(p: Profile): Html {
  const link = p.link === undefined ? html`` : html`<p class="link-row${p.link.found === undefined && p.link.framed !== true ? "" : " boxed"}"><span class="link-icon"></span>${p.link.marked === true ? html`<mark>${p.link.address}</mark>` : p.link.address}</p>
${p.link.found === undefined ? html`` : html`${tag(p.link.found, "find")}
`}`;
  return html`<div class="profile">
<div class="who">${p.name === null ? html`<span class="name blank"></span>` : html`<b class="name">${p.name}</b>`}<span class="handle">${p.account}</span></div>
<span class="avatar"></span>
<span class="bio"></span>
<span class="bio short"></span>
${link}${p.followers === undefined ? html`` : p.followers === null ? html`<span class="followers blank"></span>` : html`<p class="followers">${p.followers}</p>`}
${p.edit === undefined ? html`` : html`<p class="buttons"><span class="press">編輯個人檔案</span><span class="blank"></span></p>
${tag(p.edit, "press")}
`}</div>`;
}
