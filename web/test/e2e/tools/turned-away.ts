// 回報問題 under a stop, and the answers of too many people.

import { check } from "./run.ts";
import { C } from "./copy.ts";
import { page } from "./browser.ts";
import { intercept } from "./intercept.ts";

/**
 * 回報問題 under a stop that is an error (card-proof.md, step 5, the request ID and stops.report): the last line of the stop's text, a link to
 * the feedback page in a new tab, with the stop's request ID after the # if it has one (`id`), and no other ID.
 */
export async function checkReport(label: string, id: string | null): Promise<void> {
  const links = await page.eval<string[]>(`[...document.querySelectorAll('[data-report]')].map((a) => [a.textContent, a.getAttribute("href"), a.target, a.rel, a.nextSibling === null].join(" "))`);
  const href = id === null ? "/feedback" : `/feedback#${id}`;
  check((id === null || /^[0-9a-f]{16}$/.test(id)) && JSON.stringify(links) === JSON.stringify([`${C.stops.report} ${href} _blank noopener noreferrer true`]), `${label}: 回報問題 last, opening ${href} in a new tab, and nothing else ${JSON.stringify(links)}`);
}

/** No 回報問題 under a stop that is no error: paused, too many people (card-proof.md, step 5, the request ID and stops.report). */
export async function checkNoReport(label: string): Promise<void> {
  const n = await page.eval<number>(`document.querySelectorAll('[data-report]').length`);
  check(n === 0, `${label}: no 回報問題 (${n})`);
}

// Too many people (ADR-0026, #32) ---------------------------------------------------

/** Answers the paused request `p` (Fetch.requestPaused) as the Worker answers one it turns away as too many. */
export async function tooMany(p: { requestId: string }, status: 429 | 503, code: "rate_limited" | "busy"): Promise<void> {
  await page.send("Fetch.fulfillRequest", {
    requestId: p.requestId,
    responseCode: status,
    responseHeaders: [
      { name: "Content-Type", value: "application/json" },
      { name: "Cache-Control", value: "no-store" },
      { name: "Retry-After", value: "60" },
    ],
    body: Buffer.from(JSON.stringify({ error: code })).toString("base64"),
  });
}

/**
 * The next `n` requests the page sends to `pattern` answered here as the server answers too many people:
 * `status`, `{"error":code}`, `Retry-After: 60`; the ones after go on to the Worker. `answered()` counts them.
 */
export async function tooManyOn(pattern: string, status: 429 | 503, code: "rate_limited" | "busy", n = 1, counts?: Record<string, unknown>[]): Promise<{ undo: () => Promise<void>; answered: () => number }> {
  let answered = 0;
  // With `counts`: every request of the API is seen (one pattern a page), the counts' bodies kept, and only `pattern`'s turned away.
  const part = pattern.replaceAll("*", "");
  const undo = await intercept(counts ? "*/api/v1/*" : pattern, async (p) => {
    const url: string = p.request.url;
    if (counts && url.endsWith("/api/v1/counts") && typeof p.request.postData === "string") counts.push(JSON.parse(p.request.postData));
    if (answered < n && (!counts || url.includes(part))) {
      answered++;
      await tooMany(p, status, code);
    } else await page.send("Fetch.continueRequest", { requestId: p.requestId });
  });
  return { undo, answered: () => answered };
}
