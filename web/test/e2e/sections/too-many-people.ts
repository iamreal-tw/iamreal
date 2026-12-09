// Too many people: at the start, on the way, at the submission.

import { check, PIN, THREADS } from "../tools/run.ts";
import { C } from "../tools/copy.ts";
import { makeCard } from "../tools/cards.ts";
import { component, worker } from "../tools/server.ts";
import { page } from "../tools/browser.ts";
import { componentCount, recordCount, refused } from "../tools/counts.ts";
import { open, buttonTexts, waitStep } from "../tools/screen.ts";
import { readCard, confirmPin, pinGone } from "../tools/steps.ts";
import { waitAccounts, typeRows, waitConfirm, waitDoneOrMessage } from "../tools/accounts.ts";
import { screenshot } from "../tools/screenshots.ts";
import { intercept } from "../tools/intercept.ts";
import { CARD_PROOF_FLOW_PAUSE } from "../skip-flow.ts";
import { tryStep, tryRecordStep } from "../tools/try-step.ts";
import { tooManyOn, tooMany, checkNoReport } from "../tools/turned-away.ts";
import { toAccounts } from "../tools/proof.ts";

const busyCards = { start: await makeCard({ serial: "0b90567890abcdef1234567890abcd01" }), records: await makeCard({ serial: "0b90567890abcdef1234567890abcd02" }), overloaded: await makeCard({ serial: "0b90567890abcdef1234567890abcd03" }) };

await tryStep("too many people: the start turned away before a card is read; the reading's config turned away goes on; card state and challenge asked again with 再試一次, the card not read again", async () => {
  component.card = busyCards.start.spec();
  // The start: config?start answered busy (503), then rate limited (429). Step 1 says so above 下一步, which stays.
  await open();
  await page.waitFor(`[...document.querySelectorAll('main button')].some((b) => b.textContent === ${JSON.stringify(C.common.next)}) || null`, "step 1: 下一步");
  const reads = componentCount();
  for (const [status, code] of [[503, "busy"], [429, "rate_limited"]] as const) {
    const counted: Record<string, unknown>[] = [];
    const start = await tooManyOn("*/api/v1/config?start*", status, code, 1, counted);
    try {
      await page.clickButton(C.common.next);
      await page.waitFor(`document.querySelector('[data-busy]') || null`, `step 1: too many people (${status})`, 15_000);
      check(start.answered() === 1, `step 1: 下一步 asked config with the mark of a start (${status})`);
      check((await page.text("[data-busy]")) === C.before.busy, `step 1, ${status} ${code}: "${await page.text("[data-busy]")}"`);
      check((await page.eval<string>(`document.querySelector('[data-step]')?.dataset.step`)) === "before" && (await buttonTexts()).includes(C.common.next), `step 1, ${status}: still step 1, 下一步 there to press again`);
      check(componentCount() === reads, `step 1, ${status}: nothing asked of the component, no window of it opened`);
      // The counts are told, as a retry: step 1 stays (spec/counts.md, "Reasons").
      await new Promise((r) => setTimeout(r, 300));
      const told = counted.filter((c) => c.event !== "step").map((c) => `${String(c.event)} ${String(c.reason)}`);
      check(JSON.stringify(told) === JSON.stringify([`retry server_${code}`]), `step 1, ${status}: one count, a retry with server_${code} (${JSON.stringify(told)})`);
      if (status === 503) await screenshot("busy-1-before");
    } finally {
      await start.undo();
    }
  }

  // Let through; the config the reading asks (without the mark) rate limited: the card proof goes on with the start's. The
  // challenge the reading asks for (#553) rate limited too: that is no stop, and step 5 asks for its own (below).
  let configs = 0;
  let challenges = 0;
  const reading = await intercept("*/api/v1/*", async (p) => {
    const url: string = p.request.url;
    if (url.endsWith("/api/v1/config") && configs < 5) {
      configs++;
      await tooMany(p, 429, "rate_limited");
    } else if (url.endsWith("/api/v1/challenges") && challenges < 1) {
      challenges++;
      await tooMany(p, 429, "rate_limited");
    } else await page.send("Fetch.continueRequest", { requestId: p.requestId });
  });
  try {
    await page.clickButton(C.common.next);
    await waitStep("read", "step 2");
    check(!(await page.eval<boolean>(`!!document.querySelector('[data-busy]')`)), "step 2: no sentence of too many people");
    const r = await readCard();
    check(configs >= 1, `step 2: the reading asked config without the mark, and was turned away (${configs})`);
    check(challenges === 1, "step 2: the reading asked for a challenge, and was turned away");
    check(r.done, `step 2: the card read, every item done, on the start's config (${r.item} ${r.why})`);
  } finally {
    await reading();
  }

  // The card's state turned away as busy: 再試一次 under the PIN field asks it again, nothing signed again.
  await page.clickButton(C.common.next);
  await waitStep("pin", "step 3");
  const state = await tooManyOn("*/api/v1/card-state", 503, "busy");
  try {
    const signs = componentCount("MakeSignature");
    await confirmPin(PIN);
    await page.waitFor(`document.querySelector('[data-retry]') || null`, "step 3: 再試一次", 30_000);
    const m = await page.text("[data-message]");
    check(m.startsWith(C.stops.too_many), `step 3, card state busy: "${m}"`);
    await checkNoReport("too many");
    check(componentCount("MakeSignature") === signs + 1 && (await pinGone()), "step 3, card state busy: the card signed once, the PIN is nowhere on the page");
    await screenshot("busy-3-pin");
    await page.clickButton(C.progress.retry);
    await waitAccounts();
    check(state.answered() === 1 && componentCount("MakeSignature") === signs + 1, "step 3, 再試一次: the card's state asked again, step 4, nothing signed again");
  } finally {
    await state.undo();
  }

  // The challenge rate limited: under 連線, 回到上一步 and 再試一次; 再試一次 asks again, the card signs, no PIN typed.
  await typeRows({ [THREADS]: "qin" });
  await waitConfirm();
  const challenge = await tooManyOn("*/api/v1/challenges", 429, "rate_limited");
  try {
    const signs = componentCount("MakeSignature");
    const records = await recordCount();
    await page.clickButton(C.confirm.button_declare);
    const d = await waitDoneOrMessage();
    check(!d.done && d.item === "server" && d.message.startsWith(C.stops.too_many), `step 5, challenge rate limited: under 連線 "${d.message}" (${d.item})`);
    await checkNoReport("too many");
    check(JSON.stringify(await buttonTexts()) === JSON.stringify([C.progress.back, C.progress.retry]), `step 5, challenge rate limited: 回到上一步 and 再試一次 ${JSON.stringify(await buttonTexts())}`);
    check(componentCount("MakeSignature") === signs, "step 5, challenge rate limited: no second signature");
    await screenshot("busy-5-challenge");
    await tryRecordStep("retry the challenge and write a proof after rate limiting", async () => {
      // Retry as soon as the screen offers it. The overlap check records every window opened.
      await page.clickButton(C.progress.retry);
      const ok = await waitDoneOrMessage();
      check(ok.done && (await recordCount()) === records + 1 && componentCount("MakeSignature") === signs + 1, `step 5, 再試一次: a challenge, the second signature, one record more (${ok.message})`);
    });
  } finally {
    await challenge.undo();
  }
});

await tryStep("too many people at the submission: 再試一次 sends the same record again", async () => {
  component.card = busyCards.records.spec();
  await toAccounts();
  await typeRows({ [THREADS]: "ren" });
  await waitConfirm();
  const records = await recordCount();
  const submitted: string[] = [];
  const undo = await intercept("*/api/v1/records", async (p) => {
    const { postData } = await page.send("Network.getRequestPostData", { requestId: p.networkId });
    submitted.push(postData);
    if (submitted.length === 1 || CARD_PROOF_FLOW_PAUSE !== null) await tooMany(p, 503, "busy");
    else await page.send("Fetch.continueRequest", { requestId: p.requestId });
  });
  try {
    await page.clickButton(C.confirm.button_declare);
    const d = await waitDoneOrMessage();
    check(!d.done && d.item === "submit" && d.message.startsWith(C.stops.too_many), `the submission busy: under 送出 "${d.message}" (${d.item})`);
    await checkNoReport("too many");
    check(JSON.stringify(await buttonTexts()) === JSON.stringify([C.read.read_again, C.progress.retry]), `the submission busy: 再讀一次卡片 and 再試一次 ${JSON.stringify(await buttonTexts())}`);
    const signs = componentCount("MakeSignature");
    await page.clickButton(C.progress.retry);
    const ok = await waitDoneOrMessage();
    check(submitted.length === 2 && typeof submitted[0] === "string" && submitted[0] === submitted[1], "再試一次 sends the same record bytes");
    check(componentCount("MakeSignature") === signs, "再試一次 never signs again");
    if (CARD_PROOF_FLOW_PAUSE !== null) check(!ok.done && ok.item === "submit" && (await recordCount()) === records, "the isolated retry stops at the fake refusal");
    await tryRecordStep("retry the same submission and write a proof after rate limiting", async () => {
      check(ok.done && (await recordCount()) === records + 1, `再試一次: one record more (${ok.message})`);
    });
  } finally {
    await undo();
  }
});

await tryStep("the proof log overloaded (the Worker's own 503 busy): the screen of too many people; 再試一次 once it is not", async () => {
  component.card = busyCards.overloaded.spec();
  // The challenge the reading asks for (#553) is turned away, so that step 5 asks for its own, which the proof log refuses.
  const early = await tooManyOn("*/api/v1/challenges", 503, "busy");
  try {
    await toAccounts();
  } finally {
    await early.undo();
  }
  check(early.answered() === 1, "overloaded: the reading asked for a challenge, and was turned away");
  await typeRows({ [THREADS]: "sol" });
  await waitConfirm();
  const records = await recordCount();
  await worker.overloadProofLog(true);
  try {
    await page.clickButton(C.confirm.button_declare);
    const d = await waitDoneOrMessage();
    check(!d.done && d.item === "server" && d.message.startsWith(C.stops.too_many) && refused("busy"), `overloaded: as when rate limited, under 連線 "${d.message}" (${d.item})`);
    await checkNoReport("too many");
    check(JSON.stringify(await buttonTexts()) === JSON.stringify([C.progress.back, C.progress.retry]), `overloaded: 回到上一步 and 再試一次 ${JSON.stringify(await buttonTexts())}`);
  } finally {
    await worker.overloadProofLog(false);
  }
  await tryRecordStep("write a proof when the proof log recovers", async () => {
    await page.clickButton(C.progress.retry);
    const ok = await waitDoneOrMessage();
    check(ok.done && (await recordCount()) === records + 1, `no longer overloaded: 再試一次 makes the card proof (${ok.message})`);
  });

});
