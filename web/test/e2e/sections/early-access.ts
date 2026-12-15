// Early access (#1759; design/copy/card-proof/early-access.md): with codes set, step 1 asks for one before a card is read; the
// server refusing it brings the cardholder back there with its sentence; with none set, step 1 is as it was.

import { check } from "../tools/run.ts";
import { C } from "../tools/copy.ts";
import { makeCard } from "../tools/cards.ts";
import { worker, component } from "../tools/server.ts";
import { page } from "../tools/browser.ts";
import { componentCount } from "../tools/counts.ts";
import { buttons, open, waitStep } from "../tools/screen.ts";
import { readCard } from "../tools/steps.ts";
import { screenshot } from "../tools/screenshots.ts";
import { tryStep } from "../tools/try-step.ts";

const codeCard = await makeCard({ serial: "0b90567890abcdef1234567890abcd17" });
/** The Worker's early-access codes, laid over wrangler.jsonc's settings (`setSettings`); the empty string turns it off. */
const setCodes = (codes: string) => worker.setSettings(codes === "" ? {} : { EARLY_ACCESS_CODES: codes });
const CODE = "7K2Q9FM4XD-alice";
const nextDisabled = async (): Promise<boolean | undefined> => (await buttons()).find((b) => b.text === C.common.next)?.disabled;

await tryStep("early access: step 1 asks for the code before a card is read; a refused one brings it back; none set, no field", async () => {
  component.card = codeCard.spec();
  try {
    await setCodes(`${CODE}, second-code`);
    const reads = componentCount();
    await open();
    await page.waitFor(`document.querySelector('[data-early-access]') !== null`, "step 1 asks for the early-access code", 15_000);
    const field = await page.text("[data-early-access]");
    for (const s of [C.early_access.title, C.early_access.lead, C.early_access.label]) check(field.includes(s), `step 1, early access: "${s}"`);
    check(!field.includes(C.early_access.refused), "step 1, early access: no refusal yet");
    check((await nextDisabled()) === true, "step 1, early access: 下一步 cannot be pressed with the field empty");
    check(componentCount() === reads, "step 1, early access: nothing asked of the component");
    await screenshot("early-access-1-before");

    // Text that cannot be a code (not ASCII once full-width letters are made ASCII): refused on step 1, nothing sent.
    await page.type("#early-access-code", "邀請");
    await page.clickButton(C.common.next);
    await page.waitFor(`document.querySelector('[data-early-access-refused]') !== null`, "a code that is not ASCII is refused on step 1", 15_000);
    check((await page.eval<string>(`document.querySelector('[data-step]')?.dataset.step`)) === "before" && componentCount() === reads, "not ASCII: still step 1, nothing asked of the component");
    await page.eval(`document.querySelector('#early-access-code').value = ""`);

    // A code the server does not take: the card's certificate is read, the challenge is refused before the PIN, and step 1 asks again.
    await page.type("#early-access-code", "not-a-code");
    check((await nextDisabled()) === false, "step 1, early access: 下一步 once a code is typed");
    await page.clickButton(C.common.next);
    await waitStep("read", "step 2, with a code typed");
    await page.clickButton(C.read.read_card);
    await page.waitFor(`document.querySelector('[data-early-access-refused]') !== null`, "the refused code brings step 1 back", 60_000);
    check((await page.text("[data-early-access-refused]")) === C.early_access.refused, `step 1, refused: "${await page.text("[data-early-access-refused]")}"`);
    check((await page.eval<string>(`document.querySelector('[data-step]')?.dataset.step`)) === "before", "refused: on step 1");
    check(!(await page.eval<boolean>(`!!document.querySelector('#pin')`)), "refused: no PIN field");
    await screenshot("early-access-1-refused");

    // A listed code, typed with a space around it and its first letters full-width: the card is read through to the PIN.
    await page.type("#early-access-code", ` ７Ｋ２${CODE.slice(3)} `);
    await page.clickButton(C.common.next);
    await waitStep("read", "step 2, with a listed code");
    const r = await readCard();
    check(r.done, `step 2, a listed code: the card is read (${r.item} "${r.why}")`);

    // Turned off: step 1 has no field, and 下一步 can be pressed at once.
    await setCodes("");
    await open();
    await page.waitFor(`[...document.querySelectorAll('main button')].some((b) => b.textContent === ${JSON.stringify(C.common.next)}) || null`, "step 1 with early access off: 下一步");
    check(!(await page.eval<boolean>(`!!document.querySelector('[data-early-access]')`)), "step 1, early access off: no field");
    check((await nextDisabled()) === false, "step 1, early access off: 下一步 can be pressed");
  } finally {
    await setCodes("");
  }
});
