// The section noChannelAtTheThirdTap of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { cardWithoutChannel } from "../tools/backend.ts";
import { cardTold, say } from "../tools/copy.ts";
import { check, emulator } from "../tools/run.ts";
import { field, find, hideKeyboard, press, shows, waitText, wholeScreen } from "../tools/screen.ts";
import { hold, pinsHanded, server, waitingTaps } from "../tools/server.ts";
import { PANEL, UPDATE_ACCOUNTS, atHome, pinAndTap, recordsSent, startFromHome } from "../tools/steps.ts";

/**
 * The third tap with a card the secure channel cannot be made with: nothing more to do with this card on this phone, so the card
 * proof is over, and the only button is 回到開頭.
 */
export async function noChannelAtTheThirdTap(account: string): Promise<void> {
  console.log("\na card without a secure channel at the third tap");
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
  await hold(cardWithoutChannel);
  await waitText(say("app_stops.channel"), "the third tap: the sentence for a card without a secure channel", 20_000);
  const s = wholeScreen();
  shows(s, "the third tap, no secure channel,", [say("app_sign.title"), say("app_stops.channel"), say("accounts.restart")]);
  for (const a of [say("app_read.tap_again"), say("app_sign.button_sign"), say("app_read.pin_again"), say("common.back"), say("common.cancel")]) check(!s.includes(a), `the third tap, no secure channel: no "${a}"`);
  check(field("pin").text === "" && pinsHanded === handed, "the third tap, no secure channel: the card was not handed the PIN, and its field is empty");
  press(say("accounts.restart"));
  await atHome("the home screen, after 回到開頭", 20_000);
  check(waitingTaps.length === 0 && recordsSent() === sent, "the third tap, no secure channel: no tap waits, nothing was sent");
  check(cardTold(account).test(find((n) => n.id === "home-card", "the card of the home screen").description), `the third tap, no secure channel: the phone still keeps the island proof of ${account}`);
}
