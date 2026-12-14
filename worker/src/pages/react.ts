// React on the visitors' pages: elements written to HTML on the server, and
// no script sent for them. A page that keeps no state in the browser is not
// React there (#1674); a native form stays a native form. React escapes every
// text and every attribute, as `html` does (./html.ts), so its HTML can be a
// piece of a page made with `html`.
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Html } from "./html.ts";

/** The elements as a piece of HTML. */
export function fromReact(node: ReactNode): Html {
  return new Html(renderToStaticMarkup(node));
}
