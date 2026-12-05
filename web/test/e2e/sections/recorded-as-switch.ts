// Day 3: a list the screen called unchanged, recorded as a switch.
// Loaded by ../ui.ts, in its order: what the steps before left (the card's records, the day) is what these start from.

import { fill } from "../../../src/ui/copy.ts";
import { EXAMPLE_NAME, THREADS_NAME, EXAMPLE, THREADS, check } from "../tools/run.ts";
import { at, A, K, C } from "../tools/copy.ts";
import { page } from "../tools/browser.ts";
import { setDay } from "../tools/days.ts";
import { type AccountsSeen, waitConfirm } from "../tools/accounts.ts";
import { rewrite } from "../tools/intercept.ts";
import { tryStep } from "../tools/try-step.ts";
import { toAccounts, checkDeclared, checkConfirm, finish } from "../tools/proof.ts";

// Day 3 -----------------------------------------------------------------------------

await setDay(3);

// The card's state says the Threads account is @dave already (changed on its way): the screen
// says nothing changes. The proof log records a switch from @bob, and the first screen after it says that what was
// recorded is not what step 5 said.
await tryStep("a list the screen called unchanged, recorded as a switch (the card's state wrong): kind_mismatch", async () => {
  // A state the rules can produce (the device does not read one they cannot): as if the card had switched to @dave.
  const undo = await rewrite("*/api/v1/card-state", (b) => {
    b.platforms.threads.current = "dave";
    b.platforms.threads.last_declared = "dave";
  });
  let st: AccountsSeen;
  try {
    st = await toAccounts();
  } finally {
    await undo();
  }
  checkDeclared("dave already", st, [[EXAMPLE_NAME, "a-b"], [THREADS_NAME, at("dave")]], 1);
  // 更新島民證明: the list as the screen shows it, nothing typed.
  await page.clickButton(A.refresh);
  checkConfirm(
    "said unchanged",
    await waitConfirm(),
    [
      [EXAMPLE, EXAMPLE_NAME, "a-b", [K.unchanged]],
      [THREADS, THREADS_NAME, at("dave"), [K.unchanged]],
    ],
    C.confirm.button_refresh,
  );
  const seen = await finish({
    label: "recorded a switch",
    button: C.confirm.button_refresh,
    card: [
      [EXAMPLE_NAME, "a-b"],
      [THREADS_NAME, at("dave")],
    ],
    record: [
      [EXAMPLE_NAME, "a-b", [K.unchanged]],
      // kinds.switch names the account the screen took for the current one.
      [THREADS_NAME, at("dave"), [fill(K.switch, { previous: at("dave") })]],
    ],
    mismatch: [THREADS],
    screenshots: "mismatch",
  });
  const { expected, switchUsed } = seen!.record!;
  check(
    expected === fill(C.done.mismatch_expected, { expected: K.unchanged }) && switchUsed === C.done.mismatch_switch_used,
    `under the row: what step 5 said ("${expected}"), and that a switch was used ("${switchUsed}")`,
  );
});
