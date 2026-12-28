// Wait for the catalog and the current card before using the buttons.
import type { Page } from "./cdp.ts";

/** Waits until your island proof (or the page of faces) has its list of faces and the big card drawn: nothing on it moves after that. */
export async function facesLoaded(page: Page, what: string): Promise<void> {
  await page.waitFor(
    `(() => {
      const card = document.querySelector("[data-face-card]");
      const listed = document.querySelector("[data-faces-change]:not(:disabled), [data-faces-unavailable], [data-face-grid]");
      return (listed && card && card.dataset.drawn !== undefined && card.dataset.drawn === card.dataset.face) || null;
    })()`,
    what,
    30_000,
  );
}
