// The section leavingTheApp of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { PIN, leaving } from "../tools/backend.ts";
import { say } from "../tools/copy.ts";
import { awayAndBack, clockFromHere, shadeDownAndUp, waitForAppToStop } from "../tools/phone.ts";
import { APP, check, emulator, waitUntil } from "../tools/run.ts";
import { field, hideKeyboard, press, textsOf, visible, waitNode, waitText } from "../tools/screen.ts";
import { asked, holdAnswer, pinsHanded, server, waitingTaps } from "../tools/server.ts";
import { PANEL, atHome, getToSign, pinAndTap, pressSign, recordsSent, typePin } from "../tools/steps.ts";

/**
 * The app left or the phone locked with a PIN on it (issue #947): the PIN is gone when the app is back, and the card proof goes on with it
 * typed again. What counts as leaving is in android/README.md, "什麼算離開 app"; the place of the accounts is [anotherListTooLate]'s.
 */
export async function leavingTheApp(): Promise<void> {
  console.log("\nthe app left with a PIN on the phone");
  const sent = recordsSent();
  const handed = pinsHanded;
  const front = `am start -n ${APP}/tw.iamreal.app.MainActivity`;
  const empty = async (where: string): Promise<void> => {
    await waitNode((node) => node.id === "pin", `${where}: the PIN's field again`);
    await hideKeyboard();
    const s = textsOf(await visible());
    await check((await field("pin")).text === "" && !s.some((t) => t.includes("PIN 碼還在")), `${where}: the PIN's field is empty, to be typed again, and nothing says it is still there`);
    await check(waitingTaps.length === 0 && !s.includes(PANEL), `${where}: no panel, and the app waits for no card`);
  };
  // Not left: another app beside it on a split screen (3 is the half above, 4 the one below), touched and left again.
  // Each step waits for the window that has the focus, not for a fixed time: what is on the screen is read of that window.
  const settings = "com.android.settings";
  const beside = async (): Promise<string> => await emulator.shell("dumpsys window | grep mCurrentFocus");
  const focusOn = async (pkg: string, what: string): Promise<void> => {
    if (!(await waitUntil(async () => (await beside()).includes(`${pkg}/`), 20_000))) throw new Error(`${what}: ${pkg} never had the focus. ${(await beside()).trim()}`);
  };
  await emulator.shell(`am force-stop ${APP}; am force-stop ${settings}`);
  await emulator.shell(`am start --windowingMode 3 -n ${APP}/tw.iamreal.app.MainActivity`);
  await focusOn(APP, "the app on half of a split screen");
  await emulator.shell("am start --windowingMode 4 -a android.settings.SETTINGS");
  await focusOn(settings, "the system's settings on the other half");
  // The app has most of it: the buttons are where they can be pressed without the screen scrolled.
  await emulator.shell("am stack resize-docked-stack 0 0 1080 1750 0 0 1080 1750");
  // The app touched at the status bar's height, above everything that takes a press, until its half has the focus.
  const touchTheApp = async (): Promise<void> => {
    const touched = await waitUntil(async () => {
      await emulator.shell("input tap 540 80");
      return await waitUntil(async () => (await beside()).includes(`${APP}/`), 2_000);
    }, 20_000);
    if (!touched) throw new Error(`a split screen: the app's half never had the focus when touched. ${(await beside()).trim()}`);
  };
  await touchTheApp();
  await atHome("the home screen, on half of a split screen", 20_000);
  await getToSign();
  await typePin();
  await emulator.shell(`am start --windowingMode 4 -a android.settings.DATE_SETTINGS`);
  await check(await waitUntil(async () => (await beside()).includes(`${settings}/`), 20_000), "a split screen: the other app has the focus");
  await touchTheApp();
  await check((await field("pin")).text.length === PIN.length, "a split screen, the other app used: the PIN is in its field");
  await emulator.shell(`am force-stop ${APP}; am force-stop ${settings}`);
  await emulator.shell(front);
  await atHome("the home screen, on the whole screen again", 20_000);

  // Nor the system's notifications over it.
  await getToSign();
  await typePin();
  await shadeDownAndUp();
  await check((await field("pin")).text.length === PIN.length, "the notifications pulled down and put away: the PIN is in its field");

  // Left.
  const ways: [string, () => Promise<void>][] = [
    ["the home screen and back", awayAndBack],
    [
      "the system's NFC settings and back",
      async () => {
        await emulator.shell("am start -a android.settings.NFC_SETTINGS || am start -a android.settings.WIRELESS_SETTINGS");
        await waitForAppToStop();
        await emulator.shell(front);
      },
    ],
    [
      "the phone locked and unlocked",
      async () => {
        await emulator.shell("input keyevent KEYCODE_SLEEP");
        await waitForAppToStop();
        await emulator.shell("input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard");
      },
    ],
  ];
  for (const [way, leave] of ways) {
    if ((await field("pin")).text === "") await typePin();
    await check((await field("pin")).text.length === PIN.length, `before ${way}: the PIN is in its field`);
    await leave();
    await empty(way);
  }

  // While the panel waits for a card.
  await typePin();
  await pressSign();
  await waitText(PANEL, "the panel of the tap");
  await awayAndBack();
  await empty("the app left while the panel waits for a card");
  await check(pinsHanded === handed, "the app left: no PIN was handed to a card");

  // Kept for the tap again, with the sentence that says so.
  await pinAndTap(leaving("signing"));
  await waitText(say("app_stops.dropped_pin_kept"), "用自然人憑證簽署: the sentence for a card that left after the PIN", 20_000);
  await awayAndBack();
  await empty("the app left with the PIN kept for 再感應一次");
  await check(pinsHanded === handed + 1, "the app left with the PIN kept: handed to a card once, before");

  // The tap being prepared: the challenge of the start is too old, and another is asked for.
  const challenges = "POST /api/v1/challenges";
  const later = await clockFromHere();
  await later(3 * 60 + 30);
  await typePin();
  const answer = holdAnswer(challenges);
  const challengesBefore = asked.get(challenges) ?? 0;
  await pressSign();
  await check(await waitUntil(() => (asked.get(challenges) ?? 0) === challengesBefore + 1, 20_000), "a challenge too old: another is asked for before the tap");
  await awayAndBack();
  answer();
  await empty("the app left while the tap is prepared");
  await check(pinsHanded === handed + 1, "the app left while the tap is prepared: no PIN was handed to a card");
  await later(0);

  // The card's state asked for while the app is left: the card has signed, and the confirmation needs no PIN.
  const states = "POST /api/v1/card-state";
  const go = holdAnswer(states);
  const before = asked.get(states) ?? 0;
  await pinAndTap();
  await check(await waitUntil(() => (asked.get(states) ?? 0) === before + 1, 60_000), "the card signed, and its state is asked for");
  await awayAndBack();
  go();
  await waitText(say("app_sign.confirm_title"), "the app left while the card's state is asked for: the confirmation", 60_000);
  await press(say("common.cancel"));
  await atHome("the home screen, after 取消", 20_000);
  await check(recordsSent() === sent && pinsHanded === handed + 2, "the app left: no record was sent, and the PIN was handed to a card at the two taps that had one");
  server.taps = 0;
}
