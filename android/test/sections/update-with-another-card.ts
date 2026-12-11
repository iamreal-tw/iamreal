// The section updateWithAnotherCard of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { sleep } from "../emulator.ts";
import { expiredCard, secondCard } from "../tools/backend.ts";
import { cardTold, say } from "../tools/copy.ts";
import { check, emulator } from "../tools/run.ts";
import { field, find, press, shot, shows, waitNode, waitText, wholeScreen } from "../tools/screen.ts";
import { cardRequests } from "../tools/kept.ts";
import { server, waitingTaps } from "../tools/server.ts";
import { CONFIRM, anyStep, atHome, atSign, pinAndTap, recordsSent, startFromHome } from "../tools/steps.ts";

/**
 * An update signed by another card than the one of the island proof kept (#1017): nothing is sent, whatever that card has. One that never had an island
 * proof: 這是另一張自然人憑證, 換一張卡片, and the signing again; expired, the sentence of the settings and 換一張卡片.
 */
export async function updateWithAnotherCard(account: string): Promise<void> {
  console.log("\n更新島民證明 with another card, then with one that expired");
  const sent = recordsSent();
  await atHome("the home screen", 10_000);
  const pagesBefore = cardRequests();
  server.currentRedactedSwitchCount = 0;
  try {
    await startFromHome();
    await pinAndTap(secondCard);
    await waitText(say("accounts.redacted_current"), "the other card has a redacted account", 120_000);
    await check(cardRequests() === pagesBefore, "the other card does not trigger a request for the kept receipt");
    await press(say("accounts.switch"));
    await waitNode(n => n.id === "account-threads", "replace the other card's redacted account");
    await check(!(await wholeScreen()).some(text => text.includes("alice")), "the other card's switch prompt omits the saved account");
    await press(say("common.cancel"));
    await atHome("the saved card after reading the other card", 20_000);
  } finally {
    server.currentRedactedSwitchCount = null;
  }
  await startFromHome();
  await pinAndTap(secondCard);
  await waitNode((n) => n.id === "another-get", "這是另一張自然人憑證", 120_000);
  await shot("another-card");
  {
    const s = await wholeScreen();
    await shows(s, "這是另一張自然人憑證", [say("app_new_card.another_title"), `${say("app_new_card.another_none")}\n${say("app_new_card.another_nothing")}`, say("app_new_card.another_new"), say("app_new_card.another_wrong"), say("app_new_card.another_button"), say("app_new_card.another_change"), say("common.cancel")]);
    await check(!anyStep(s) && recordsSent() === sent, "這是另一張自然人憑證: no step, and nothing was sent");
  }
  // 用這張卡取得島民證明: the confirmation, which nothing goes past by itself; 上一步, and 取消 leaves what the phone keeps.
  await emulator.tap(await field("another-get"));
  await waitText(say("app_sign.confirm_title"), "the confirmation of the other card's first island proof", 20_000);
  await sleep(5_000);
  await shows(await wholeScreen(), "the confirmation of the other card's first island proof,", [CONFIRM, say("app_sign.button_publish_proof")]);
  await check(recordsSent() === sent, "用這張卡取得島民證明: nothing is sent until the confirmation's button");
  await press(say("common.back"));
  await waitNode((n) => n.id === "another-get", "這是另一張自然人憑證, from the confirmation", 10_000);
  // 換一張卡片: the signing again, from the beginning.
  await press(say("app_new_card.another_change"));
  await pinAndTap(expiredCard);
  const expired = say("app_new_card.expired");
  await waitNode((n) => n.text.includes(expired), "用自然人憑證簽署: the sentence for an expired card", 60_000);
  await shot("expired-card");
  {
    const s = await wholeScreen();
    await shows(s, "用自然人憑證簽署, an expired card,", [say("common.halted"), say("app_sign.change_card"), say("common.cancel")]);
    await check(!s.includes(say("app_read.pin_again")) && !s.includes(say("app_read.tap_again")), "an expired card: 換一張卡片, and neither its PIN nor the tap again");
  }
  await press(say("app_sign.change_card"));
  await atSign("用自然人憑證簽署, after 換一張卡片");
  await check((await field("pin")).text === "", "換一張卡片: the PIN's field is empty");
  await press(say("common.cancel"));
  await atHome("the home screen, after 取消", 20_000);
  await check(recordsSent() === sent && waitingTaps.length === 0, "an update with another card: nothing was sent");
  await check(cardTold(account).test((await find((n) => n.id === "home-card", "the card of the home screen")).description), `an update with another card: the phone still keeps the island proof of ${account}`);
}
