// One step of the test: skipped in the other half, a failure in it kept from the steps that follow; and the cards' pages the steps showed.

import { checkpoint, inThisHalf, check } from "./run.ts";
import { site } from "./server.ts";
import { browser, page } from "./browser.ts";

function describeFailure(error: unknown): string {
  if (error instanceof AggregateError) return error.errors.map(describeFailure).join("\n");
  return error instanceof Error ? error.stack ?? error.message : String(error);
}

export const tryStep = async (label: string, f: () => Promise<void>) => {
  if (!inThisHalf()) return;
  checkpoint(label);
  console.log(`\n== ${label}`);
  const crashes = browser.crashes.length;
  try {
    await f();
    // The next navigation gets a new process, so the step may have passed all the same.
    if (browser.crashes.length > crashes) throw new Error("a page's process crashed during this step");
  } catch (e) {
    check(false, `${label}: ${describeFailure(e)}`);
    // A crash is Chrome's own, or the system's: no assertion of this test. What made it crash may still be the page.
    for (const crash of browser.crashes.slice(crashes)) console.log(`   (Chrome lost a page's process: ${crash})`);
    // What the screen showed and what the Worker last refused, to tell a stop of the page from a slow computer.
    const screen = await page.text("main", 1000).catch(() => "(the page does not answer)");
    console.log(`   (the screen: ${JSON.stringify(screen.slice(0, 600))}; the Worker's last refusals: ${JSON.stringify(site.refusals.slice(-3))})`);
  }
};

/** The short ID of the card's page each card proof done went to. */
export const shown: string[] = [];
