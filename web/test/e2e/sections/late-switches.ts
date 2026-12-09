// Days 6 to 8: the fourth and fifth switches, and none left.

import { fill } from "../../../src/ui/copy.ts";
import { EXAMPLE, EXAMPLE_NAME, THREADS, THREADS_NAME, check } from "../tools/run.ts";
import { count, K, at, C, A } from "../tools/copy.ts";
import { dayOf } from "../tools/cards.ts";
import { page } from "../tools/browser.ts";
import { setDay } from "../tools/days.ts";
import { componentCount, challengeCount, recordCount, refused } from "../tools/counts.ts";
import { step } from "../tools/screen.ts";
import { openEdit, typeRows, waitConfirm, rowsOnScreen, waitDoneOrMessage } from "../tools/accounts.ts";
import { screenshot } from "../tools/screenshots.ts";
import { rewrite } from "../tools/intercept.ts";
import { tryRecordStep, tryStep } from "../tools/try-step.ts";
import { checkReport } from "../tools/turned-away.ts";
import { toAccounts, toAccountsWithPrior, checkRows, checkConfirm, finish, backAtTheBeginning } from "../tools/proof.ts";

/** A fourth or fifth switch, made on the web like the first three. */
async function confirmLateSwitch(label: string, from: string, to: string, used: number, day: number): Promise<void> {
  await toAccountsWithPrior({ last: dayOf(day), accounts: { [EXAMPLE]: { name: "a-b", switches: 0 }, [THREADS]: { name: from, switches: used } } });
  checkRows(label, (await openEdit()).rows, { [EXAMPLE]: [EXAMPLE_NAME, "a-b", [count(0)]], [THREADS]: [THREADS_NAME, from, [count(used)]] });
  await typeRows({ [THREADS]: to });
  checkConfirm(
    label,
    await waitConfirm(),
    [
      [EXAMPLE, EXAMPLE_NAME, "a-b", [K.unchanged]],
      [THREADS, THREADS_NAME, at(to), [fill(K.switch, { previous: at(from) }), used + 1 === 5 ? C.confirm.uses_final_switch : fill(C.confirm.uses_switch, { switches_left: 5 - used - 1 })]],
    ],
    C.confirm.button_declare,
  );
}

async function recordLateSwitch(label: string, from: string, to: string): Promise<void> {
  await finish({
    label,
    button: C.confirm.button_declare,
    card: [
      [EXAMPLE_NAME, "a-b"],
      [THREADS_NAME, at(to)],
    ],
    record: [
      [EXAMPLE_NAME, "a-b", [K.unchanged]],
      [THREADS_NAME, at(to), [fill(K.switch, { previous: at(from) })]],
    ],
  });
}

await setDay(6);
await tryStep("confirm the fourth switch (@dave to @erin)", () => confirmLateSwitch("the fourth switch", "dave", "erin", 3, 3));
await tryRecordStep("the fourth switch is recorded", () => recordLateSwitch("the fourth switch", "dave", "erin"));
await setDay(7);
await tryStep("confirm the fifth switch (@erin to @frank)", () => confirmLateSwitch("the fifth switch", "erin", "frank", 4, 6));
await tryRecordStep("the fifth switch is recorded", () => recordLateSwitch("the fifth switch", "erin", "frank"));
await setDay(8);

await tryStep("5 switches: step 4 refuses another account", async () => {
  await toAccountsWithPrior({ last: dayOf(7), accounts: { [EXAMPLE]: { name: "a-b", switches: 0 }, [THREADS]: { name: "frank", switches: 5 } } });
  checkRows("five switches", (await openEdit()).rows, { [EXAMPLE]: [EXAMPLE_NAME, "a-b", [count(0)]], [THREADS]: [THREADS_NAME, "frank", [count(5), A.row_can_clear]] });
  await screenshot("used-up-4-accounts");
  const requests = componentCount();
  const challenges = challengeCount();
  await typeRows({ [THREADS]: "gina" });
  const why = (await rowsOnScreen()).find((r) => r.platform === THREADS)!.why;
  check(why === A.row_cannot_switch && (await page.eval<boolean>(`!!${step("accounts")}`)), `a sixth switch: refused, the sentence under the row ("${why}")`);
  await screenshot("used-up-4-accounts-refused");
  check(componentCount() === requests && challengeCount() === challenges, "refused: nothing asked of the component, no challenge");
  await page.clickButton(C.common.cancel);
  await backAtTheBeginning("取消 after 5 switches");
});
await tryRecordStep("a sixth switch is refused by the record rules (switch_limit)", async () => {
  const undo = await rewrite("*/api/v1/card-state", (b) => void (b.platforms.threads.switch_count = 2));
  try {
    await toAccounts({ samePage: true });
  } finally {
    await undo();
  }
  await typeRows({ [THREADS]: "gina" });
  await waitConfirm();
  const before = await recordCount();
  await page.clickButton(C.confirm.button_declare);
  const d = await waitDoneOrMessage();
  const id = await page.text("[data-request-id]");
  check(!d.done && d.item === "submit" && d.message === `${C.stops.switch_limit}\n${fill(C.stops.request_id, { request_id: id })}`, `the record rules' switch_limit, under 送出: ${JSON.stringify(d.message)}`);
  await checkReport("switch_limit", id);
  check((await recordCount()) === before && refused("switch_limit"), "nothing appended; the Worker answered switch_limit");
  await screenshot("switch-limit-5-progress");
});
