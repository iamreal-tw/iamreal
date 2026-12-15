// The maintainer stops taking card proofs, and resumes.

import { readFileSync } from "node:fs";
import { run, check, THREADS } from "../tools/run.ts";
import { C, A } from "../tools/copy.ts";
import { makeCard } from "../tools/cards.ts";
import { worker, component } from "../tools/server.ts";
import { page } from "../tools/browser.ts";
import { componentCount, recordCount, refused } from "../tools/counts.ts";
import { open, buttonTexts, waitStep } from "../tools/screen.ts";
import { readCard } from "../tools/steps.ts";
import { typeRows, waitConfirm, waitDoneOrMessage } from "../tools/accounts.ts";
import { screenshot } from "../tools/screenshots.ts";
import { tryStep } from "../tools/try-step.ts";
import { checkNoReport, tooManyOn } from "../tools/turned-away.ts";
import { toAccounts } from "../tools/proof.ts";

// The maintainer stops taking card proofs (CARD_PROOFS_PAUSED, #105) and resumes ---------

// In the first half, as early-access.ts and too-many-people.ts after it: each has fresh cards of its own, and the
// first half was the shorter (#1757).
run.half = "1";

const pausedCard = await makeCard({ serial: "0b90567890abcdef1234567890abcdef" });
/** Card proofs stopped or taken: the Worker's setting, laid over wrangler.jsonc's (`setSettings`). */
const setPaused = (paused: boolean | "proof_untrusted") => worker.setSettings(paused ? { CARD_PROOFS_PAUSED: paused === true ? "true" : paused } : {});

const pauseCopy = readFileSync(new URL("../../../../design/copy/card-proof/1-before.md", import.meta.url), "utf8")
  .split("### 停止收過卡時")[1]!
  .split("### 人太多的時候")[0]!;
const [, ordinaryPause, , proofIncident] = pauseCopy.split("```").map((block) => block.trim());

await tryStep("card proofs stopped: step 1 says so before a card is read; stopped on the way, under the server's item", async () => {
  component.card = pausedCard.spec();
  try {
    // Stopped before the page opens: step 1 asks config, and its sentence takes the place of 下一步.
    await setPaused(true);
    const reads = componentCount();
    await open();
    await page.waitFor(`document.querySelector('[data-paused]') !== null`, "step 1 says card proofs are stopped", 15_000);
    check((await page.text("[data-paused]")) === ordinaryPause, `step 1, stopped: "${await page.text("[data-paused]")}"`);
    check(!(await buttonTexts()).includes(C.common.next), `step 1, stopped: no 下一步 ${JSON.stringify(await buttonTexts())}`);
    check(componentCount() === reads, "step 1, stopped: nothing asked of the component");
    await screenshot("paused-1-before");

    await setPaused("proof_untrusted");
    await open();
    await page.waitFor(`document.querySelector('[data-paused]') !== null`, "step 1 says existing proofs may be affected", 15_000);
    check((await page.text("[data-paused]")) === proofIncident, "step 1 shows the proof incident sentence");
    check(!(await buttonTexts()).includes(C.common.next) && componentCount() === reads, "proof incident: no 下一步 and no component request");
    await screenshot("paused-1-before-proof-untrusted");

    // Stopped after step 1 said nothing, before 下一步: 下一步 asks config again (the start, #32) and step 1 says so, before a card is read.
    await setPaused(false);
    await open();
    await page.waitFor(`[...document.querySelectorAll('main button')].some((b) => b.textContent === ${JSON.stringify(C.common.next)}) || null`, "step 1 not stopped: 下一步");
    check(!(await page.eval<boolean>(`!!document.querySelector('[data-paused]')`)), "step 1, taken: no sentence of a stop");
    await setPaused("proof_untrusted");
    await page.clickButton(C.common.next);
    await page.waitFor(`document.querySelector('[data-paused]') !== null`, "step 1 says card proofs are stopped, after 下一步", 15_000);
    check((await page.text("[data-paused]")) === proofIncident, "the marked config also shows the proof incident sentence");
    check((await page.eval<string>(`document.querySelector('[data-step]')?.dataset.step`)) === "before" && componentCount() === reads, "下一步 pressed, stopped by then: still step 1, nothing asked of the component");

    // Stopped after the start: step 2 asks config again and stops under 連線, before the PIN.
    await setPaused(false);
    await open();
    await page.waitFor(`[...document.querySelectorAll('main button')].some((b) => b.textContent === ${JSON.stringify(C.common.next)}) || null`, "step 1 not stopped: 下一步");
    await page.clickButton(C.common.next);
    await waitStep("read", "step 2");
    await setPaused("proof_untrusted");
    const r = await readCard();
    check(!r.done && r.item === "download" && r.why === C.stops.paused_proof_untrusted, `step 2, stopped on the way: under ${C.read.download} "${r.why}" (${r.item})`);
    await checkNoReport("paused");
    check((await buttonTexts()).includes(C.read.read_again), `step 2, stopped: 再讀一次卡片, as every stop of step 2 ${JSON.stringify(await buttonTexts())}`);
    check(!(await page.eval<boolean>(`!!document.querySelector('#pin')`)), "step 2, stopped: no PIN field");
    await screenshot("paused-2-read");

    // Stopped between step 4 and the last click: no challenge, its sentence under 連線, 回到開頭 only. The
    // challenge the reading asks for (#553) is turned away, so that step 5 asks for its own.
    await setPaused(false);
    const early = await tooManyOn("*/api/v1/challenges", 503, "busy");
    try {
      await toAccounts();
    } finally {
      await early.undo();
    }
    check(early.answered() === 1, "the reading asked for a challenge, and was turned away");
    await typeRows({ [THREADS]: "pia" });
    await waitConfirm();
    await setPaused("proof_untrusted");
    const signs = componentCount("MakeSignature");
    const records = await recordCount();
    await page.clickButton(C.confirm.button_declare);
    const d = await waitDoneOrMessage();
    check(!d.done && d.item === "server" && d.message.startsWith(C.stops.paused_proof_untrusted), `step 5, stopped: under 連線 "${d.message}" (${d.item})`);
    check(!d.message.includes(C.stops.paused), "step 5 omits the invitation to come back later");
    await checkNoReport("paused");
    check(JSON.stringify(await buttonTexts()) === JSON.stringify([A.restart]), `step 5, stopped: 回到開頭 only ${JSON.stringify(await buttonTexts())}`);
    check(refused("paused") && componentCount("MakeSignature") === signs && (await recordCount()) === records, "step 5, stopped: the server answered paused; no second signature, nothing recorded");
    await screenshot("paused-5-progress");
    await page.clickButton(A.restart);
    await waitStep("before", "回到開頭");
  } finally {
    await setPaused(false);
  }
});

await tryStep("card proofs resumed and the Worker writes a record", async () => {
  component.card = pausedCard.spec();
  // Resumed: a card proof is made as ever.
  await setPaused(false);
  await toAccounts();
  await typeRows({ [THREADS]: "pia" });
  await waitConfirm();
  await page.clickButton(C.confirm.button_declare);
  const records = await recordCount();
  const ok = await waitDoneOrMessage();
  check(ok.done && (await recordCount()) === records + 1, `resumed: the card proof is made, one record more (${ok.message})`);
});
