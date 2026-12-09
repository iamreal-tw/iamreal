// Day 5: the third switch, and a platform the page does not know.

import { validSalt } from "iamreal-protocol/declaration-code.ts";
import { sleep } from "../cdp.ts";
import { EXAMPLE, EXAMPLE_NAME, THREADS, THREADS_NAME, check } from "../tools/run.ts";
import { count, C, A, K, at } from "../tools/copy.ts";
import { page } from "../tools/browser.ts";
import { setDay, today } from "../tools/days.ts";
import { componentCount, challengeCount } from "../tools/counts.ts";
import { openEdit, typeRows, waitConfirm, type AccountsSeen } from "../tools/accounts.ts";
import { screenshot } from "../tools/screenshots.ts";
import { rewrite } from "../tools/intercept.ts";
import { CARD_PROOF_FLOW_PAUSE } from "../skip-flow.ts";
import { tryStep, tryRecordStep } from "../tools/try-step.ts";
import { toAccounts, checkRows, backAtTheBeginning, checkConfirm, finish } from "../tools/proof.ts";

function threeSwitches(body: {
  last_card_proof: string; proofs_on_last_date: number;
  platforms: Record<string, { current: string; last_declared: string; switch_count: number }>;
}): void {
  body.last_card_proof = today();
  body.proofs_on_last_date = 1;
  body.platforms[EXAMPLE] = { current: "a-b", last_declared: "a-b", switch_count: 0 };
  body.platforms[THREADS] = { current: "dave", last_declared: "dave", switch_count: 3 };
}

// Day 5 -----------------------------------------------------------------------------

await setDay(5);

await tryStep("3 switches: the row says 2 are left; 取消 on step 5", async () => {
  const undo = CARD_PROOF_FLOW_PAUSE === null ? undefined : await rewrite("*/api/v1/card-state", threeSwitches);
  try {
    await toAccounts();
  } finally {
    await undo?.();
  }
  checkRows("three switches", (await openEdit()).rows, { [EXAMPLE]: [EXAMPLE_NAME, "a-b", [count(0)]], [THREADS]: [THREADS_NAME, "dave", [count(3)]] });
  const signs = componentCount("MakeSignature");
  const challenges = challengeCount();
  await typeRows({ [THREADS]: "dave" });
  await waitConfirm();
  await page.clickButton(C.common.cancel);
  await backAtTheBeginning("取消 on step 5");
  await sleep(500);
  check(componentCount("MakeSignature") === signs && challengeCount() === challenges, "取消 on step 5: no second signature, no challenge");
});

// The server's config without the test-example row: a platform the page does
// not know, on which the card has an account. The row cannot be changed, and
// the account goes back into the list as it is (docs/api/card-proof.md).
await tryStep("a platform the page does not know: the account stays in the displayed list", async () => {
  const endpoints = ["*/api/v1/config"];
  if (CARD_PROOF_FLOW_PAUSE !== null) endpoints.push("*/api/v1/card-state");
  const undo = await rewrite(endpoints, (body, url) => {
    if (url.endsWith("/card-state")) threeSwitches(body);
    else body.platforms = body.platforms.filter((p: { platform: string }) => p.platform !== EXAMPLE);
  });
  let st: AccountsSeen;
  try {
    st = await toAccounts();
  } finally {
    await undo();
  }
  checkRows("unknown", (await openEdit()).rows, { [EXAMPLE]: [EXAMPLE, "a-b", [A.row_unknown_platform], { fixed: true }], [THREADS]: [THREADS_NAME, "dave", [count(3)]] });
  // Threads alone on the table, and an account on a platform the page does not know: more than one.
  check(st.title === A.title, `unknown: step 4's title is that of more than one platform "${st.title}"`);
  await screenshot("unknown-4-accounts");
  await page.clickButton(C.common.next);
  checkConfirm(
    "unknown",
    await waitConfirm(),
    [
      [EXAMPLE, EXAMPLE, "a-b", [K.unchanged]],
      [THREADS, THREADS_NAME, at("dave"), [K.unchanged]],
    ],
    C.confirm.button_refresh,
  );
  await screenshot("unknown-5-confirm");
  await tryRecordStep("the unknown platform account is written with the record", async () => {
    const submissions: Record<string, unknown>[] = [];
    await finish({
      label: "unknown kept",
      button: C.confirm.button_refresh,
      card: [
        [EXAMPLE, "a-b"],
        [THREADS_NAME, at("dave")],
      ],
      record: [
        [EXAMPLE, "a-b", [K.unchanged]],
        [THREADS_NAME, at("dave"), [K.unchanged]],
      ],
      submissions,
      screenshots: "unknown",
    });
    const accounts = submissions[0]?.accounts as { platform: string; username: string; salt: string }[] | undefined;
    check(
      submissions.length === 1 && Array.isArray(accounts) && accounts.length === 2 &&
        accounts[0]?.platform === EXAMPLE && accounts[0].username === "a-b" &&
        accounts[1]?.platform === THREADS && accounts[1].username === "dave" &&
        accounts.every((account) => validSalt(account.salt)) && accounts[0].salt !== accounts[1].salt &&
        submissions.every((s) => !("action" in s) && !("username" in s)),
      "the list sent: the kept account in its place, in byte order, with fresh salts",
    );
  });
});
