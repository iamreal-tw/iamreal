// The screens of the card proof drawn with React (#1680). The screen
// functions of app.tsx keep what a screen shows in their own variables and
// call the engine as before; React only draws it. A screen is drawn at once
// (flushSync): right after `draw` its fields can take the focus and its h1
// is the tab's title.
//
// What React keeps of a screen is what it was last drawn with: the screen's
// own variables, never the PIN (its field is one React does not control,
// app.tsx, step 3). A new screen is a new frame (its key), so nothing of
// the screen before it stays in React's tree.
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { type Values, parts } from "./copy.ts";
import { Frame } from "./frame.tsx";
import { qrPath } from "./qr.ts";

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

/** Placeholders whose values are codes, shown in a code font. */
const CODE_PLACEHOLDERS = new Set(["code", "short_id"]);
/** Placeholders whose values are accounts, shown in the accounts' typeface. */
const ACCOUNT_PLACEHOLDERS = new Set(["account", "last_declared"]);
/** Placeholders whose values are words to heed, in bold ink (app_sign.cannot_delete, design/copy/card-proof.md step 5). */
const EMPHASIS_PLACEHOLDERS = new Set(["cannot_delete"]);

/** A sentence of the copy with its values: codes in <code>, accounts in <span class="acct">, words to heed in <strong>. */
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

/**
 * A paragraph whose words stay on one line (white-space: nowrap in its style): smaller than its style has them where
 * they would not fit. Again when its width changes, and once the font's files for these words are there.
 */
export function OneLine({ className, children, ...attrs }: { className: string; children: ReactNode } & { [data: `data-${string}`]: string }): ReactNode {
  const ref = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const e = ref.current!;
    const fit = (): void => {
      e.style.fontSize = "";
      const { clientWidth, scrollWidth } = e;
      if (clientWidth > 0 && scrollWidth > clientWidth) e.style.fontSize = `${Math.floor(parseFloat(getComputedStyle(e).fontSize) * (clientWidth / scrollWidth) * 0.98 * 10) / 10}px`;
    };
    let width = 0;
    const observer = new ResizeObserver(() => {
      if (e.clientWidth === width) return;
      // Its style is known once it is in the document.
      if (width === 0) void document.fonts.load(getComputedStyle(e).font, e.textContent ?? "").then(fit, () => undefined);
      width = e.clientWidth;
      fit();
    });
    observer.observe(e);
    return () => observer.disconnect();
  }, []);
  return <p ref={ref} className={className} {...attrs}>{children}</p>;
}

/**
 * `text` as a QR code (qr.ts), drawn as an SVG; made on this device, nothing is sent. The sentences beside it say what to
 * do with it: the code itself is not read out.
 */
export function Qr({ text }: { text: string }): ReactNode {
  const { side, d } = qrPath(text);
  return (
    <svg viewBox={`0 0 ${side} ${side}`} shapeRendering="crispEdges" aria-hidden="true">
      <rect width={side} height={side} className="qr-light" />
      <path className="qr-dark" d={d} />
    </svg>
  );
}
