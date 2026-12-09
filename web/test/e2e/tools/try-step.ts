// One step of the test: skipped in the other half, a failure in it kept from the steps that follow; and the cards' pages the steps showed.

import { inThisHalf, check } from "./run.ts";
import { site } from "./server.ts";
import { CARD_PROOF_FLOW_PAUSE } from "../skip-flow.ts";
import { page } from "./browser.ts";

export const tryStep = async (label: string, f: () => Promise<void>) => {
  if (!inThisHalf()) return;
  console.log(`\n== ${label}`);
  try {
    await f();
  } catch (e) {
    check(false, `${label}: ${e instanceof Error ? e.stack : String(e)}`);
    // What the screen showed and what the Worker last refused, to tell a stop of the page from a slow computer.
    const screen = await page.text().catch(() => "(the page does not answer)");
    console.log(`   (the screen: ${JSON.stringify(screen.slice(0, 600))}; the Worker's last refusals: ${JSON.stringify(site.refusals.slice(-3))})`);
  }
};

export async function tryRecordStep(label: string, f: () => Promise<void>): Promise<void> {
  if (!inThisHalf()) return;
  if (CARD_PROOF_FLOW_PAUSE !== null) {
    console.log(`SKIP ${label} (${CARD_PROOF_FLOW_PAUSE})`);
    return;
  }
  await tryStep(label, f);
}

/** The short ID of the card's page each card proof done went to. */
export const shown: string[] = [];
