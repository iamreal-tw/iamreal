// The section anotherCardThenCancel of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { sleep } from "../emulator.ts";
import { PIN, leaving, otherCard, secondCard } from "../tools/backend.ts";
import { say } from "../tools/copy.ts";
import { check, emulator, waitUntil } from "../tools/run.ts";
import { field, press, textsOf, visible, waitNode, waitText } from "../tools/screen.ts";
import { hold, pinsHanded, server, waitingTaps } from "../tools/server.ts";
import { CONFIRM, FIRST_ITEMS, PANEL, accountToSign, atHome, atSign, firstTap, pressSign, recordsSent, startFromHome, tap, typePin } from "../tools/steps.ts";

/**
 * Before any record: each tap given up on its panel, 換一張卡片, and another card at the signing. It gets no PIN, whether the first card took it
 * before or not; the first card then signs, and 取消 of the confirmation goes back to the home screen: nothing was sent.
 */
export async function anotherCardThenCancel(): Promise<void> {
  console.log("\n取消 on both panels, 換一張卡片, another card at the signing, then 取消");
  await atHome("the home screen");
  const [sent, handed] = [recordsSent(), pinsHanded];
  startFromHome();
  await waitNode((n) => n.id === "card-start", "開始感應");
  emulator.tap(field("card-start"));
  await waitText(PANEL, "the panel of the first tap");
  press(say("common.cancel"));
  await waitNode((n) => n.id === "card-start", "感應卡片, after 取消 on the panel");
  {
    const s = textsOf(visible());
    check((await waitUntil(() => waitingTaps.length === 0)) && !s.includes(PANEL) && !s.includes(say("common.halted")) && !FIRST_ITEMS.some((x) => s.includes(x)), "感應卡片: 取消 on the panel gives the tap up and leaves the screen as it was");
  }
  // The wrong card: 換一張卡片, before any PIN.
  await firstTap(secondCard);
  await waitNode((n) => n.id === "card-change", "換一張卡片", 60_000);
  emulator.tap(field("card-change"));
  await firstTap();
  await accountToSign();
  // 取消 on the panel: back to the PIN in its field, nothing said.
  typePin();
  pressSign();
  await waitText(PANEL, "the panel of the signing");
  press(say("common.cancel"));
  await atSign("用自然人憑證簽署, after 取消 on the panel");
  check((await waitUntil(() => waitingTaps.length === 0)) && field("pin").text.length === PIN.length && !textsOf(visible()).includes(say("common.halted")), "用自然人憑證簽署: 取消 on the panel gives the tap up, the PIN still in its field");
  // Another card than the one that was read.
  pressSign();
  await hold(otherCard);
  await waitText(say("app_stops.other_card"), "用自然人憑證簽署: the sentence for another card", 20_000);
  check(pinsHanded === handed, "another card than the one that was read was not handed the PIN");
  // The card takes the PIN and leaves before it has signed; then another card again.
  press(say("app_read.tap_again"));
  await hold(leaving("signing"));
  await waitText(say("app_stops.dropped_pin_kept"), "用自然人憑證簽署: the sentence for a card that left after the PIN", 20_000);
  press(say("app_read.tap_again"));
  await hold(otherCard);
  await waitText(say("app_stops.other_card"), "用自然人憑證簽署: the sentence for another card again", 20_000);
  check(pinsHanded === handed + 1, "the other card was not handed the PIN the first card took");
  press(say("app_read.tap_again"));
  await tap();
  await waitText(say("app_sign.confirm_title"), "the confirmation", 120_000);
  check(pinsHanded === handed + 2, "the card that took the PIN was handed it again, and signed");
  check(textsOf(visible()).includes(CONFIRM), `the confirmation of a first island proof is "${CONFIRM}"`);
  // 取消: the card's signatures are dropped, and nothing was sent.
  press(say("common.cancel"));
  await atHome("the home screen again, after 取消", 20_000);
  await sleep(1_000);
  check(recordsSent() === sent && waitingTaps.length === 0, "the confirmation: 取消 goes back to the home screen, and no record was sent");
  server.taps = 0;
}
