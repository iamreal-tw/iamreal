// The bottom of the page of a card (worker/site/pages.css; design/copy/proof-page.md,
// section 4, block 2), measured in the browser: its spaces, its lines and its targets.
import type { Page } from "./e2e/cdp.ts";

/** What is wrong with the bottom of the page of a card that `page` shows, `width` wide; empty when nothing is. */
export async function proofBottomProblems(page: Page, width: number): Promise<string[]> {
  await page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
  return page.eval<string[]>(`document.fonts.ready.then(() => {
    const problems = [];
    const near = (a, b) => Math.abs(a - b) <= 1;
    const box = (e) => e.getBoundingClientRect();
    const bottom = document.querySelector(".bottom");
    const style = getComputedStyle(bottom);
    if (document.documentElement.scrollWidth > innerWidth) problems.push("the page is wider than the window");
    // On a phone the line across has the space above and below that the line above the last card proof has below it.
    if (innerWidth < 760) {
      const space = parseFloat(getComputedStyle(document.querySelector(".last")).paddingTop);
      const above = box(bottom).top - box([...document.querySelectorAll(".last")].at(-1).lastElementChild).bottom;
      if (!near(above, space) || !near(parseFloat(style.paddingTop), space)) problems.push("above the line " + above + ", below it " + style.paddingTop + ", not " + space);
    }
    // The dot is on the line of both its links.
    const [before, after] = bottom.querySelectorAll(".yours a");
    const dot = document.createRange();
    dot.setStartAfter(before);
    dot.setEndBefore(after);
    if (dot.toString() !== "・") problems.push("between the two links: " + dot.toString());
    const middle = (r) => (r.top + r.bottom) / 2;
    const [b, d, a] = [before, dot, after].map((e) => middle(box(e)));
    if (!near(b, d) || !near(d, a)) problems.push("the dot is at " + d + ", its links at " + b + " and " + a);
    // The paragraphs above the button: one gap, and the small ones one line height, in whole lines.
    const paragraphs = [...bottom.querySelectorAll(":scope > p:not(.mine)")];
    const gaps = paragraphs.slice(1).map((p, i) => box(p).top - box(paragraphs[i]).bottom);
    if (gaps.some((gap) => !near(gap, gaps[0]))) problems.push("the gaps between the paragraphs: " + gaps);
    for (const p of paragraphs.filter((p) => p.matches(".small"))) {
      const line = parseFloat(getComputedStyle(bottom.querySelector(".yours")).lineHeight);
      const lines = box(p).height / line;
      if (Math.abs(lines - Math.round(lines)) > 0.05) problems.push(lines + " lines of " + line + ": " + p.textContent);
    }
    for (const link of bottom.querySelectorAll("a")) {
      if (box(link).height < 44) problems.push("a target " + box(link).height + " high: " + link.textContent);
    }
    return problems;
  })`);
}
