// The section noChannelAtTheThirdTap of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { card, cardWithoutChannel } from "../tools/backend.ts";
import { cardTold, say } from "../tools/copy.ts";
import { check, emulator } from "../tools/run.ts";
import { field, find, hideKeyboard, press, shot, shows, waitText, wholeScreen } from "../tools/screen.ts";
import { hold, pinsHanded, server, waitingTaps } from "../tools/server.ts";
import { PANEL, UPDATE_ACCOUNTS, atHome, atSign, pinAndTap, recordsSent, startFromHome } from "../tools/steps.ts";

/**
 * A missing secure channel or an unknown answer ends the card proof at the third tap.
 * The next action is 回到開頭 or 重新輸入 PIN 碼, respectively.
 */
export async function noChannelAtTheThirdTap(account: string): Promise<void> {
  for (const unknownAnswer of [false, true]) {
    await stoppedAtTheThirdTap(account, unknownAnswer);
  }
}

async function stoppedAtTheThirdTap(account: string, unknownAnswer: boolean): Promise<void> {
  const why = say(unknownAnswer ? "common.halted" : "app_stops.channel");
  const restart = say(unknownAnswer ? "app_read.pin_again" : "accounts.restart");
  console.log(`\na card proof stopped at the third tap: ${unknownAnswer ? "unknown answer" : "no secure channel"}`);
  await atHome("the home screen", 10_000);
  server.cardStateFromBefore = true;
  const sent = recordsSent();
  startFromHome();
  await pinAndTap();
  await waitText(UPDATE_ACCOUNTS, "the accounts, the card has no account", 120_000);
  emulator.tap(field("account-threads"));
  emulator.type("carol");
  hideKeyboard();
  const handed = pinsHanded;
  press(say("common.next"));
  await waitText(PANEL, "the panel of the third tap", 20_000);
  await hold(unknownAnswer ? JSON.stringify({ ...JSON.parse(await card()), unknown_answer: true }) : cardWithoutChannel);
  await waitText(why, "the third tap: why the card proof stopped", 20_000);
  const s = wholeScreen();
  shows(s, "the third tap stopped,", [say("app_sign.title"), why, restart]);
  for (const a of [say("app_read.tap_again"), say("app_sign.button_sign"), say("common.back"), say("common.cancel")]) check(!s.includes(a), `the third tap stopped: no "${a}"`);
  check(field("pin").text === "" && pinsHanded === handed + (unknownAnswer ? 1 : 0), "the third tap stopped: the PIN field is empty and only the card that signed got the PIN");
  if (unknownAnswer) {
    shot("unknown-card-answer");
    press(restart);
    await atSign("a new card proof asks for a PIN");
    check(field("pin").text === "" && waitingTaps.length === 0, "the new card proof asks for a PIN before waiting for a card");
    press(say("common.cancel"));
  } else {
    press(restart);
  }
  await atHome("the home screen, after 回到開頭", 20_000);
  check(waitingTaps.length === 0 && recordsSent() === sent, "the third tap, no secure channel: no tap waits, nothing was sent");
  check(cardTold(account).test(find((n) => n.id === "home-card", "the card of the home screen").description), `the third tap, no secure channel: the phone still keeps the island proof of ${account}`);
}
