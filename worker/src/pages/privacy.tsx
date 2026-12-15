// The privacy statement: design/copy/privacy/, its sixteen sections in the
// order of its README.md, in two layers (README, 兩層). Each section's words
// are in a file of the same name in ./privacy/, so that changes to two
// sections have only the day of the last change in common.
// Section 1's first line is the page's title. Section 2, the main text, is
// six questions, each a heading of the page and its paragraph, and a line
// that links to sections 16 and 12. Under the
// heading 詳細說明, each of sections 3 to 16 is a <details>, its heading the
// <summary> and its code block the text (a blank line a new paragraph, a line
// that starts with · an item of a list, the lines of one paragraph on lines of
// their own): it opens without a script, and the copy buttons' script
// (site/copy.js) opens the one the address names, as browsers do not open a
// <details> that is itself the target. What the copy says under the blocks:
// the links of sections 6, 8, 13 and 15, the bold of section 4, and the ids
// of section 12, which the feedback page links to, and of section 16, which
// the designers' studio links to (design/copy/studio.md), are in those
// sections' files. Every page's foot links here (home.md, 頁尾), and so do the
// apps' settings (design/copy/app.md).
import { Fragment, type ReactNode } from "react";
import type { Document } from "./layout.ts";
import { TITLE, opening } from "./privacy/01-opening.ts";
import { MAIN, READ_FIRST } from "./privacy/02-main.ts";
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
import { fromReact } from "./react.ts";

/** The day of the last change of any section: the line of design/copy/privacy/README.md, 最後修改. */
const UPDATED = "最後修改：2026-12-16";

/** The heading over sections 3 to 16 (design/copy/privacy/README.md, 兩層). */
const DETAILS = "詳細說明";

/** Sections 3 to 16, in the page's order. */
const SECTIONS: readonly Section[] = [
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

/** `text`, each of `links`' words where it appears a link. */
function linked(text: string, links: Readonly<Record<string, string>>): ReactNode[] {
  const pieces: ReactNode[] = [];
  let rest = text;
  for (;;) {
    let first: { at: number; words: string } | null = null;
    for (const words of Object.keys(links)) {
      const at = rest.indexOf(words);
      if (at >= 0 && (first === null || at < first.at)) first = { at, words };
    }
    if (first === null) break;
    pieces.push(rest.slice(0, first.at), <a key={pieces.length} href={links[first.words]!}>{first.words}</a>);
    rest = rest.slice(first.at + first.words.length);
  }
  pieces.push(rest);
  return pieces;
}

/** A point whose first sentence is in bold. */
function boldFirst(text: string, links: Readonly<Record<string, string>>): ReactNode {
  const end = text.indexOf("。") + 1;
  return end <= 0 ? <strong>{linked(text, links)}</strong> : <><strong>{linked(text.slice(0, end), links)}</strong>{linked(text.slice(end), links)}</>;
}

/**
 * The paragraphs of a section: a paragraph whose lines all start with · is items of a list, and lists that follow one another
 * are one list; another paragraph's lines are lines of one paragraph.
 */
function Body({ paragraphs, links = {}, boldFrom }: Omit<Section, "heading" | "id" | "testLogParagraphs">): ReactNode {
  const out: ReactNode[] = [];
  let items: ReactNode[] = [];
  let bold = false;
  const endList = (): void => {
    if (items.length > 0) out.push(<ul key={out.length} className="dots">{items}</ul>);
    items = [];
  };
  for (const p of paragraphs) {
    const lines = p.split("\n");
    if (lines.every((l) => l.startsWith("· "))) {
      for (const l of lines) {
        const text = l.slice(2);
        items.push(<li key={items.length}>{bold ? boldFirst(text, links) : linked(text, links)}</li>);
      }
      continue;
    }
    endList();
    if (p === boldFrom) {
      out.push(<p key={out.length}><strong>{p}</strong></p>);
      bold = true;
      continue;
    }
    out.push(<p key={out.length}>{lines.map((l, i) => <Fragment key={i}>{i > 0 ? <br /> : null}{linked(l, links)}</Fragment>)}</p>);
  }
  endList();
  return out;
}

/**
 * The statement, on a test log's site (`testLog`) or the production site: section 1 names the sites it also covers, and
 * section 14 has a point of the test site's.
 */
export async function privacyPage(testLog: boolean): Promise<Document> {
  const content = await fromReact(
    <>
      <section className="intro">
        <h1 className="title">{TITLE}</h1>
        <p className="small">{UPDATED}</p>
        <Body paragraphs={opening(testLog)} />
      </section>
      {MAIN.map((q) =>
        <section key={q.question} className="part">
          <h2>{q.question}</h2>
          <p>{q.answer}</p>
        </section>)}
      <section className="part read-first">
        <p>{linked(READ_FIRST.text, READ_FIRST.links)}</p>
      </section>
      <section className="part folds">
        <h2>{DETAILS}</h2>
        {SECTIONS.map((s) =>
          <details key={s.heading} className="detail" id={s.id}>
            <summary>{s.heading}</summary>
            <Body {...s} paragraphs={testLog ? [...s.paragraphs, ...(s.testLogParagraphs ?? [])] : s.paragraphs} />
          </details>)}
      </section>
    </>,
  );
  return { title: TITLE, kind: "privacy", script: true, content };
}
