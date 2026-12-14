// React on the visitors' pages: elements written to HTML on the server, and
// no script sent for them. A page that keeps no state in the browser is not
// React there (#1674); a native form stays a native form. React escapes the
// five characters that mean something in HTML, as `html` does (./html.ts);
// NUL it writes as it is, so this writes it as U+FFFD here, as `html` does.
// Its HTML can then be a piece of a page made with `html`.
//
// react-dom/static's prerender, not react-dom/server's renderToStaticMarkup:
// every entry of react-dom/server carries two renderers, the streaming one
// and the legacy one, and react-dom/static only the one. About 30 KB less of
// the Worker's code, gzipped and minified; the price is that it answers
// asynchronously.
import type { ReactNode } from "react";
import { prerender } from "react-dom/static";
import { Html } from "./html.ts";

/** The elements as a piece of HTML. */
export async function fromReact(node: ReactNode): Promise<Html> {
  const { prelude } = await prerender(node);
  return new Html((await new Response(prelude).text()).replaceAll("\0", "\uFFFD"));
}
