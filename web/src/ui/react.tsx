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

/** How much of a category at the edge must be seen, and how much not, to read as cut off. */
const CUT_PX = 12;
/** How much wider than style.css's the gap between the categories may be. */
const WIDER_PX = 16;

/** The gap of style.css, or the first a little wider that leaves a category cut off at the right edge, so that it shows there are more. */
function fitGap(strip: HTMLElement): void {
  const width = strip.clientWidth;
  strip.style.columnGap = "";
  if (strip.scrollWidth <= width) return;
  const tabs = [...strip.children] as HTMLElement[];
  const gap = parseFloat(getComputedStyle(strip).columnGap);
  for (let px = gap; px <= gap + WIDER_PX; px++) {
    strip.style.columnGap = `${px}px`;
    if (tabs.some((t) => t.offsetLeft + CUT_PX <= width && t.offsetLeft + t.offsetWidth - CUT_PX >= width)) return;
  }
  strip.style.columnGap = "";
}

/** Scrolls a category, the one shown if none is given, into view with a part of its neighbours, so that pressing the one at the edge always leads on. */
function reveal(strip: HTMLElement, tab = strip.querySelector<HTMLElement>('[aria-pressed="true"]')): void {
  if (tab === null) return;
  const beside = parseFloat(getComputedStyle(strip).columnGap) + 2 * CUT_PX;
  const [left, right] = [tab.offsetLeft - beside, tab.offsetLeft + tab.offsetWidth + beside];
  if (left < strip.scrollLeft) strip.scrollLeft = left;
  else if (right > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = right - strip.clientWidth;
}

/** The categories of the page of faces, on one line that scrolls sideways with no scroll bar (design/DESIGN.md, choosing a face). */
export function FaceTabs({ categories, shown, onPick }: { categories: readonly { code: string; name: string }[]; shown: string | undefined; onPick: (index: number) => void }): ReactNode {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const strip = ref.current!;
    let width = -1;
    const fit = (): void => {
      if (strip.clientWidth === width) return;
      width = strip.clientWidth;
      fitGap(strip);
      reveal(strip);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(strip);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => reveal(ref.current!), [shown]);
  return (
    <div ref={ref} className="face-tabs" data-face-tabs="">
      {categories.map((c, i) => (
        <button
          key={c.code}
          type="button"
          className="face-tab"
          data-category={c.code}
          aria-pressed={c.code === shown}
          onClick={() => onPick(i)}
          // The browser leaves one partly in view where it is. Not on a press: it would move from under the pointer.
          onFocus={(e) => {
            if (e.currentTarget.matches(":focus-visible")) reveal(ref.current!, e.currentTarget);
          }}
        >
          {c.name}
        </button>
      ))}
    </div>
  );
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
