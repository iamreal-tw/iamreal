// 確認卡片 pressed again while the card is confirmed (in the first half).

import { sleep } from "../cdp.ts";
import { run, PIN, check } from "../tools/run.ts";
import { C } from "../tools/copy.ts";
import { main } from "../tools/cards.ts";
import { page } from "../tools/browser.ts";
import { componentCount, cardStateCount } from "../tools/counts.ts";
import { messageText } from "../tools/screen.ts";
import { confirmPin, pinFieldEmpty, pinGone } from "../tools/steps.ts";
import { waitAccounts } from "../tools/accounts.ts";
import { screenshot } from "../tools/screenshots.ts";
import { intercept } from "../tools/intercept.ts";
import { tryStep } from "../tools/try-step.ts";
import { toPin, backAtTheBeginning } from "../tools/proof.ts";

// In the first half: the card of it, which declares accounts.
run.half = "1";
// On step 3, the PIN typed again and 確認卡片 pressed again while the first
// confirmation is under way (the server slow to answer card-state).
await tryStep("確認卡片 pressed again while the card is confirmed: one signature, one card-state", async () => {
  await toPin(main.spec());
  const signs = componentCount("MakeSignature");
  const states = cardStateCount();
  const held: string[] = [];
  let holding = true;
  const undo = await intercept("*/api/v1/card-state", async (p) => {
    if (holding) held.push(p.requestId);
    else await page.send("Fetch.continueRequest", { requestId: p.requestId });
  });
  const release = async (): Promise<void> => {
    holding = false;
    for (const id of held.splice(0)) await page.send("Fetch.continueRequest", { requestId: id }).catch(() => undefined);
  };
  try {
    await confirmPin(PIN);
    for (let i = 0; i < 200 && held.length === 0; i++) await sleep(50);
    check(held.length === 1, "the first card-state is on its way, its answer held");
    const during = await page.eval<{ pin: boolean | null; button: boolean | null; back: boolean | null; working: string }>(`({
      back: [...document.querySelectorAll('main button')].find((b) => b.textContent === ${JSON.stringify(C.common.back)})?.disabled ?? null,
      pin: document.querySelector('#pin')?.disabled ?? null,
      button: [...document.querySelectorAll('main button')].find((b) => b.textContent === ${JSON.stringify(C.pin.confirm_card)})?.disabled ?? null,
      working: document.querySelector('[data-working]')?.innerText ?? "",
    })`);
    check(during.pin === true && during.button === true && during.back === true && during.working === C.pin.signing, `while the card is confirmed, the PIN field, the button and 上一步 cannot be used: ${JSON.stringify(during)}`);
    check(await pinFieldEmpty(), "while the card is confirmed, the PIN field is empty, and so is React's note of what it holds");
    check(await pinGone(), "while the card is confirmed, the PIN is nowhere on the page (the engine holds it)");
    await screenshot("signing-3-pin");
    // Typed and pressed again anyway, with the keyboard and the mouse.
    await confirmPin(PIN);
    await sleep(1500);
    check(componentCount("MakeSignature") === signs + 1, `pressed again: the card was asked to sign once (${componentCount("MakeSignature") - signs} times)`);
    check(cardStateCount() === states + 1, `pressed again: one card-state (${cardStateCount() - states})`);
    check((await messageText()) === "", `pressed again: no message "${await messageText()}"`);
    await release();
    const st = await waitAccounts();
    check(st.state === "declared", `step 4 after the answer: ${st.state}`);
    await sleep(1000);
    check(componentCount("MakeSignature") === signs + 1 && cardStateCount() === states + 1, "the first confirmation, once: one signature, one card-state");
  } finally {
    await release();
    await undo();
  }
  await page.clickButton(C.common.cancel);
  await backAtTheBeginning("取消 after 確認卡片 pressed again");
});
