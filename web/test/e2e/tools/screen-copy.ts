// Screen checks shared by the card proof flow and the two build checks.
import { fill } from "../../../src/ui/copy.ts";
import type { Page } from "../cdp.ts";
import { C } from "./copy.ts";
import { check } from "./run.ts";

export const step = (name: string) => `(document.querySelector('[data-step="${name}"]') !== null)`;

/**
 * The screens whose header is one link to the home page, as on the visitor pages: the choice of a way and step 1,
 * where leaving loses nothing. On the steps after it the header is not a link (card-proof.md, on every step).
 */
const HOME_IN_HEADER = new Set(["choose", "before"]);
/** The steps of the web (card-proof.md, at the top): your island proof 6, hang it 7. With no account new or changed there are 6, with everything withdrawn 5. */
const STEPS = 7;
export async function checkHeaderOn(name: string, what: string, p: Page): Promise<void> {
  const links = await p.eval<{ href: string | null; target: string; mark: boolean; name: string; site: string }[]>(`[...document.querySelectorAll("header a")].map((a) => ({
    href: a.getAttribute("href"), target: a.target, mark: !!a.querySelector("svg"),
    name: a.querySelector("b")?.textContent ?? "", site: a.querySelector("[data-site]")?.textContent ?? "",
  }))`);
  const home = [{ href: "/", target: "", mark: true, name: C.common.service_name, site: C.common.site_name }];
  if (HOME_IN_HEADER.has(name)) check(JSON.stringify(links) === JSON.stringify(home), `${what}: the mark, "${C.common.service_name}" and the site are one link to the home page, in this tab ${JSON.stringify(links)}`);
  else check(links.length === 0, `${what}: the header links nowhere (after step 1) ${JSON.stringify(links)}`);
}
export const stepLine = (n: number, steps = STEPS) => fill(C.common.step, { step: n, steps });

/** Step 1's two links, in the question on how to get a card: a map's search, MOICA's page on applying; each in a new tab, nothing else (card-proof.md, step 1). */
const STEP1_LINKS = [
  [C.before.find_office, "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent("戶政事務所")],
  [C.before.how_to_get_moica, "https://moica.nat.gov.tw/rac.html"],
];
export async function step1LinksOn(label: string, p: Page): Promise<void> {
  const links = await p.eval<[string, string, string][]>(`[...document.querySelectorAll('#app .col a')].map((a) => [a.textContent, a.getAttribute("href"), a.target + " " + a.rel + " " + !!a.closest('.asks details')])`);
  const want = STEP1_LINKS.map(([text, href]) => [text, href, "_blank noopener noreferrer true"]);
  check(JSON.stringify(links) === JSON.stringify(want), `${label}: the two links of how to get a card, in its question, in new tabs ${JSON.stringify(links)}`);
}

/** The phone's own page (card-proof.md, on a phone's browser), at 320 and 390 pixels: space between the title, the app's button and the sentence, the button as wide as the column, and the site's own address in the sentence as a link. */
export async function phonePageOn(label: string, domain: string, p: Page): Promise<void> {
  for (const width of [320, 390]) {
    await p.send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: true });
    const at = await p.eval<{ link: string; text: string; toButton: number; toSentence: number; wide: boolean; fits: boolean }>(`(() => {
      const box = (q) => document.querySelector(q).getBoundingClientRect();
      const [title, button, sentence, link] = [box("main h1"), box("[data-app-link]"), box(".step .lead"), document.querySelector("[data-proof-link]")];
      return { link: link?.href ?? "", text: link?.textContent ?? "", toButton: button.top - title.bottom, toSentence: sentence.top - button.bottom, wide: button.left === title.left && button.right === title.right, fits: document.documentElement.scrollWidth <= innerWidth };
    })()`);
    check(at.link === `https://${domain}/proof` && at.text === `${domain}/proof`, `${label}, ${width} wide: the site's address is a link ${JSON.stringify(at)}`);
    check(at.toButton >= 24 && at.toSentence >= 16 && at.wide && at.fits, `${label}, ${width} wide: space around the button, as wide as the column ${JSON.stringify(at)}`);
  }
}
