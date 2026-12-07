// The section leavingTheApp of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { sleep } from "../emulator.ts";
import { PIN, leaving } from "../tools/backend.ts";
import { say } from "../tools/copy.ts";
import { awayAndBack, clockFromHere, shadeDownAndUp } from "../tools/phone.ts";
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
    hideKeyboard();
    const s = textsOf(visible());
    check(field("pin").text === "" && !s.some((t) => t.includes("PIN 碼還在")), `${where}: the PIN's field is empty, to be typed again, and nothing says it is still there`);
    check(waitingTaps.length === 0 && !s.includes(PANEL), `${where}: no panel, and the app waits for no card`);
  };
  // Not left: another app beside it on a split screen (3 is the half above, 4 the one below), touched and left again.
  const settings = "com.android.settings";
  emulator.shell(`am force-stop ${APP}; am force-stop ${settings}`);
  emulator.shell(`am start --windowingMode 3 -n ${APP}/tw.iamreal.app.MainActivity`);
  await sleep(2_000);
  emulator.shell("am start --windowingMode 4 -a android.settings.SETTINGS");
  await sleep(2_000);
  // The app has most of it: the buttons are where they can be pressed without the screen scrolled.
  emulator.shell("am stack resize-docked-stack 0 0 1080 1750 0 0 1080 1750");
  await sleep(1_000);
  // What is on the screen is read of the app touched last: the status bar's height, above everything that takes a press.
  const touchTheApp = async (): Promise<void> => {
    emulator.shell("input tap 540 80");
    await sleep(1_000);
  };
  await touchTheApp();
  await atHome("the home screen, on half of a split screen", 20_000);
  await getToSign();
  typePin();
  const beside = (): string => emulator.shell("dumpsys window | grep mCurrentFocus");
  emulator.shell(`am start --windowingMode 4 -a android.settings.DATE_SETTINGS`);
  await sleep(1_500);
  check(beside().includes(settings), "a split screen: the other app has the focus");
  await touchTheApp();
  check(field("pin").text.length === PIN.length, "a split screen, the other app used: the PIN is in its field");
  emulator.shell(`am force-stop ${APP}; am force-stop ${settings}`);
  emulator.shell(front);
  await atHome("the home screen, on the whole screen again", 20_000);

  // Nor the system's notifications over it.
  await getToSign();
  typePin();
  await shadeDownAndUp();
  check(field("pin").text.length === PIN.length, "the notifications pulled down and put away: the PIN is in its field");

  // Left.
  const ways: [string, () => Promise<void>][] = [
    ["the home screen and back", awayAndBack],
    [
      "the system's NFC settings and back",
      async () => {
        emulator.shell("am start -a android.settings.NFC_SETTINGS || am start -a android.settings.WIRELESS_SETTINGS");
        await sleep(2_000);
        emulator.shell(front);
        await sleep(1_000);
      },
    ],
    [
      "the phone locked and unlocked",
      async () => {
        emulator.shell("input keyevent KEYCODE_SLEEP");
        await sleep(2_000);
        emulator.shell("input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard");
        await sleep(1_500);
      },
    ],
  ];
  for (const [way, leave] of ways) {
    if (field("pin").text === "") typePin();
    check(field("pin").text.length === PIN.length, `before ${way}: the PIN is in its field`);
    await leave();
    await empty(way);
  }

  // While the panel waits for a card.
  typePin();
  pressSign();
  await waitText(PANEL, "the panel of the tap");
  await awayAndBack();
  await empty("the app left while the panel waits for a card");
  check(pinsHanded === handed, "the app left: no PIN was handed to a card");

  // Kept for the tap again, with the sentence that says so.
  await pinAndTap(leaving("signing"));
  await waitText(say("app_stops.dropped_pin_kept"), "用自然人憑證簽署: the sentence for a card that left after the PIN", 20_000);
  await awayAndBack();
  await empty("the app left with the PIN kept for 再感應一次");
  check(pinsHanded === handed + 1, "the app left with the PIN kept: handed to a card once, before");

  // The tap being prepared: the challenge of the start is too old, and another is asked for.
  const challenges = "POST /api/v1/challenges";
  const later = clockFromHere();
  later(3 * 60 + 30);
  typePin();
  const answer = holdAnswer(challenges);
  const challengesBefore = asked.get(challenges) ?? 0;
  pressSign();
  check(await waitUntil(() => (asked.get(challenges) ?? 0) === challengesBefore + 1, 20_000), "a challenge too old: another is asked for before the tap");
  emulator.shell("input keyevent KEYCODE_HOME");
  await sleep(1_500);
  emulator.shell(front);
  answer();
  await empty("the app left while the tap is prepared");
  check(pinsHanded === handed + 1, "the app left while the tap is prepared: no PIN was handed to a card");
  later(0);

  // The card's state asked for while the app is left: the card has signed, and the confirmation needs no PIN.
  const states = "POST /api/v1/card-state";
  const go = holdAnswer(states);
  const before = asked.get(states) ?? 0;
  await pinAndTap();
  check(await waitUntil(() => (asked.get(states) ?? 0) === before + 1, 60_000), "the card signed, and its state is asked for");
  await awayAndBack();
  go();
  await waitText(say("app_sign.confirm_title"), "the app left while the card's state is asked for: the confirmation", 60_000);
  press(say("common.cancel"));
  await atHome("the home screen, after 取消", 20_000);
  check(recordsSent() === sent && pinsHanded === handed + 2, "the app left: no record was sent, and the PIN was handed to a card at the two taps that had one");
  server.taps = 0;
}
