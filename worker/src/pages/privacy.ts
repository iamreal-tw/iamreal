// The privacy statement: design/copy/privacy/, its sixteen sections in the
// order of its README.md. Each section's words are in a file of the same name
// in ./privacy/, so that changes to two sections have only the day of the last
// change in common.
// Section 1's first line is the page's title; each of the others has its
// heading as the page's heading and its code block as the text (a blank line
// a new paragraph, a line that starts with · an item of a list, the lines of
// one paragraph on lines of their own). What the copy says under the blocks:
// the links of sections 6, 8, 13 and 15, the bold of section 2 and the ids of
// section 12, which the feedback page links to, and of section 16, which the
// designers' studio links to (design/copy/studio.md), are in those sections'
// files; the bold of section 4's 要知道的事 and its points is done here. Every
// page's foot links here (home.md, 頁尾), and so do the apps' settings
// (design/copy/app.md).
import { Html, html } from "./html.ts";
import type { Document } from "./layout.ts";
import { OPENING, TITLE } from "./privacy/01-opening.ts";
import { SUMMARY } from "./privacy/02-summary.ts";
import { ON_YOUR_DEVICE } from "./privacy/03-on-your-device.ts";
import { SENT_AND_PUBLIC } from "./privacy/04-sent-and-public.ts";
import { CONNECTION_LOG } from "./privacy/05-connection-log.ts";
import { CLOUDFLARE } from "./privacy/06-cloudflare.ts";
import { COOKIES_AND_COUNTS } from "./privacy/07-cookies-and-counts.ts";
import { VISITORS } from "./privacy/08-visitors.ts";
import { ACCOUNT_OWNERS } from "./privacy/09-account-owners.ts";
import { WHY_NOT_DELETED } from "./privacy/10-why-not-deleted.ts";
import { NOT_COLLECTED } from "./privacy/11-not-collected.ts";
import { FEEDBACK } from "./privacy/12-feedback.ts";
import { OTHERS_WHO_SEE } from "./privacy/13-others-who-see.ts";
import { RETENTION } from "./privacy/14-retention.ts";
import { YOUR_RIGHTS } from "./privacy/15-your-rights.ts";
import { DESIGNERS } from "./privacy/16-designers.ts";
import type { Section } from "./privacy/section.ts";

/** The day of the last change of any section: the line of design/copy/privacy/README.md, 最後修改. */
const UPDATED = "最後修改：2026-12-02";

/** Sections 2 to 16, in the page's order. */
const SECTIONS: readonly Section[] = [
  SUMMARY,
  ON_YOUR_DEVICE,
  SENT_AND_PUBLIC,
  CONNECTION_LOG,
  CLOUDFLARE,
  COOKIES_AND_COUNTS,
  VISITORS,
  ACCOUNT_OWNERS,
  WHY_NOT_DELETED,
  NOT_COLLECTED,
  FEEDBACK,
  OTHERS_WHO_SEE,
  RETENTION,
  YOUR_RIGHTS,
  DESIGNERS,
];

/** The paragraph after which a section's points begin in bold (section 4). */
const BOLD_FROM = "要知道的事：";

/** `text`, each of `links`' words where it appears a link. */
function linked(text: string, links: Readonly<Record<string, string>>): Html {
  const pieces: Html[] = [];
  let rest = text;
  for (;;) {
    let first: { at: number; words: string } | null = null;
    for (const words of Object.keys(links)) {
      const at = rest.indexOf(words);
      if (at >= 0 && (first === null || at < first.at)) first = { at, words };
    }
    if (first === null) break;
    pieces.push(html`${rest.slice(0, first.at)}<a href="${links[first.words]!}">${first.words}</a>`);
    rest = rest.slice(first.at + first.words.length);
  }
  pieces.push(html`${rest}`);
  return new Html(pieces.map((p) => p.text).join(""));
}

/** A point whose first sentence is in bold. */
function boldFirst(text: string, links: Readonly<Record<string, string>>): Html {
  const end = text.indexOf("。") + 1;
  return end <= 0 ? html`<strong>${linked(text, links)}</strong>` : html`<strong>${linked(text.slice(0, end), links)}</strong>${linked(text.slice(end), links)}`;
}

/**
 * The paragraphs of a section: a paragraph whose lines all start with · is items of a list, and lists that follow one another
 * are one list; another paragraph's lines are lines of one paragraph.
 */
function body({ paragraphs, links = {}, boldPoints = false }: Omit<Section, "heading" | "id">): Html {
  const out: Html[] = [];
  let items: Html[] = [];
  let bold = boldPoints;
  const endList = (): void => {
    if (items.length > 0) out.push(html`<ul class="dots">\n${items}\n</ul>`);
    items = [];
  };
  for (const p of paragraphs) {
    const lines = p.split("\n");
    if (lines.every((l) => l.startsWith("· "))) {
      for (const l of lines) {
        const text = l.slice(2);
        items.push(html`<li>${bold ? boldFirst(text, links) : linked(text, links)}</li>`);
      }
      continue;
    }
    endList();
    if (p === BOLD_FROM) {
      out.push(html`<p><strong>${p}</strong></p>`);
      bold = true;
      continue;
    }
    out.push(html`<p>${new Html(lines.map((l) => linked(l, links).text).join("<br>\n"))}</p>`);
  }
  endList();
  return html`${out}`;
}

export function privacyPage(): Document {
  const content = html`<section class="intro">
<h1 class="title">${TITLE}</h1>
<p class="small">${UPDATED}</p>
${body({ paragraphs: OPENING })}
</section>
${SECTIONS.map((s) => html`<section class="part">
<h2${s.id === undefined ? new Html("") : html` id="${s.id}"`}>${s.heading}</h2>
${body(s)}
</section>`)}`;
  return { title: TITLE, kind: "privacy", content };
}
