// Day 1: a second platform, a switch, one account withdrawn, the server's daily limit.

import { fill } from "../../../src/ui/copy.ts";
import { THREADS_NAME, EXAMPLE, EXAMPLE_NAME, THREADS, check } from "../tools/run.ts";
import { at, A, count, K, C } from "../tools/copy.ts";
import { DAILY_LIMIT, dayOf, main } from "../tools/cards.ts";
import { page, browser } from "../tools/browser.ts";
import { setDay } from "../tools/days.ts";
import { componentCount, cardStateCount, challengeCount, recordCount, refused } from "../tools/counts.ts";
import { buttonTexts, waitStep, whereText, stepLine } from "../tools/screen.ts";
import { watchList, lastCardProofGone } from "../tools/steps.ts";
import { openEdit, typeRows, waitConfirm, waitAccounts, type AccountsSeen, waitDoneOrMessage } from "../tools/accounts.ts";
import { screenshot } from "../tools/screenshots.ts";
import { intercept, rewrite } from "../tools/intercept.ts";
import { CARD_PROOF_FLOW_PAUSE } from "../skip-flow.ts";
import { tryRecordStep, tryStep } from "../tools/try-step.ts";
import { checkReport } from "../tools/turned-away.ts";
import { toAccounts, toAccountsWithPrior, checkDeclared, checkRows, checkConfirm, finish } from "../tools/proof.ts";

// Day 1 -----------------------------------------------------------------------------

await setDay(1);

await tryStep("a second platform added, with 上一步 back and forth", async () => {
  const st = await toAccountsWithPrior({ last: dayOf(0), accounts: { [THREADS]: { name: "alicia", switches: 1 } } });
  checkDeclared("add", st, [[THREADS_NAME, at("alicia")]], 1);
  checkRows("add", (await openEdit()).rows, { [EXAMPLE]: [EXAMPLE_NAME, "", [A.row_unused]], [THREADS]: [THREADS_NAME, "alicia", [count(1)]] });
  const signs = componentCount();
  const states = cardStateCount();
  const challenges = challengeCount();
  await typeRows({ [EXAMPLE]: "a-b" });
  const want: [string, string, string, string[]][] = [
    [EXAMPLE, EXAMPLE_NAME, "a-b", [K.first]],
    [THREADS, THREADS_NAME, at("alicia"), [K.unchanged]],
  ];
  checkConfirm("add", await waitConfirm(), want, C.confirm.button_declare);
  await screenshot("add-5-confirm");
  await page.clickButton(C.common.back);
  const again = await waitAccounts();
  check(again.rows.find((r) => r.platform === EXAMPLE)?.value === "a-b" && again.rows.find((r) => r.platform === THREADS)?.value === "alicia", "上一步: step 4 with the rows as they were typed");
  await page.clickButton(C.common.next);
  checkConfirm("add, again", await waitConfirm(), want, C.confirm.button_declare);
  check(componentCount() === signs && cardStateCount() === states && challengeCount() === challenges, "back and forth: no signature, no card-state, no challenge");
});
await tryRecordStep("a second platform is recorded", async () => {
  await finish({
    label: "add",
    button: C.confirm.button_declare,
    card: [
      [EXAMPLE_NAME, "a-b"],
      [THREADS_NAME, at("alicia")],
    ],
    record: [
      [EXAMPLE_NAME, "a-b", [K.first]],
      [THREADS_NAME, at("alicia"), [K.unchanged]],
    ],
    screenshots: "add",
  });
});

await tryStep("confirm a switch on Threads (@alicia to @bob)", async () => {
  await toAccountsWithPrior({ last: dayOf(1), accounts: { [EXAMPLE]: { name: "a-b", switches: 0 }, [THREADS]: { name: "alicia", switches: 1 } } });
  await typeRows({ [THREADS]: "bob" });
  checkConfirm(
    "switch",
    await waitConfirm(),
    [
      [EXAMPLE, EXAMPLE_NAME, "a-b", [K.unchanged]],
      [THREADS, THREADS_NAME, at("bob"), [fill(K.switch, { previous: at("alicia") }), fill(C.confirm.uses_switch, { switches_left: 3 })]],
    ],
    C.confirm.button_declare,
  );
  await screenshot("switch-5-confirm");
});
await tryRecordStep("a switch on Threads is recorded (@alicia to @bob)", async () => {
  await finish({
    label: "switch",
    button: C.confirm.button_declare,
    card: [
      [EXAMPLE_NAME, "a-b"],
      [THREADS_NAME, at("bob")],
    ],
    record: [
      [EXAMPLE_NAME, "a-b", [K.unchanged]],
      [THREADS_NAME, at("bob"), [fill(K.switch, { previous: at("alicia") })]],
    ],
    screenshots: "switch",
  });
});

await tryStep("confirm one account withdrawn (the test-example row emptied)", async () => {
  await toAccountsWithPrior({ last: dayOf(1), accounts: { [EXAMPLE]: { name: "a-b", switches: 0 }, [THREADS]: { name: "bob", switches: 2 } }, screenshots: "withdraw-one" });
  checkRows("withdraw one", (await openEdit()).rows, { [EXAMPLE]: [EXAMPLE_NAME, "a-b", [count(0)]], [THREADS]: [THREADS_NAME, "bob", [count(2)]] });
  await typeRows({ [EXAMPLE]: "" });
  checkConfirm(
    "withdraw one",
    await waitConfirm(),
    [
      [EXAMPLE, EXAMPLE_NAME, "a-b", [K.withdraw]],
      [THREADS, THREADS_NAME, at("bob"), [K.unchanged]],
    ],
    C.confirm.button_declare,
  );
  await screenshot("withdraw-one-5-confirm");
});
await tryRecordStep("one account withdrawal is recorded", async () => {
  await finish({
    label: "withdraw one",
    button: C.confirm.button_declare,
    card: [[THREADS_NAME, at("bob")]],
    record: [
      [EXAMPLE_NAME, "a-b", [K.withdraw]],
      [THREADS_NAME, at("bob"), [K.unchanged]],
    ],
    withdrawnLink: true,
    screenshots: "withdraw-one",
  });
});

// The card's state says 2 records today (the answer changed on its way); the
// server finds the third already there when the list is sent.
await tryStep("daily_limit at submission: the error, request ID and fresh card read", async () => {
  const seen: { proofs_on_last_date: number; daily_limit: number }[] = [];
  let st: AccountsSeen;
  if (CARD_PROOF_FLOW_PAUSE !== null) {
    st = await toAccountsWithPrior({ last: dayOf(1), proofs: 2, accounts: { [EXAMPLE]: { name: "a-b", switches: 0, withdrawn: true }, [THREADS]: { name: "bob", switches: 2 } } });
  } else {
    const undo = await rewrite("*/api/v1/card-state", (b) => void (b.proofs_on_last_date = 2), seen);
    try {
      st = await toAccounts();
    } finally {
      await undo();
    }
  }
  check(st.state === "declared", `step 4 with 2 records today: ${st.state}`);
  const before = await recordCount();
  await typeRows({ [EXAMPLE]: "a-b" });
  checkConfirm(
    "again",
    await waitConfirm(),
    [
      [EXAMPLE, EXAMPLE_NAME, "a-b", [K.again]],
      [THREADS, THREADS_NAME, at("bob"), [K.unchanged]],
    ],
    C.confirm.button_declare,
  );
  const signs = componentCount("MakeSignature");
  const undo = CARD_PROOF_FLOW_PAUSE === null ? undefined : await intercept("*/api/v1/records", p =>
    page.send("Fetch.fulfillRequest", {
      requestId: p.requestId,
      responseCode: 400,
      responseHeaders: [
        { name: "Content-Type", value: "application/json" },
        { name: "X-Request-Id", value: "0123456789abcdef" },
      ],
      body: Buffer.from(JSON.stringify({ error: "daily_limit" })).toString("base64"),
    }));
  let d: Awaited<ReturnType<typeof waitDoneOrMessage>>;
  try {
    await page.clickButton(C.confirm.button_declare);
    d = await waitDoneOrMessage();
  } finally {
    await undo?.();
  }
  const id = await page.text("[data-request-id]");
  check(!d.done && d.item === "submit" && d.message === `${fill(C.stops.daily_limit, { daily_limit: seen[0]?.daily_limit ?? DAILY_LIMIT })}\n${fill(C.stops.request_id, { request_id: id })}`, `the server's daily_limit, under 送出: ${JSON.stringify(d.message)} (${d.item})`);
  await checkReport("daily_limit", id);
  const res = browser.responses.filter((r) => r.url.endsWith("/api/v1/records") && r.status === 400).at(-1);
  check(/^[0-9a-f]{16}$/.test(id) && res?.headers["x-request-id"] === id, `the request ID on the screen (${id}) is the response's`);
  await tryRecordStep("the Worker refuses submission because it has three records today", async () => {
    check(seen.length === 1 && seen[0]?.proofs_on_last_date === 3 && refused("daily_limit", id), "the Worker reported three stored records and refused the submission");
  });
  check(componentCount("MakeSignature") === signs + 1, "the second signature, once");
  check((await recordCount()) === before, "nothing was appended");
  check(JSON.stringify(await buttonTexts()) === JSON.stringify([C.read.read_again]), `stopped (the PIN dropped): 再讀一次卡片 only ${JSON.stringify(await buttonTexts())}`);
  await screenshot("daily-limit-5-server");
  // The card proof ended (the PIN was dropped): 再讀一次卡片 is step 2, reading the card in that click.
  const reads = componentCount("GetUserCert");
  await watchList();
  await page.clickButton(C.read.read_again);
  await waitStep("read", "再讀一次卡片: step 2");
  check((await whereText()).includes(stepLine(2)), "再讀一次卡片: 第 2 步");
  const r = await page.waitFor<string>(
    `(() => { const n = [...document.querySelectorAll('main button')].find((b) => b.textContent === ${JSON.stringify(C.common.next)}); return n && !n.disabled ? "read" : (document.querySelector('[data-list="read"] [data-state="halt"]') ? "stopped" : null); })()`,
    "the card read again",
    30_000,
  );
  check(r === "read" && componentCount("GetUserCert") === reads + 1, `再讀一次卡片: the card read again at once (${r})`);
  await lastCardProofGone("再讀一次卡片 after a stop", main);
});
