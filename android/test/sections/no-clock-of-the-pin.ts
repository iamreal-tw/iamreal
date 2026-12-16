// The section noClockOfThePin of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { sleep } from "../emulator.ts";
import { PIN } from "../tools/backend.ts";
import { say } from "../tools/copy.ts";
import { clockFromHere } from "../tools/phone.ts";
import { check, emulator, waitUntil } from "../tools/run.ts";
import { field, find, press, textsOf, visible, waitText } from "../tools/screen.ts";
import { asked, holdAnswer, pinsHanded, server, waitingTaps } from "../tools/server.ts";
import { PANEL, SIGN, atHome, getToSign, pressSign, recordsSent, signButton, tap, typePin } from "../tools/steps.ts";

/**
 * The PIN has no clock of its own (issue #947): an hour later it is still in its field, and the card takes it. The signatures have 5 minutes
 * ([interruptions], [anotherListTooLate]). The system's back does nothing while a tap is prepared. Then two presses that are none.
 */
export async function noClockOfThePin(): Promise<void> {
  console.log("\nthe PIN an hour in its field, and presses that are none");
  const sent = recordsSent();
  const challenges = "POST /api/v1/challenges";
  const handed = pinsHanded;
  await getToSign();
  const later = await clockFromHere();
  await typePin();
  await later(60 * 60);
  await sleep(3_000);
  await check((await visible()).some(signButton) && (await field("pin")).text.length === PIN.length, "the PIN an hour in its field: still there");

  // The system's back while the tap is prepared: the challenge of the start is too old, and another is asked for before the panel opens.
  const go = holdAnswer(challenges);
  const challengesBefore = asked.get(challenges) ?? 0;
  await pressSign();
  await check(await waitUntil(() => (asked.get(challenges) ?? 0) === challengesBefore + 1, 20_000), "a challenge too old: another is asked for before the tap");
  await emulator.shell("input keyevent KEYCODE_BACK");
  await sleep(1_500);
  await check(textsOf(await visible()).includes(SIGN) && !(await visible()).some(signButton) && waitingTaps.length === 0, "the system's back while the tap is prepared: still the same screen, no panel yet");
  go();
  await waitText(PANEL, "the panel, the challenge answered", 20_000);
  await tap();
  await waitText(say("app_sign.confirm_title"), "the confirmation", 120_000);
  const confirm = await field("declare");

  // 下一步 pressed twice on the accounts: the second press is where the confirmation's button comes up. It sends nothing. How far
  // apart the two presses are is the emulator's; they are made where it is quick enough for a person's.
  await press(say("common.back"));
  const next = await waitText(say("common.next"), "the accounts as the card has them, from the confirmation", 10_000);
  const twice = async (a: { x: number; y: number }, b: { x: number; y: number }): Promise<number> => {
    const [from, to] = (await emulator.shell(`input tap ${a.x} ${a.y}; date +%s%N; input tap ${b.x} ${b.y}; date +%s%N`)).trim().split("\n").map((n) => Number(BigInt(n.trim()) / 1_000_000n));
    return to! - from!;
  };
  // On the title, which takes no press.
  const title = await find((n) => /^第 \d+ 步/.test(n.text), "the accounts' step");
  let apart = Number.POSITIVE_INFINITY;
  for (let i = 0; i < 20 && apart > 350; i++) apart = await twice(title, title);
  apart = await twice(next, confirm);
  await sleep(2_000);
  await check(apart < 600 && textsOf(await visible()).includes(say("app_sign.confirm_title")) && recordsSent() === sent, `下一步 pressed twice, ${apart} ms apart, the second on the confirmation's button: still the confirmation, and no record was sent`);
  await press(say("common.cancel"));
  await atHome("the home screen, after 取消", 20_000);
  await later(0);
  await check(recordsSent() === sent && pinsHanded === handed + 1, "the PIN an hour in its field: no record was sent, and the PIN was handed to a card once");
  server.taps = 0;
}
