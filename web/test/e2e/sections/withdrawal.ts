// Day 2: everything withdrawn, then declared again.

import { fill } from "../../../src/ui/copy.ts";
import { EXAMPLE, EXAMPLE_NAME, THREADS, THREADS_NAME, check } from "../tools/run.ts";
import { A, count, at, K, C } from "../tools/copy.ts";
import { PAGE_ORIGIN } from "../tools/server.ts";
import { browser, page } from "../tools/browser.ts";
import { dayOf } from "../tools/cards.ts";
import { setDay } from "../tools/days.ts";
import { messageText } from "../tools/screen.ts";
import { openEdit, typeRows, waitConfirm } from "../tools/accounts.ts";
import { screenshot } from "../tools/screenshots.ts";
import { tryRecordStep, tryStep } from "../tools/try-step.ts";
import { lastLanded, NO_ACCOUNT } from "../tools/done.ts";
import { toAccountsWithPrior, checkRows, checkConfirm, finish, checkAccountsNotes } from "../tools/proof.ts";

// Day 2 -----------------------------------------------------------------------------

await setDay(2);

await tryStep("confirm everything withdrawn", async () => {
  await toAccountsWithPrior({ last: dayOf(1), accounts: { [EXAMPLE]: { name: "a-b", switches: 0, withdrawn: true }, [THREADS]: { name: "bob", switches: 2 } } });
  checkRows("withdraw all", (await openEdit()).rows, {
    [EXAMPLE]: [EXAMPLE_NAME, "", [fill(A.row_withdrawn, { last_declared: "a-b" }), count(0)]],
    [THREADS]: [THREADS_NAME, "bob", [count(2)]],
  });
  await screenshot("withdraw-all-4-accounts");
  await typeRows({ [THREADS]: "" });
  checkConfirm("withdraw all", await waitConfirm(), [[THREADS, THREADS_NAME, at("bob"), [K.withdraw]]], C.confirm.button_withdraw_all);
  await screenshot("withdraw-all-5-confirm");
});
await tryRecordStep("everything withdrawn and the card's page changes", async () => {
  // The cardholder looks at their page just before: the browser keeps it for 60 seconds, as it was.
  const before = await browser.newPage();
  await before.send("Page.enable");
  await before.goto(PAGE_ORIGIN + lastLanded);
  check((await before.text("h1")).includes(at("bob")), `the card's page before everything is withdrawn: "${await before.text("h1")}"`);
  await browser.send("Target.closeTarget", { targetId: before.targetId });
  await finish({ label: "withdraw all", button: C.confirm.button_withdraw_all, card: [], record: [[THREADS_NAME, at("bob"), [K.withdraw]]], screenshots: "withdraw-all" });
  // The page the cardholder is on, in this tab.
  check((await page.text("h1")) === NO_ACCOUNT, `everything withdrawn: the card's page as it is now, not as the browser kept it, "${await page.text("h1")}"`);
});

await tryStep("no account now: refuse empty list, then confirm both declarations again", async () => {
  const st = await toAccountsWithPrior({ last: dayOf(2), accounts: { [EXAMPLE]: { name: "a-b", switches: 0, withdrawn: true }, [THREADS]: { name: "bob", switches: 2, withdrawn: true } } });
  check(JSON.stringify(st.lead) === JSON.stringify([A.nothing_now, A.fill_one]), `step 4: ${JSON.stringify(st.lead)}`);
  checkAccountsNotes("nothing", st, "nothing");
  checkRows("nothing", st.rows, {
    [EXAMPLE]: [EXAMPLE_NAME, "", [fill(A.row_withdrawn, { last_declared: "a-b" }), count(0)]],
    [THREADS]: [THREADS_NAME, "", [fill(A.row_withdrawn, { last_declared: at("bob") }), count(2)]],
  });
  await page.clickButton(C.common.next);
  check((await messageText()) === A.need_one, `下一步 with an empty list, no account now: "${await messageText()}"`);
  await screenshot("nothing-4-accounts-need-one");
  await typeRows({ [EXAMPLE]: "a-b", [THREADS]: "bob" });
  checkConfirm(
    "both again",
    await waitConfirm(),
    [
      [EXAMPLE, EXAMPLE_NAME, "a-b", [K.again]],
      [THREADS, THREADS_NAME, at("bob"), [K.again]],
    ],
    C.confirm.button_declare,
  );
  await screenshot("again-5-confirm");
});
await tryRecordStep("both accounts are recorded as declarations again", async () => {
  await finish({
    label: "both again",
    button: C.confirm.button_declare,
    card: [
      [EXAMPLE_NAME, "a-b"],
      [THREADS_NAME, at("bob")],
    ],
    record: [
      [EXAMPLE_NAME, "a-b", [K.again]],
      [THREADS_NAME, at("bob"), [K.again]],
    ],
  });
});
