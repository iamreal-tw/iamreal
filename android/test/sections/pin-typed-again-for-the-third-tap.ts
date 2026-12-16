// The section pinTypedAgainForTheThirdTap of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { sleep } from "../emulator.ts";
import { PIN, leaving, otherCard } from "../tools/backend.ts";
import { app, cardTold, say } from "../tools/copy.ts";
import { typeAccount } from "../tools/proof.ts";
import { NAME_MASKED, check, emulator } from "../tools/run.ts";
import { field, find, hideKeyboard, press, shows, visible, waitText, wholeScreen } from "../tools/screen.ts";
import { hold, pinsHanded, waitingTaps } from "../tools/server.ts";
import { pressInSettings } from "../tools/settings.ts";
import { PANEL, atHome, atSign, pinAndTap, pressSign, recordsSent, signButton, step, tap } from "../tools/steps.ts";

/**
 * The third tap with a PIN typed again: 上一步 of the confirmation, where the PIN was dropped, and another list chosen. The step
 * does not go back before the accounts'. What is typed is the field's until a card took it: 取消 of the panel leaves it there to be
 * corrected, another card shuts the field, with 再感應一次 and 上一步, and 上一步 is the accounts, the PIN gone
 * (design/copy/card-proof.md, "app 的來意和步數" and "app：每個畫面").
 */
export async function pinTypedAgainForTheThirdTap(account: string): Promise<void> {
  console.log("\na PIN typed again for the third tap");
  await atHome("the home screen", 10_000);
  const sent = recordsSent();
  await pressInSettings(account, app("settings.switch_account"));
  await waitText(step(1, 4), "the account before the PIN");
  await typeAccount("carol");
  await press(say("common.next"));
  await pinAndTap();
  await waitText(say("app_sign.confirm_title"), "the confirmation of another account", 120_000);
  await press(say("common.back"));
  await waitText(say("accounts.declared_inline", { account }), "the accounts, from the confirmation", 10_000);
  await press(say("common.back"));
  const withdraw = say("accounts.withdraw", { account });
  await waitText(withdraw, "the three choices", 10_000);
  await press(withdraw);
  await atSign("用自然人憑證簽署 for another list");
  const [handed, dots] = [pinsHanded, async (): Promise<string> => (await field("pin")).text];
  {
    const s = await wholeScreen();
    await shows(s, "用自然人憑證簽署 for another list,", [step(2, 3), say("app_sign.button_sign"), say("common.back")]);
    // The list was chosen on the accounts as the card has them: not the one of the first tap.
    await check(!(await visible()).some((n) => n.id === "framed-sentence") && !s.some((t) => t.includes(NAME_MASKED)) && await dots() === "", "用自然人憑證簽署 for another list: no frame of the first list, no name of a card, and the PIN is typed again");
  }
  // One digit wrong, seen once the panel is up.
  await emulator.tap(await field("pin"));
  await emulator.type(`${PIN.slice(0, -1)}${(Number(PIN.at(-1)) + 1) % 10}`);
  await hideKeyboard();
  await pressSign();
  await waitText(PANEL, "the panel of the third tap", 20_000);
  await press(say("common.cancel"));
  await atSign("the PIN's field, the panel given up");
  for (let i = 0; i < 50 && waitingTaps.length > 0; i++) await sleep(100);
  {
    const s = await wholeScreen();
    await shows(s, "the third tap with a PIN typed again, its panel given up,", [step(2, 3), say("app_sign.button_sign"), say("common.back")]);
    await check(!s.includes(say("app_stops.tap_cancelled")) && !s.includes(say("app_read.tap_again")), "the third tap with a PIN typed again, its panel given up: no reason, no 再感應一次");
    await check((await dots()).length === PIN.length && pinsHanded === handed, "the third tap with a PIN typed again, its panel given up: the PIN is in its field, and no card was handed it");
  }
  // Corrected, and another card held to the phone: it gets no PIN.
  await emulator.tap(await field("pin"));
  await emulator.shell("input keyevent KEYCODE_DEL");
  await check((await dots()).length === PIN.length - 1, "the third tap: the PIN in its field can be corrected");
  await emulator.type(PIN.at(-1)!);
  await hideKeyboard();
  await pressSign();
  await hold(otherCard);
  await waitText(say("app_stops.other_card_declare"), "the third tap with a PIN typed again: the sentence for another card", 20_000);
  {
    const s = await wholeScreen();
    await shows(s, "the third tap with a PIN typed again, another card,", [step(2, 3), say("app_read.tap_again"), say("common.back")]);
    await check(!s.includes(say("app_sign.button_sign")) && pinsHanded === handed, "the third tap with a PIN typed again, another card: no PIN handed over, and the buttons are 再感應一次 and 上一步");
  }
  // 上一步: the accounts, the PIN gone; chosen again, it is typed again.
  await press(say("common.back"));
  await waitText(withdraw, "the accounts, from the PIN's step of the third tap", 10_000);
  await press(withdraw);
  await atSign("用自然人憑證簽署 for another list again");
  await check(await dots() === "" && (await visible()).some(signButton), "the PIN's step of the third tap again: the field is empty");
  // The card takes the PIN and leaves: the same PIN, the tap again.
  await emulator.tap(await field("pin"));
  await emulator.type(PIN);
  await hideKeyboard();
  await pressSign();
  await hold(leaving("signing"));
  await waitText(say("app_stops.dropped"), "the third tap with a PIN typed again: the sentence for a card that left after the PIN", 20_000);
  await shows(await wholeScreen(), "the third tap with a PIN typed again, the card left after the PIN,", [say("app_read.tap_again"), say("common.back")]);
  await press(say("app_read.tap_again"));
  await tap();
  await waitText(say("app_sign.confirm_title_withdraw"), "the confirmation of the withdrawal", 120_000);
  await check(pinsHanded === handed + 2, "the third tap with a PIN typed again: the PIN was handed to the card at the tap it left and at the one it signed");
  await shows(await wholeScreen(), "the confirmation of the withdrawal", [step(3, 3)]);
  await press(say("common.cancel"));
  await atHome("the home screen, after 取消", 20_000);
  await check(recordsSent() === sent && waitingTaps.length === 0, "取消 of the confirmation: no record was sent");
  await check(cardTold(account).test((await find((n) => n.id === "home-card", "the card of the home screen")).description), `取消: the phone still keeps the island proof of ${account}`);
}
