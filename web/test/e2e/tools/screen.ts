// What is on the screen: the step, its header, its links, its buttons, a click the browser blocks.

import { fill } from "../../../src/ui/copy.ts";
import { Page, sleep } from "../cdp.ts";
import { check } from "./run.ts";
import { C } from "./copy.ts";
import { PAGE_ORIGIN, PAGE } from "./server.ts";
import { browser, page } from "./browser.ts";
import { componentCount, popupCount } from "./counts.ts";
import { checkHeaderOn, step, step1LinksOn } from "./screen-copy.ts";

export { step, stepLine } from "./screen-copy.ts";

// "複製連結" writes to the clipboard; the test reads it back.
await browser.send("Browser.grantPermissions", { origin: PAGE_ORIGIN, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });

/**
 * A stop's text without 回報問題 on its last line (card-proof.md: under every stop that is an error, whose own
 * checks are `checkReport`'s), so that the checks of the sentences read the sentences.
 */
export const withoutReport = (text: string): string => (text.endsWith(`\n${C.stops.report}`) ? text.slice(0, -(C.stops.report.length + 1)) : text);
export const messageText = async () => withoutReport(await page.text("[data-message]"));
export const checkHeader = (name: string, what: string, p: Page = page): Promise<void> => checkHeaderOn(name, what, p);
/** Waits for a step's screen, then checks its header (checkHeader). */
export async function waitStep(name: string, what: string, ms = 30_000): Promise<void> {
  await page.waitFor(step(name), what, ms);
  await checkHeader(name, what);
}
export const whereText = () => page.text("[data-where]");
/** The href of each link on the screen, under the header (checkHeader). */
export const linksOnScreen = () => page.eval<string[]>(`[...document.querySelectorAll('#app .col a')].map((a) => a.getAttribute("href"))`);
/** A screen that links to no other page: the default of steps 1 to 5 (docs/design/principles.md, principle 1). */
export async function noLinkOut(label: string): Promise<void> {
  const links = await linksOnScreen();
  check(links.length === 0, `${label}: no link to another page ${JSON.stringify(links)}`);
}
export const step1Links = (label: string, p: Page = page): Promise<void> => step1LinksOn(label, p);

/** A new page load: step 1. */
export async function open(): Promise<void> {
  await page.goto(PAGE);
  await waitStep("before", "step 1");
}

/** Buttons on the screen: text and whether they can be pressed. */
export const buttons = () => page.eval<{ text: string; disabled: boolean }[]>(`[...document.querySelectorAll('main button')].map((b) => ({ text: b.textContent, disabled: b.disabled }))`);
export const buttonTexts = async () => (await buttons()).map((b) => b.text);

/**
 * Clicks the button from a script, with no user activation: the browser's
 * popup blocker blocks the component's window, as it does when a site is not
 * allowed to open windows. Waits first until the activation of the last real
 * click has expired.
 */
export async function blockedClick(text: string, label: string, o: { pinCleared?: boolean } = {}): Promise<void> {
  await page.waitFor(`!navigator.userActivation.isActive || null`, "the last click's activation to expire", 15_000);
  const requests = componentCount();
  const popups = popupCount();
  const signs = componentCount("MakeSignature");
  await page.eval(`[...document.querySelectorAll('main button')].find((b) => b.textContent === ${JSON.stringify(text)}).click()`);
  const m = await page.waitFor<string>(`document.querySelector('[data-message]')?.innerText || null`, `${label}: the message`, 10_000).catch(() => "");
  check(m === C.common.popup_blocked, `${label}: a blocked window says "${m}"`);
  await sleep(500);
  check(componentCount() === requests && popupCount() === popups && componentCount("MakeSignature") === signs, `${label}: nothing reached the component`);
  // On step 3 the PIN field is emptied by the click, as always: the button waits for the PIN again.
  check((await buttons()).some((b) => b.text === text && b.disabled === !!o.pinCleared), `${label}: the same button ${o.pinCleared ? "is there, waiting for the PIN" : "can be pressed again"}`);
}
