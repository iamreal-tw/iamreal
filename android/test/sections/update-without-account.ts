// The section updateWithoutAccount of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { cardTold, say } from "../tools/copy.ts";
import { check, emulator } from "../tools/run.ts";
import { field, find, hideKeyboard, press, shows, waitText, wholeScreen } from "../tools/screen.ts";
import { pinsHanded, server } from "../tools/server.ts";
import { PANEL, THREADS, UPDATE_ACCOUNTS, atHome, pinAndTap, recordsSent, startFromHome, step, tap } from "../tools/steps.ts";

/**
 * 更新島民證明, and the card held to the phone has no account: the list the card signed (the account the phone remembers) would be
 * a first declaration, not what was pressed. Nothing is sent: the accounts ask for one, as a first island proof does, and the
 * steps are 6 from there on. The account typed there is not the list the card signed, so the card is held to the phone once
 * more. 取消 of the confirmation leaves what the phone keeps.
 */
export async function updateWithoutAccount(account: string): Promise<void> {
  console.log("\n更新島民證明 with a card that has no account");
  await atHome("the home screen", 10_000);
  server.cardStateFromBefore = true;
  const [sent, tapsBefore] = [recordsSent(), server.taps];
  startFromHome();
  await pinAndTap();
  await waitText(UPDATE_ACCOUNTS, "the accounts, the card has no account", 120_000);
  check(!server.cardStateFromBefore, "the card's state was answered as before any record");
  const s = wholeScreen();
  shows(s, "the accounts, from 更新島民證明 with a card that has no account,", [UPDATE_ACCOUNTS, say("accounts.none_yet"), say("accounts.fill_one_single", { platform: THREADS }), THREADS, say("common.next"), say("common.cancel")]);
  check(field("account-threads").text === "" && !s.includes(say("accounts.refresh")) && !s.includes(account), `the accounts: an empty field, and nothing of ${account}, which the phone keeps`);
  check(recordsSent() === sent && server.taps - tapsBefore === 1, "the accounts, the card has no account: nothing was sent, the card held to the phone once so far");
  emulator.tap(field("account-threads"));
  emulator.type("carol");
  hideKeyboard();
  // Not the list the card signed: the line under 下一步 says the card is held to the phone once more.
  shows(wholeScreen(), "the accounts, another account typed,", [say("app_accounts.tap_again")]);
  const handed = pinsHanded;
  press(say("common.next"));
  // The PIN is kept since the first tap: the panel at once.
  await waitText(PANEL, "the panel of the third tap", 20_000);
  await tap();
  await waitText(step(3, 5), "the confirmation, a first account", 120_000);
  check(server.taps - tapsBefore === 2 && pinsHanded === handed + 1, "another list than the one the card signed: another tap, with the PIN kept since the first");
  press(say("common.cancel"));
  await atHome("the home screen, after 取消", 20_000);
  check(recordsSent() === sent, "取消 of the confirmation: no record was sent");
  check(cardTold(account).test(find((n) => n.id === "home-card", "the card of the home screen").description), `取消: the phone still keeps the island proof of ${account}`);
}
