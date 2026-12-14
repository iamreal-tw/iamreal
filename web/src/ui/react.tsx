// The screens of the card proof drawn with React (#1680). The screen
// functions of app.tsx keep what a screen shows in their own variables and
// call the engine as before; React only draws it. A screen is drawn at once
// (flushSync): right after `draw` its fields can take the focus and its h1
// is the tab's title, as when the screens were built with DOM calls.
//
// What React keeps of a screen is what it was last drawn with: the screen's
// own variables, never the PIN (its field is one React does not control,
// app.tsx, step 3). A new screen is a new frame (its key), so nothing of
// the screen before it stays in React's tree.
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { type Values, parts } from "./copy.ts";
import { ACCOUNT_PLACEHOLDERS, CODE_PLACEHOLDERS, EMPHASIS_PLACEHOLDERS } from "./dom.ts";
import { Frame } from "./frame.tsx";

/** A screen put up: `draw` draws it (again) with what it shows now; `current` is false once another screen is up. */
export interface Screen {
  draw(content: ReactNode): void;
  readonly current: boolean;
}

/**
 * The screens' root in `container`: each call puts a new screen up under the
 * header, which links to the home page when `home` (frame.tsx). Its first
 * draw sets the tab's title to its h1 and scrolls to the top.
 */
export function screens(container: HTMLElement): (home: boolean) => Screen {
  const root = createRoot(container);
  let latest = 0;
  return (home) => {
    const id = ++latest;
    let drawn = false;
    return {
      get current() {
        return id === latest;
      },
      draw(content) {
        if (id !== latest) return;
        const tree = <Frame key={id} home={home}>{content}</Frame>;
        flushSync(() => root.render(tree));
        if (drawn) return;
        // Once more, as a screen first shows: React keeps what its root was drawn with the time before as well (the
        // root's other copy), and that would be the screen before, with what it showed (the name on step 3).
        flushSync(() => root.render(tree));
        drawn = true;
        document.title = container.querySelector(".col h1")?.textContent ?? "";
        window.scrollTo(0, 0);
      },
    };
  };
}

/**
 * Nodes built with DOM calls, in a screen React draws: the mark, a QR code,
 * and the screens after step 4 until they are drawn with React too (#1681).
 * The span around them takes no room (display: contents).
 */
export function Dom({ nodes }: { nodes: readonly Node[] }): ReactNode {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    ref.current!.replaceChildren(...nodes);
  }, [nodes]);
  return <span ref={ref} style={{ display: "contents" }} />;
}

/** A sentence of the copy with its values, as dom.ts's `sentence`: codes in <code>, accounts in <span class="acct">, words to heed in <strong>. */
export function Say({ template, values = {} }: { template: string; values?: Values }): ReactNode {
  return parts(template, values).map((p, i) =>
    p.placeholder !== null && CODE_PLACEHOLDERS.has(p.placeholder) ? (
      <code key={i}>{p.text}</code>
    ) : p.placeholder !== null && ACCOUNT_PLACEHOLDERS.has(p.placeholder) ? (
      <span key={i} className="acct">{p.text}</span>
    ) : p.placeholder !== null && EMPHASIS_PLACEHOLDERS.has(p.placeholder) ? (
      <strong key={i} className="heed">{p.text}</strong>
    ) : (
      p.text
    ),
  );
}
