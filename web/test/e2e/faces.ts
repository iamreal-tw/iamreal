// Your island proof (step 6) comes up before its faces do. When the list of
// faces and the card's face have been answered, the page draws the row of
// faces, or with no face listed the sentence in its place, above
// 分享到 Threads and 下一步, which moves both down, and makes the share link
// anew. A click is sent to the place its element was at (cdp.ts), so one sent
// before that can land on nothing (#864; on faces.change, in place of the row,
// before it can be pressed): a test waits for the faces before
// it presses anything there.
import type { Page } from "./cdp.ts";

/** Waits until your island proof (or the page of faces) has its list of faces and the big card drawn: nothing on it moves after that. */
export async function facesLoaded(page: Page, what: string): Promise<void> {
  await page.waitFor(
    `(() => {
      const card = document.querySelector("[data-face-card]");
      const listed = document.querySelector("[data-face-row], [data-faces-change]:not(:disabled), [data-faces-unavailable], [data-face-grid]");
      return (listed && card && card.dataset.drawn !== undefined && card.dataset.drawn === card.dataset.face) || null;
    })()`,
    what,
    30_000,
  );
}
