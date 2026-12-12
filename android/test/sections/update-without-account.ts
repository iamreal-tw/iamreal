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
  await startFromHome();
  await pinAndTap();
  await waitText(UPDATE_ACCOUNTS, "the accounts, the card has no account", 120_000);
  await check(!server.cardStateFromBefore, "the card's state was answered as before any record");
  const s = await wholeScreen();
  await shows(s, "the accounts, from 更新島民證明 with a card that has no account,", [UPDATE_ACCOUNTS, say("accounts.none_yet"), say("accounts.fill_one_single", { platform: THREADS }), THREADS, say("common.next"), say("common.cancel")]);
  await check((await field("account-threads")).text === "" && !s.includes(say("accounts.refresh")) && !s.includes(account), `the accounts: an empty field, and nothing of ${account}, which the phone keeps`);
  await check(recordsSent() === sent && server.taps - tapsBefore === 1, "the accounts, the card has no account: nothing was sent, the card held to the phone once so far");
  await emulator.tap(await field("account-threads"));
  await emulator.type("carol");
  await hideKeyboard();
  // Not the list the card signed: the line under 下一步 says the card is held to the phone once more.
  await shows(await wholeScreen(), "the accounts, another account typed,", [say("app_accounts.tap_again")]);
  const handed = pinsHanded;
  await press(say("common.next"));
  // The PIN is kept since the first tap: the panel at once.
  await waitText(PANEL, "the panel of the third tap", 20_000);
  await tap();
  await waitText(step(3, 5), "the confirmation, a first account", 120_000);
  await check(server.taps - tapsBefore === 2 && pinsHanded === handed + 1, "another list than the one the card signed: another tap, with the PIN kept since the first");
  await press(say("common.cancel"));
  await atHome("the home screen, after 取消", 20_000);
  await check(recordsSent() === sent, "取消 of the confirmation: no record was sent");
  await check(cardTold(account).test((await find((n) => n.id === "home-card", "the card of the home screen")).description), `取消: the phone still keeps the island proof of ${account}`);
}
