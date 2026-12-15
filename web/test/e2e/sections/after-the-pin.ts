// From here the steps are in the second half, but for confirm-pressed-again.ts, stopped-taking-card-proofs.ts, early-access.ts and too-many-people.ts. After the PIN: a locked card, a PIN not sent, a card's state or a challenge the page stops at.

import { fill } from "../../../src/ui/copy.ts";
import { sleep } from "../cdp.ts";
import { run, check, PIN, THREADS } from "../tools/run.ts";
import { C } from "../tools/copy.ts";
import { makeCard, dayOf, lockable, main, fresh } from "../tools/cards.ts";
import { worker } from "../tools/server.ts";
import { redactThreads, threadsState } from "../redacted-slot.ts";
import { page } from "../tools/browser.ts";
import { setDay } from "../tools/days.ts";
import { componentCount, cardStateCount, popupCount, recordCount } from "../tools/counts.ts";
import { withoutReport, buttons, step, buttonTexts, waitStep } from "../tools/screen.ts";
import { confirmPin, pinGone, foundOnPage, items, watchList } from "../tools/steps.ts";
import { waitAccounts, typeRows, waitConfirm, waitDoneOrMessage } from "../tools/accounts.ts";
import { screenshot } from "../tools/screenshots.ts";
import { rewrite, intercept } from "../tools/intercept.ts";
import { tryStep } from "../tools/try-step.ts";
import { checkReport } from "../tools/turned-away.ts";
import { toPin } from "../tools/proof.ts";

// The second half: no record of the first one's card is in its proof log. Its day is the one the first half ends on.
run.half = "2";
await setDay(8);

// After the PIN: a locked card, a challenge dated another day, a card's state the page cannot read.
await tryStep("a wrong PIN that locks the card", async () => {
  await toPin(lockable.spec());
  await confirmPin("000000");
  const m = withoutReport(await page.waitFor<string>(`document.querySelector('[data-message]')?.innerText`, "the message"));
  check(m === C.stops.card_locked, `locked: "${m}"`);
  await checkReport("locked", null);
  check(await pinGone(), "locked: the PIN is nowhere");
  const b = await buttons();
  check(b.find((x) => x.text === C.common.back)?.disabled === false && b.find((x) => x.text === C.pin.confirm_card)?.disabled === true, `locked: 上一步 (to read the card again); 確認卡片 cannot be pressed ${JSON.stringify(b)}`);
  await screenshot("locked-3-pin");
});
/** Component windows opened for a request that was never sent (a PIN the bridge does not send). */
export let unusedWindows = 0;
await tryStep("a PIN with +, % or a character that is not ASCII: not sent", async () => {
  for (const bad of ["12+456", "12%456", "１２３４５６"]) {
    await toPin(main.spec());
    const signs = componentCount("MakeSignature");
    const states = cardStateCount();
    const popups = popupCount();
    await confirmPin(bad);
    const m = await page.waitFor<string>(`document.querySelector('[data-message]')?.innerText`, "the message");
    check(m === C.pin.pin_characters, `PIN ${JSON.stringify(bad)}: "${m}"`);
    if (bad === "12+456") await screenshot("pin-characters-3-pin");
    await sleep(500);
    unusedWindows += popupCount() - popups;
    check(componentCount("MakeSignature") === signs && cardStateCount() === states, `PIN ${JSON.stringify(bad)}: nothing sent to the card, no card-state`);
    check((await foundOnPage([bad])).length === 0, `PIN ${JSON.stringify(bad)}: nowhere on the page`);
    check((await buttons()).some((b) => b.text === C.common.back && !b.disabled), `PIN ${JSON.stringify(bad)}: 上一步 is there (to read the card again)`);
  }
});

await tryStep("a card's state the page cannot read (no platforms): stopped under the PIN field", async () => {
  await toPin(fresh.spec());
  const undo = await rewrite("*/api/v1/card-state", (b) => void delete b.platforms);
  try {
    await confirmPin(PIN);
    const m = withoutReport(await page.waitFor<string>(`document.querySelector('[data-message]')?.innerText || null`, "the message"));
    const id = await page.text("[data-request-id]");
    check(m.startsWith(fill(C.stops.server_unreadable, { code: "malformed_response" })), `card-state without platforms: "${m}" (${id})`);
  } finally {
    await undo();
  }
  check(!(await page.eval<boolean>(`!!${step("accounts")}`)) && (await buttons()).some((b) => b.text === C.common.back && !b.disabled), "still step 3, 上一步 to read the card again; no list");
  await screenshot("state-unreadable-3-pin");
});

await tryStep("the cardholder chooses what to do with a redacted Threads account", async () => {
  for (const used of [0, 5]) {
    await toPin(fresh.spec());
    const hidden = { commitment: "ab".repeat(32) };
    const undo = await rewrite("*/api/v1/card-state", body => {
      body.last_card_proof = dayOf(8);
      body.proofs_on_last_date = 1;
      body.platforms.threads = { current: hidden, last_declared: hidden, switch_count: used };
    });
    try {
      const before = await recordCount();
      await confirmPin(PIN);
      await waitStep("accounts", "the redacted account choices");
      const text = await page.text();
      check(text.includes(used ? C.accounts.redacted_exhausted : C.accounts.redacted_current), "the current account stopped being public");
      check(text.includes(C.accounts.redacted_original), "the original account cannot be entered again");
      check((await buttonTexts()).includes(C.accounts.switch) === !used, "replacement is available only with a switch remaining");
      await screenshot(used ? "redacted-exhausted" : "redacted-current");
      await page.clickButton(C.confirm.button_withdraw_all);
      await page.waitFor(`[...document.querySelectorAll("button")].some(b => b.textContent === ${JSON.stringify(C.common.next)} && !b.disabled)`, "fresh card read");
      await page.clickButton(C.common.next);
      await waitStep("pin", "new PIN for withdrawal");
      await confirmPin(PIN);
      await waitConfirm();
      check((await recordCount()) === before, "no submission before the withdrawal is confirmed");
      await page.clickButton(C.common.cancel);
    } finally {
      await undo();
    }
  }
});

await tryStep("a redacted replacement stops at the daily limit after the fresh card read", async () => {
  await toPin(fresh.spec());
  const hidden = { commitment: "ab".repeat(32) };
  const undo = await rewrite("*/api/v1/card-state", body => {
    body.last_card_proof = dayOf(8);
    body.proofs_on_last_date = body.daily_limit;
    body.platforms.threads = { current: hidden, last_declared: hidden, switch_count: 1 };
  });
  try {
    const records = await recordCount();
    await confirmPin(PIN);
    await waitStep("accounts", "the redacted account choices");
    await page.clickButton(C.accounts.switch);
    await page.waitFor(`[...document.querySelectorAll("button")].some(b => b.textContent === ${JSON.stringify(C.common.next)} && !b.disabled)`, "fresh card read");
    await page.clickButton(C.common.next);
    await waitStep("pin", "new PIN for replacement");
    await confirmPin(PIN);
    await page.waitFor('document.querySelector("[data-daily-limit]") !== null', "the daily limit");
    check(!await page.eval<boolean>('!!document.querySelector("input:not(:disabled)")'), "no editable name at the daily limit");
    check(await recordCount() === records, "nothing submitted at the daily limit");
  } finally {
    await undo();
  }
});

await tryStep("a challenge dated another day: stopped under 連線", async () => {
  // From the reading on: the page asks for the challenge before the CRL's index (#553), and signs it at step 5.
  const undo = await intercept("*/api/v1/challenges", (p) =>
    page.send("Fetch.fulfillRequest", {
      requestId: p.requestId,
      responseCode: 200,
      responseHeaders: [{ name: "Content-Type", value: "application/json" }],
      body: Buffer.from(JSON.stringify({ challenge: "2026-01-01.000G40R40M30E209185GR38E1W" })).toString("base64"),
    }),
  );
  await toPin(fresh.spec());
  await confirmPin(PIN);
  await waitAccounts();
  await typeRows({ [THREADS]: "alice" });
  await waitConfirm();
  const signs = componentCount("MakeSignature");
  await page.clickButton(C.confirm.button_declare);
  const d = await waitDoneOrMessage();
  await undo();
  check(!d.done && d.item === "server" && d.message === C.stops.date_mismatch, `challenge of another day, under 連線: "${d.message}" (${d.item})`);
  const list = await items("progress");
  check(JSON.stringify(list.map((i) => i.state)) === JSON.stringify(["halt", "", "", "", ""]), `in progress: 停在這裡, then nothing ${JSON.stringify(list.map((i) => i.state))}`);
  check(JSON.stringify(await buttonTexts()) === JSON.stringify([C.read.read_again]), "再讀一次卡片 only");
  await screenshot("date-5-progress");
  await sleep(500);
  check(componentCount("MakeSignature") === signs, "no second signature");
  const reads = componentCount("GetUserCert");
  await page.clickButton(C.read.read_again);
  await waitStep("read", "再讀一次卡片: step 2");
  for (let i = 0; i < 100 && componentCount("GetUserCert") === reads; i++) await sleep(50);
  check(componentCount("GetUserCert") === reads + 1, "再讀一次卡片: the card read again");
});

// The server says the challenge expired (challenge_unknown) when the record is
// sent: the engine dropped the PIN at the second signature, so the card proof
// starts again from reading the card.
await tryStep("the challenge expired when sent (challenge_unknown): 再讀一次卡片, then the card proof again", async () => {
  await toPin(fresh.spec());
  await confirmPin(PIN);
  await waitAccounts();
  await typeRows({ [THREADS]: "alice" });
  await waitConfirm();
  const before = await recordCount();
  const undo = await intercept("*/api/v1/records", (p) =>
    page.send("Fetch.fulfillRequest", {
      requestId: p.requestId,
      responseCode: 400,
      responseHeaders: [{ name: "Content-Type", value: "application/json" }],
      body: Buffer.from(JSON.stringify({ error: "challenge_unknown" })).toString("base64"),
    }),
  );
  await page.clickButton(C.confirm.button_declare);
  await page.waitFor(`document.querySelector('[data-item="witness"][data-state="now"]') !== null`, "computing the witness");
  await screenshot("independent-5-progress");
  const d = await waitDoneOrMessage();
  await undo();
  check(!d.done && d.item === "submit" && d.message === C.stops.challenge_expired, `the challenge expired, under 送出: "${d.message}" (${d.item})`);
  check(JSON.stringify(await buttonTexts()) === JSON.stringify([C.read.read_again]), `the PIN dropped: 再讀一次卡片 only ${JSON.stringify(await buttonTexts())}`);
  check((await recordCount()) === before, "nothing appended");
  await screenshot("expired-5-progress");
  await watchList();
  await page.clickButton(C.read.read_again);
  const r = await page.waitFor<string>(
    `(() => { const n = [...document.querySelectorAll('main button')].find((b) => b.textContent === ${JSON.stringify(C.common.next)}); return n && !n.disabled && document.querySelector('[data-step="read"]') ? "read" : null; })()`,
    "the card read again",
    30_000,
  );
  check(r === "read", "再讀一次卡片: step 2, every item done");
  await page.clickButton(C.common.next);
  await waitStep("pin", "step 3");
  check(await pinGone(), "step 3 again: the PIN field is empty (the PIN is typed again)");
});

await tryStep("a refused account shows the reason after submission", async () => {
  await toPin(fresh.spec());
  await confirmPin(PIN);
  await waitAccounts();
  await typeRows({ [THREADS]: "alice" });
  await waitConfirm();
  const before = await recordCount();
  const undo = await intercept("*/api/v1/records", (p) =>
    page.send("Fetch.fulfillRequest", {
      requestId: p.requestId,
      responseCode: 400,
      responseHeaders: [{ name: "Content-Type", value: "application/json" }],
      body: Buffer.from(JSON.stringify({ error: "account_redacted" })).toString("base64"),
    }),
  );
  await page.clickButton(C.confirm.button_declare);
  const d = await waitDoneOrMessage();
  await undo();
  check(!d.done && d.item === "submit" && d.message === C.stops.account_redacted, `the account was refused, under 送出: "${d.message}" (${d.item})`);
  check((await recordCount()) === before, "a refused submission leaves the log unchanged");
  await screenshot("account-redacted-5-progress");
  await page.clickButton(C.read.read_again);
  await waitStep("read", "a new attempt starts without leaving the flow");
});

await tryStep("a redacted current account is replaced and withdrawn in the proof log", async () => {
  const card = await makeCard({ serial: "1990567890abcdef1234567890abcdef" });
  const before = (await worker.proofLog.views()).view_cards!;
  await toPin(card.spec());
  await confirmPin(PIN);
  await waitAccounts();
  await typeRows({ [THREADS]: "alice" });
  await waitConfirm();
  await page.click("[data-confirm-sign]");
  check((await waitDoneOrMessage()).done, "the card declared its first account");
  const created = (await worker.proofLog.views()).view_cards!.filter(row => !before.some(old => old.scoped_id === row.scoped_id));
  if (created.length !== 1) throw new Error("expected one newly declared card");
  const id = String(created[0]!.short_id);
  for (const action of ["switch", "withdraw"]) {
    await redactThreads(worker, id, new Date(await page.eval<number>("Date.now()") - 60_000));
    await toPin(card.spec());
    await confirmPin(PIN);
    await waitStep("accounts", "the choices after reading the redacted current account");
    await page.clickButton(action === "switch" ? C.accounts.switch : C.confirm.button_withdraw_all);
    await page.waitFor(`[...document.querySelectorAll("button")].some(b => b.textContent === ${JSON.stringify(C.common.next)} && !b.disabled)`, "the card was read again");
    await page.clickButton(C.common.next);
    await waitStep("pin", "a fresh PIN");
    await confirmPin(PIN);
    if (action === "switch") {
      await waitAccounts();
      await typeRows({ [THREADS]: "alice" });
      await waitConfirm();
      await page.click("[data-confirm-sign]");
      const refusal = await waitDoneOrMessage();
      check(!refusal.done && refusal.item === "submit" && refusal.message.split("\n")[0] === C.stops.account_redacted, `the original account was refused: ${refusal.message}`);
      await page.clickButton(C.read.read_again);
      await page.waitFor(`[...document.querySelectorAll("button")].some(b => b.textContent === ${JSON.stringify(C.common.next)} && !b.disabled)`, "the retry read the card");
      await page.clickButton(C.common.next);
      await waitStep("pin", "the retry requires a fresh PIN");
      await confirmPin(PIN);
      check((await waitAccounts()).mode === "switch", "the retry opens the replacement field directly");
      await screenshot("kept-account-refused-retry");
      await typeRows({ [THREADS]: "bob" });
    }
    const confirm = await waitConfirm();
    if (action === "withdraw") {
      check(confirm.main.includes(fill(C.accounts.redacted_withdraw_kept, { cannot_delete: C.app_sign.cannot_delete })), "withdrawal leaves the old records public");
    } else {
      check(confirm.main.includes(fill(C.confirm.linked_redacted, { account: "@bob" })) && confirm.main.includes(fill(C.confirm.uses_switch, { switches_left: 4 })), "the confirmation explains the link and count");
    }
    await page.click("[data-confirm-sign]");
    check((await waitDoneOrMessage()).done, "the confirmed choice was accepted");
    const state = await threadsState(worker, id);
    check(state.kind === action && state.current === (action === "switch" ? "bob" : null) && state.switch_count === 1, `the recorded ${action} leaves one switch used`);
  }
});
