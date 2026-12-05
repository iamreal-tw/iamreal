// The day the test is on: the Worker's clock, the page's and the day's CRL move together.

import { inThisHalf } from "./run.ts";
import { dayOf, AHEAD, crls, g3CrlOf } from "./cards.ts";
import { site, mirror } from "./server.ts";
import { page } from "./browser.ts";

/**
 * The test's clock, the Worker's and the page's together, runs `day` whole
 * days ahead of the machine's (setDay below): the back end writes at most 3
 * records of a card a day (docs/api/card-proof.md, `daily_limit`), and this
 * test makes many with one card. Each day the fake MOICA publishes a CRL dated that day.
 *
 * Under those whole days, all three run `AHEAD` of the machine's clock, so
 * that the run starts at noon in Taiwan (clock.ts): what the test expects
 * and what the page shows are never on two sides of midnight (#219).
 */
export let day = 0;
export const today = () => dayOf(day);
/** The highest G3 CRL number published so far: what the browser remembers once it used it. */
export let g3Number = 300;
// The page's clock: Date.now, which the engine reads (src/index.ts), runs
// `AHEAD` and `day` days ahead, in every load of the page, set before its scripts run.
// The setter changes it in a page already loaded (the card proofs on one
// page load); it is not enumerable, so the checks of what the page keeps
// (foundOnPage) see the page's own globals only.
const clockSource = (n: number) => `(() => {
  const now = Date.now.bind(Date);
  let days = ${n};
  Object.defineProperty(window, "__iamrealClockDays", { set: (d) => { days = d; } });
  Date.now = () => now() + ${AHEAD} + days * 86400000;
})()`;
let clockScript = (await page.send("Page.addScriptToEvaluateOnNewDocument", { source: clockSource(0) })).identifier as string;
/**
 * Moves the Worker's and the page's clocks to `n` days ahead, and has the
 * fake MOICA publish that day's CRL, which the Worker's mirror fetches.
 */
export async function setDay(n: number): Promise<void> {
  if (!inThisHalf()) return;
  await nextPagesOn(n);
  await page.eval(`window.__iamrealClockDays = ${n}`).catch(() => undefined);
}
/** setDay() but for the page on the screen, whose clock goes on as it is. */
export async function nextPagesOn(n: number): Promise<void> {
  day = n;
  await site.setClockAhead(AHEAD + n * 86_400_000);
  crls.G3 = await g3CrlOf(n);
  g3Number = 300 + n;
  await mirror();
  await page.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: clockScript });
  clockScript = (await page.send("Page.addScriptToEvaluateOnNewDocument", { source: clockSource(n) })).identifier as string;
  console.log(`\n== day ${n}: ${today()}`);
}
