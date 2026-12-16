// The section anotherAccountTyped of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { leaving, otherCard } from "../tools/backend.ts";
import { app, cardTold, say, weeksAfter } from "../tools/copy.ts";
import { HANDLE, island } from "../tools/island.ts";
import { imageIsNow, storedDay } from "../tools/kept.ts";
import { recorded } from "../tools/proof.ts";
import { check, emulator, waitUntil } from "../tools/run.ts";
import { field, press, shot, shows, toTop, visible, waitNode, waitText, wholeScreen } from "../tools/screen.ts";
import { CARD_IMAGE, CARD_PAGE, countsOfDone, hold, holdAnswer, pinsHanded, server, waitingTaps } from "../tools/server.ts";
import { PANEL, THREADS, atHome, framed, framedAs, getToSign, homeSaysDone, pinAndTap, recordsSent, step, tap } from "../tools/steps.ts";

/**
 * 取得我的島民證明 on a phone that keeps none, and another account typed than the one the card has: nothing is sent, and the accounts as the card
 * has them show the three choices. 更新島民證明 there is not the list the card signed, so the card signs once more, with the PIN kept since
 * the signing: 取消 on its panel, another card, and a card that leaves, each with its sentence and the same tap again.
 */
async function anotherAccountTyped(current: string, date: string): Promise<void> {
  console.log("\n取得我的島民證明, another account typed than the one the card has: the three choices, then 更新島民證明 and a third tap");
  const [sent, tapsBefore, doneBefore] = [recordsSent(), server.taps, countsOfDone()];
  server.toAsk = { proof: "other-phone", lines: [CARD_PAGE, CARD_IMAGE] };
  await atHome("the home screen", 10_000);
  await getToSign("carol");
  await pinAndTap();
  const account = `@${current}`;
  await waitText(say("accounts.refresh"), "the accounts as the card has them", 120_000);
  await shot("accounts-other-phone");
  {
    const s = await wholeScreen();
    await shows(s, "the accounts as the card has them", [step(2, 5), say("accounts.title_single", { platform: THREADS }), say("accounts.last_proof", { days_ago: 1 }), say("accounts.declared_now"), account, say("accounts.refresh"), say("accounts.refresh_note"), say("app_accounts.tap_again"), say("accounts.switch"), say("accounts.withdraw", { account }), say("common.cancel")]);
    for (const a of [say("accounts.none_yet"), say("accounts.last_proof_today"), say("accounts.title"), say("accounts.edit_list"), say("common.next"), say("common.back"), say("app_new_card.another_accounts")]) await check(!s.includes(a), `the accounts as the card has them do not say "${a.slice(0, 40)}"`);
    await check((await field("current-threads")).text === account && recordsSent() === sent, `the accounts: the card has ${account}, not the @carol typed before the PIN, and nothing was sent`);
  }
  const handed = pinsHanded;
  await press(say("accounts.refresh"));
  // Another tap, with the PIN kept since the first: the panel at once, nothing typed. What stops it is said where the PIN is.
  await waitText(PANEL, "the panel of the third tap", 20_000);
  await press(say("common.cancel"));
  await waitText(say("app_stops.tap_cancelled"), "the third tap: the sentence for a panel given up", 20_000);
  await waitUntil(() => waitingTaps.length === 0);
  const stopped = async (what: string, sentence: string): Promise<void> => {
    const s = await wholeScreen();
    await shows(s, `the third tap, ${what},`, [step(3, 4), say("app_sign.title"), sentence, say("app_read.tap_again"), say("common.cancel")]);
    await check(!s.includes(say("app_sign.button_sign")) && !s.includes(say("common.back")) && !(await visible()).some((n) => n.id === "framed-sentence"), `the third tap, ${what}: the buttons are 再感應一次 and 取消, and nothing is said of @carol`);
  };
  await stopped("its panel given up", say("app_stops.tap_cancelled"));
  await press(say("app_read.tap_again"));
  await hold(otherCard);
  await waitText(say("app_stops.other_card_declare"), "the third tap: the sentence for another card", 20_000);
  await stopped("another card", say("app_stops.other_card_declare"));
  await check(pinsHanded === handed, "the third tap: no PIN was handed over, by the panel given up or to the other card");
  await press(say("app_read.tap_again"));
  await hold(leaving("signing"));
  await waitText(say("app_stops.dropped"), "the third tap: the sentence for a card that left after the PIN", 20_000);
  await press(say("app_read.tap_again"));
  await tap();
  await waitText(say("app_sign.confirm_title"), "the confirmation", 120_000);
  await shows(await wholeScreen(), "the confirmation, the account as it is,", [step(4, 4), date, say("app_sign.button_publish_proof")]);
  await toTop();
  await check(await framed() === framedAs(account), "the confirmation: the frame has the account the card has");
  await emulator.tap(await field("declare"));
  await recorded({ name: "other-phone", does: "update", account: current, newImage: true }, { tapsBefore, taps: 5, handed: handed + 2, recordsBefore: sent, doneBefore });
}

/**
 * With another account typed: not what the card has. After it, the phone keeps this one.
 * The card's image does not come: the home screen waits for it no longer than 5 seconds (#1015). It is let go before the app's
 * request has waited its 30 seconds.
 */
export async function anotherAccountWithoutImage(): Promise<void> {
  const letImageGo = holdAnswer(CARD_IMAGE);
  await anotherAccountTyped("alice", island.day);
  const without = !await imageIsNow();
  letImageGo();
  await check(without, "an update: the home screen came up without the card's image, which did not come");
  await check(await waitUntil(imageIsNow, 20_000), "an update: the card's image is kept once it came, the home screen up");
  await homeSaysDone(app("home.finished_updated"), "updated on a phone that kept nothing");
  await check(cardTold(HANDLE.alice).test((await waitNode((n) => n.id === "home-card", "the card of the home screen", 20_000)).description), "the phone keeps the island proof of the card from now on");
  await check(await storedDay() === weeksAfter(island.day, 12), `the card proof set the reminder again, from its day: ${await storedDay()}`);
}
