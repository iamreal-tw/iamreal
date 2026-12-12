// The section interruptions of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { sleep } from "../emulator.ts";
import { PIN, WRONG_PIN, backend, card, key, leaving, nfc, otherCard } from "../tools/backend.ts";
import { app, say } from "../tools/copy.ts";
import { awayAndBack, clockFromHere, shadeDownAndUp } from "../tools/phone.ts";
import { APP, NAME, NAME_MASKED, check, emulator } from "../tools/run.ts";
import { field, find, hideKeyboard, press, shot, shows, textsOf, visible, waitScreen, waitText, wholeScreen } from "../tools/screen.ts";
import { hold, pinsHanded, server, waitingTaps } from "../tools/server.ts";
import { BEFORE, CARD_STEP, SIGN, accountToSign, anyStep, atHome, atHomeText, atSign, firstTap, getToSign, homeTop, pinAndTap, pressSign, recordsSent, signButton, startFromHome, tap, typePin } from "../tools/steps.ts";

/**
 * What interrupts a card proof, before any record (issues #171, #949, #1014; design/copy/card-proof.md, "app：感應和簽署"): a tap that
 * did not get to the card's answer is made again alone, and the PIN is sent again only when the card took it once. A PIN the
 * card refuses ends the card proof at once: the home screen says so, with whose card it was and the tries the card says are left.
 */
export async function interruptions(): Promise<void> {
  console.log("\na card that leaves, a PIN the card refuses, NFC turned off, the background, the 5 minutes, the app ended");
  const again = say("app_read.tap_again");
  const sent = recordsSent();
  await atHome("the home screen");

  // The card leaves at the first tap: the tap again.
  await startFromHome();
  await firstTap(leaving("reading"));
  await waitText(say("app_stops.read_dropped_android"), "感應卡片: Android's sentence for a card that left", 20_000);
  await shows(await wholeScreen(), "感應卡片, the card left,", [CARD_STEP, say("common.halted"), again, say("common.cancel")]);
  await press(again);
  await tap();
  await accountToSign();

  // It leaves at the signing before any PIN went: the tap again, the PIN kept.
  let handed = pinsHanded;
  await pinAndTap(leaving("reading"));
  await waitText(say("app_stops.read_dropped_android"), "用自然人憑證簽署: Android's sentence for a card that left", 20_000);
  await shows(await wholeScreen(), "用自然人憑證簽署, the card left,", [SIGN, say("common.halted"), again, say("common.back"), say("common.cancel")]);
  await check(pinsHanded === handed, "the card left before it had the PIN: it was handed none");

  // A PIN the card refuses, once: the card proof is over, the PIN gone, and the home screen says whose card it is and what the card
  // said is left (design/copy/card-proof.md, "PIN 碼不正確之後"). Each time from the home screen, the PIN typed again.
  const refusing = (o: { tries_left?: number; locked?: boolean }): string => JSON.stringify({ certificates: backend.certificates, key, pin: PIN, pause_ms: 0, ...o });
  const nothing = say("read.pin_incorrect");
  const whose = say("app_before.whose_card", { name: NAME_MASKED });
  const restart = say("app_before.pin_restart");
  const refusals: { what: string; card: string; lines: string[] }[] = [
    { what: "2 tries left", card: refusing({ tries_left: 2 }), lines: [nothing, whose, say("read.pin_tries_2"), restart] },
    { what: "1 try left", card: refusing({ tries_left: 1 }), lines: [nothing, whose, say("read.pin_tries_1"), restart] },
    { what: "no number the app writes", card: refusing({}), lines: [nothing, whose, say("read.pin_tries_unknown"), restart] },
    { what: "this PIN locked the card", card: refusing({ tries_left: 0 }), lines: [say("app_before.pin_locked"), whose, say("app_before.pin_unlock")] },
  ];
  let first = true;
  for (const r of refusals) {
    if (first) {
      // The PIN of the tap above, corrected into a wrong one: 上一步, and its field.
      await press(say("common.back"));
      await atSign("the PIN's field, from the tap that stopped");
      await check((await field("pin")).text.length === PIN.length, "the card left: 上一步 goes back to the PIN in its field");
      await emulator.tap(await field("pin"));
      await emulator.shell(`input keyevent ${"KEYCODE_DEL ".repeat(PIN.length).trim()}`);
    } else {
      await getToSign();
      await check((await field("pin")).text === "" && !textsOf(await visible()).some((t) => t.includes(NAME_MASKED)), "after a PIN the card refused: the PIN's field is empty, and no name of a card beside it");
    }
    first = false;
    await typePin(WRONG_PIN);
    handed = pinsHanded;
    await pressSign();
    await hold(r.card);
    const notice = r.lines.join("\n");
    const nodes = await waitScreen(
      (nodes) => nodes.some((n) => n.text === notice) && Number.isFinite(homeTop(nodes)),
      `the home screen after a PIN the card refused (${r.what})`,
      20_000,
    );
    const s = textsOf(nodes);
    await check(s.some(atHomeText) && !anyStep(s), `a PIN the card refused (${r.what}): back at the home screen, not at the PIN`);
    await check((nodes.find((n) => n.text === notice)?.top ?? Number.NaN) < homeTop(nodes), `a PIN the card refused (${r.what}): the sentences are above everything of the home screen`);
    await check(pinsHanded === handed + 1 && waitingTaps.length === 0, `a PIN the card refused (${r.what}): handed to the card once, and the app waits for no card`);
    await check(!s.includes(say("stops.report")) && !s.some((t) => t.includes(NAME)), `a PIN the card refused (${r.what}): no 回報問題, and the whole name is nowhere`);
    if (r.what === "2 tries left") await shot("home-pin-refused");
  }

  // A card that was locked before takes no PIN: its own sentence, and the only way on is from the beginning.
  await getToSign();
  await pinAndTap(refusing({ locked: true }));
  await waitText(say("stops.card_locked"), "用自然人憑證簽署: the sentence for a card that was locked before", 20_000);
  {
    const s = await wholeScreen();
    await shows(s, "a card locked before,", [say("stops.card_locked"), say("app_read.pin_again")]);
    await check(!s.includes(again) && !s.includes(say("common.back")), "a card locked before: no tap offered");
  }
  await press(say("app_read.pin_again"));
  await firstTap();
  await accountToSign();
  await check((await field("pin")).text === "", "after a card locked before: the PIN's field is empty");

  // The card leaves while the PIN is on its way, and never took a PIN before: not sent again, typed again. Not a PIN the card refused.
  const maybe = async (what: string): Promise<void> => {
    handed = pinsHanded;
    await pressSign();
    await hold(leaving("pin"));
    await waitText(say("app_stops.pin_maybe_received"), `${what}: the sentence for a PIN that may have reached the card`, 20_000);
    await sleep(2_000);
    await check(pinsHanded === handed + 1 && waitingTaps.length === 0, `${what}: handed once, and the app waits for no card by itself`);
    const sign = await find(signButton, `${what}: the signing button`);
    await check(sign.enabled && (await field("pin")).text === "" && !(await wholeScreen()).includes(again), `${what}: the PIN's field, empty, no 再感應一次`);
  };
  const kept = async (): Promise<void> => {
    await pressSign();
    await hold(leaving("signing"));
    await waitText(say("app_stops.dropped_pin_kept"), "用自然人憑證簽署: the sentence for a card that left after the PIN", 20_000);
  };
  await typePin();
  await maybe("the PIN on its way");
  await pressSign();
  await waitText(say("app_pin.need_pin"), "the sentence for an empty PIN, after the PIN was dropped", 10_000);

  // The card took the PIN, then left: the PIN is kept, the tap is made again.
  await typePin();
  await kept();
  await shows(await wholeScreen(), "the card left after the PIN,", [again, say("common.back")]);
  // 上一步 twice, and a PIN typed anew: it may be another one, so what the card did with the one before says nothing of it. The card
  // leaves while it is on its way: it is not kept to be sent again, but typed again.
  await press(say("common.back"));
  await atSign("the PIN's field, from the tap that stopped");
  await press(say("common.back"));
  await waitText(BEFORE, "the account before the PIN, from the signing");
  await press(say("common.next"));
  await atSign("用自然人憑證簽署, after the account");
  await check((await field("pin")).text === "" && !textsOf(await visible()).includes(again), "上一步 of 用自然人憑證簽署 and back: the PIN's field is empty, and no 再感應一次");
  await typePin();
  await maybe("a PIN typed after one the card took");
  // Typed again, the card takes it, and 取消 on the panel while it is signing: the field is open, and can be changed. With one
  // character typed again it may be another PIN. The card leaves while it is on its way: it is typed again, not kept to be sent again.
  await typePin();
  await pressSign();
  await hold(await card(6_000));
  await waitText(say("app_sign.panel_signing"), "the panel while the card signs, before 取消", 20_000);
  await press(say("common.cancel"));
  await atSign("用自然人憑證簽署, after 取消 while the card was signing", 30_000);
  await check((await field("pin")).text.length === PIN.length, "取消 while the card was signing: the PIN is in its field");
  await emulator.tap(await field("pin"));
  await emulator.shell("input keyevent KEYCODE_DEL");
  await emulator.type(PIN.slice(-1));
  await hideKeyboard();
  await maybe("a PIN changed after the card took the one before");
  // Typed again, and the card takes it and leaves: from here on it is kept.
  await typePin();
  await kept();
  // The notifications pulled down and put away: the app was not left, and the PIN is kept.
  await shadeDownAndUp();
  await waitText(say("app_stops.dropped_pin_kept"), "the tap that stopped again, after the notifications", 20_000);
  await find((n) => n.text === again, "再感應一次, after the notifications");
  // NFC turned off: no PIN goes, the tap is made again.
  handed = pinsHanded;
  await press(again);
  await hold(nfc("off"));
  await waitText(say("app_stops.nfc_off_tap"), "用自然人憑證簽署: the sentence for NFC turned off", 20_000);
  await shows(await wholeScreen(), "用自然人憑證簽署, NFC turned off,", [say("app_read.nfc_settings"), again]);
  await press(again);
  await hold(otherCard);
  await waitText(say("app_stops.other_card"), "用自然人憑證簽署: the sentence for another card, at the tap made again", 20_000);
  await check(pinsHanded === handed, "with NFC off, and with another card, no PIN was handed over");
  // The card leaves while the PIN is on its way again; it took this PIN before, so the PIN is kept.
  await press(again);
  await hold(leaving("pin"));
  await waitText(say("app_stops.dropped_pin_kept"), "a PIN the card took before is kept when the card leaves as it is sent", 20_000);
  await press(again);
  await tap();
  await waitText(say("app_sign.confirm_title"), "the confirmation, with the PIN typed once since it was last dropped", 120_000);
  await check(pinsHanded === handed + 2, "the PIN in memory was handed to the card at each tap made again");

  // More than 5 minutes since the tap without the confirmation: the signatures are dropped, back to the home screen,
  // which says why. No PIN is on the phone by then, and the sentence does not speak of one.
  const later = await clockFromHere();
  await later(6 * 60);
  {
    const idle = say("app_before.confirm_idle");
    const nodes = await waitScreen(
      (nodes) => nodes.some((n) => n.text === idle) && Number.isFinite(homeTop(nodes)),
      "the home screen with the sentence of a confirmation not pressed in 5 minutes",
      20_000,
    );
    const top = (text: string): number => nodes.find((n) => n.text === text)?.top ?? Number.NaN;
    await check(top(idle) < homeTop(nodes), "the home screen, after the 5 minutes: the sentence is above everything of it");
  }
  await shot("step-1-idle");
  await later(0);
  await getToSign();
  await check((await field("pin")).text === "", "after the 5 minutes: the PIN is typed again");
  await pinAndTap();
  await waitText(say("app_sign.confirm_title"), "the confirmation", 120_000);

  // In the background and back within the 5 minutes: the confirmation as it was left.
  await awayAndBack();
  const confirmation = await waitScreen(say("app_sign.confirm_title"), "the confirmation again, after the background", 20_000);
  await check(!textsOf(confirmation).includes(say("app_before.confirm_idle")), "the confirmation, back within the 5 minutes: nothing dropped");

  // The app ended by the system, with the card's signatures in memory: from the home screen, with nothing said.
  await emulator.shell(`am force-stop ${APP}`);
  await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await atHome("the home screen, after the app was ended", 20_000);
  await check(!textsOf(await visible()).includes(say("app_before.confirm_idle")), "the app ended and opened again: the home screen, without a sentence of the 5 minutes");
  const title = app("interrupted_proof.title");
  const body = app("interrupted_proof.body");
  const close = app("interrupted_proof.close");
  await check(!textsOf(await visible()).includes(title), "a process killed before calculating leaves no notice");

  // Leave the same marker the native calculation writes, without depending on the time the proof takes.
  const restartWithMarker = async () => {
    await emulator.shell(`am force-stop ${APP}`);
    await emulator.shell(`run-as ${APP} sh -c 'mkdir -p no_backup && printf "proving\\n" > no_backup/proof-in-progress'`);
    await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  };
  await restartWithMarker();
  const nodes = await waitScreen(
    (nodes) => nodes.some((n) => n.text === close) && Number.isFinite(homeTop(nodes)),
    "the interrupted proof notice above the home screen",
    20_000,
  );
  await shows(textsOf(nodes), "the interrupted proof notice", [title, body, close]);
  await check((nodes.find((node) => node.text === close)?.bottom ?? Infinity) <= homeTop(nodes), "the notice is above the introduction or card");
  await shot("app-home-proof-interrupted-phone");
  await press(close);
  await atHome("the home screen once the notice is closed");
  await check(!textsOf(await visible()).includes(title), "closing the notice removes it");

  await restartWithMarker();
  await waitText(title, "the interrupted proof notice", 20_000);
  await startFromHome();
  await waitText(CARD_STEP, "a new proof after an interruption", 20_000);
  await press(say("common.cancel"));
  await atHome("the home screen after cancelling the new start");
  await check(!textsOf(await visible()).includes(title), "starting a new proof removes the notice");
  await emulator.shell(`am force-stop ${APP}; am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await atHome("the next launch after consuming the marker", 20_000);
  await check(!textsOf(await visible()).includes(title), "another launch does not repeat the notice");
  await check(waitingTaps.length === 0, "the app ended and opened again: it waits for no card");
  await check(recordsSent() === sent, "none of the interruptions sent a record");
  server.taps = 0;
}
