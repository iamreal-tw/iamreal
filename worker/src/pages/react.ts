// React on the visitors' pages: elements written to HTML on the server, and
// no script sent for them. A page that keeps no state in the browser is not
// React there (#1674); a native form stays a native form. React escapes the
// five characters that mean something in HTML, as `html` does (./html.ts);
// NUL it writes as it is, so this writes it as U+FFFD here, as `html` does.
// Its HTML can then be a piece of a page made with `html`, and a piece made
// with `html` can be put in a page made with React (`raw`).
//
// react-dom/static's prerender, not react-dom/server's renderToStaticMarkup:
// every entry of react-dom/server carries two renderers, the streaming one
// and the legacy one, and react-dom/static only the one. About 30 KB less of
// the Worker's code, gzipped and minified; the price is that it answers
// asynchronously. It writes the HTML a browser would hydrate: `<!-- -->`
// between two texts side by side, so that the browser can tell them apart.
// Nothing hydrates these pages, so this takes those out.
import { Fragment, type ReactElement, type ReactNode, createElement } from "react";
import { prerender } from "react-dom/static";
import { Html } from "./html.ts";

/**
 * The element that stands for a piece of `Html` until the page is written:
 * no page has an element of this name, and React escapes every text, so
 * only `raw` makes one.
 */
const RAW = "iamreal-raw";
const RAW_ELEMENT = new RegExp(`<${RAW} data-html="([^"]*)"></${RAW}>`, "g");

/** What React writes for each character it escapes in an attribute, and the character. */
const ATTRIBUTE_ESCAPES: Readonly<Record<string, string>> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#x27;": "'" };

/**
 * A piece of `Html` in a page made with React, written as it is and with no
 * element around it: the pieces that other pages make with `html` (a card,
 * a drawing), and words whose markup is written in the code.
 */
export function raw(piece: Html): ReactElement {
  return createElement(RAW, { "data-html": piece.text });
}

/** The elements as a piece of HTML. */
export async function fromReact(node: ReactNode): Promise<Html> {
  const { prelude } = await prerender(node);
  const text = (await new Response(prelude).text())
    .replaceAll("\0", "�")
    .replaceAll("<!-- -->", "")
    .replace(RAW_ELEMENT, (_, value: string) => value.replace(/&(amp|lt|gt|quot|#x27);/g, (e) => ATTRIBUTE_ESCAPES[e]!));
  return new Html(text);
}

/**
 * The nodes one after another with a line break between each two, as the
 * pages made with `html` write their HTML; null, undefined and false are
 * left out.
 */
export function lines(...nodes: ReactNode[]): ReactElement {
  const shown = nodes.filter((node) => node !== null && node !== undefined && node !== false);
  return createElement(Fragment, null, ...shown.flatMap((node, i) => (i === 0 ? [node] : ["\n", node])));
}
