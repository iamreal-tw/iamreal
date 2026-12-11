// The section firstWithTheCardsAccount of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { setClocks, tomorrow } from "../tools/backend.ts";
import { say } from "../tools/copy.ts";
import { island } from "../tools/island.ts";
import { typeAccount } from "../tools/proof.ts";
import { check } from "../tools/run.ts";
import { find, press, shot, shows, toTop, waitNode, waitText, wholeScreen } from "../tools/screen.ts";
import { server, waitingTaps } from "../tools/server.ts";
import { atHome, framed, framedAs, getToSign, pinAndTap, recordsSent, step } from "../tools/steps.ts";

/**
 * 取得我的島民證明 on a phone that keeps none, and the account typed before the PIN is the one the card has: the account as
 * it is, so the confirmation is next, of an update (design/copy/card-proof.md, "app 的來意和步數"). 取消 there: nothing sent.
 */
async function firstWithTheCardsAccount(username: string): Promise<void> {
  console.log("\n取得我的島民證明, the account typed is the one the card has");
  const [sent, tapsBefore] = [recordsSent(), server.taps];
  await atHome("the home screen", 10_000);
  await getToSign(username);
  await pinAndTap();
  await waitText(say("app_sign.confirm_title"), "the confirmation", 120_000);
  // Four steps: no face to choose, and no link to put on a profile again.
  await shows(await wholeScreen(), "the confirmation, the account typed is the card's own,", [step(4, 4), say("app_sign.button_publish_proof")]);
  await toTop();
  await check(await framed() === framedAs(`@${username}`), "the confirmation, the account typed is the card's own: the frame has it");
  await check(server.taps - tapsBefore === 2 && recordsSent() === sent, "the account typed is the card's own: the card held to the phone twice, nothing sent");
  await press(say("common.cancel"));
  await atHome("the home screen, after 取消", 20_000);
  await check(recordsSent() === sent && waitingTaps.length === 0, "取消 of the confirmation: no record was sent");
}

/**
 * The next day, by the back end's clock and the emulator's. The phone keeps none (忘記, as a phone that is new to the card), and the card
 * has an account. 取得我的島民證明 with that very account typed: the account as it is, straight to the confirmation.
 */
export async function nextDayWithTheCardsAccount(): Promise<void> {
  await setClocks(new Date(`${tomorrow}T12:00:00+08:00`));
  island.day = tomorrow;
  await firstWithTheCardsAccount("alice");

  const sent = recordsSent();
  for (const [used, dailyLimit] of [[0, false], [5, false], [0, true]] as const) {
    server.currentRedactedSwitchCount = used;
    try {
      await getToSign("alice");
      await pinAndTap();
      await waitText(say(used ? "accounts.redacted_exhausted" : "accounts.redacted_current"), "stopped before generating a proof", 120_000);
      await check((await wholeScreen()).includes(say("accounts.redacted_original")), "the old account cannot be entered again");
      await check((await wholeScreen()).includes(say("accounts.switch")) === !used, "a switch is offered only when available");
      if (!dailyLimit) await shot(used ? "redacted-exhausted" : "redacted-current");
      if (used === 0) {
        await press(say("accounts.switch"));
        await waitNode(node => node.id === "account-threads", "the replacement account field");
        await typeAccount("bob");
        await press(say("common.next"));
      } else {
        await press(say("confirm.button_withdraw_all"));
      }
      if (dailyLimit) server.redactedDailyLimitOn = island.day;
      await pinAndTap();
      if (dailyLimit) {
        await waitText(say("stops.daily_limit", { daily_limit: 3 }), "the replacement reached the daily limit", 120_000);
        await check(!(await wholeScreen()).includes(say("common.next")) && recordsSent() === sent, "the exhausted attempt cannot sign or submit");
        await press(say("accounts.restart"));
        await atHome("the daily limit ends the replacement");
        continue;
      }
      await waitText(say(used ? "app_sign.confirm_title_withdraw" : "app_sign.confirm_title"), "a fresh tap leads to confirmation", 120_000);
      if (!used) {
        const warning = say("confirm.linked_redacted", { account: "@bob" }) + say("confirm.uses_switch", { switches_left: 4 });
        await find(node => node.text === warning, "the new name is linked to the old records and consumes a switch");
      }
      await check(recordsSent() === sent, "nothing submitted before confirmation");
      await press(say("common.cancel"));
      await atHome("cancelled withdrawal", 20_000);
    } finally {
      server.currentRedactedSwitchCount = null;
      server.redactedDailyLimitOn = null;
    }
  }
  server.withdrawnRedacted = true;
  await getToSign("alice");
  await pinAndTap();
  await waitText(say("app_sign.confirm_title"), "the confirmation after a redacted withdrawal", 120_000);
  const warning = say("confirm.linked_redacted", { account: "@alice" }) + say("confirm.uses_switch", { switches_left: 4 });
  await find(node => node.text === warning, "the linkage and the cost of the switch");
  await shot("switch-after-redacted-withdrawal");
  await press(say("common.back"));
  await find(node => node.text === say("accounts.row_no_switches_yet", { switches_left: 5 }), "the withdrawn slot's remaining switches");
  await shot("accounts-after-redacted-withdrawal");
  await press(say("common.cancel"));
  await atHome("the home screen after cancelling the switch", 20_000);
  await check(recordsSent() === sent, "cancelling the switch sent no record");
}
