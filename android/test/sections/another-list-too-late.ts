// The section anotherListTooLate of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { cardTold, say } from "../tools/copy.ts";
import { awayAndBack, clockFromHere } from "../tools/phone.ts";
import { check, emulator, waitUntil } from "../tools/run.ts";
import { field, find, hideKeyboard, press, shot, waitText } from "../tools/screen.ts";
import { pinsHanded, server, waitingTaps } from "../tools/server.ts";
import { PANEL, UPDATE_ACCOUNTS, atHome, atSign, pinAndTap, recordsSent, startFromHome } from "../tools/steps.ts";

/**
 * The app left on the accounts, where another list is to be chosen: the PIN is typed again for the other tap (issue #947). And the signatures'
 * 5 minutes, on the accounts and at the panel of the other tap, which closes half a minute before. The emulator's clock is moved, and back.
 */
export async function anotherListTooLate(account: string): Promise<void> {
  console.log("\nthe app left on the accounts; the signatures' 5 minutes there, and at the panel of another tap");
  for (const where of ["the app left on the accounts", "the accounts as the card has them", "the panel of another tap"]) {
    await atHome("the home screen", 10_000);
    const sent = recordsSent();
    server.cardStateFromBefore = true;
    await startFromHome();
    await pinAndTap();
    await waitText(UPDATE_ACCOUNTS, "the accounts, the card has no account", 120_000);
    const later = await clockFromHere();
    const handed = pinsHanded;
    const another = async (): Promise<void> => {
      await emulator.tap(await field("account-threads"));
      await emulator.type("carol");
      await hideKeyboard();
      await press(say("common.next"));
    };
    if (where === "the app left on the accounts") {
      await awayAndBack();
      await waitText(UPDATE_ACCOUNTS, `${where}: the accounts again`, 20_000);
      await another();
      await atSign(`${where}: the PIN's field, not the panel`);
      await check((await field("pin")).text === "" && waitingTaps.length === 0 && pinsHanded === handed && recordsSent() === sent, `${where}: the PIN is to be typed again, and nothing was handed over or sent`);
      await later(6 * 60);
    } else if (where === "the panel of another tap") {
      await another();
      await waitText(PANEL, where, 20_000);
      await later(4 * 60 + 35);
    } else {
      await later(5 * 60 + 5);
    }
    await waitText(say("app_before.before_confirm_idle"), `${where}: the home screen with the sentence of the signatures' 5 minutes`, 20_000);
    if (where === "the accounts as the card has them") await shot("expired-before-confirmation");
    await waitUntil(() => waitingTaps.length === 0);
    await check(waitingTaps.length === 0 && pinsHanded === handed && recordsSent() === sent, `${where}, the signatures' 5 minutes over: no tap waits, no PIN handed over, nothing sent`);
    await later(0);
    await check(cardTold(account).test((await find((n) => n.id === "home-card", "the card of the home screen")).description), `${where}, the signatures' 5 minutes over: the phone still keeps the island proof of ${account}`);
  }
}
