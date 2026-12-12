// The section noSecureChannel of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { cardWithoutChannel } from "../tools/backend.ts";
import { say } from "../tools/copy.ts";
import { check } from "../tools/run.ts";
import { field, press, shows, waitNode, waitText, wholeScreen } from "../tools/screen.ts";
import { pinsHanded, server, waitingTaps } from "../tools/server.ts";
import { BEFORE, SIGN, atHome, atSign, firstTap, getToSign, pinAndTap } from "../tools/steps.ts";

/**
 * Before any record: a card the secure channel cannot be made with, at the tap that would hand over the PIN (design/copy/card-proof.md, "app：感應和簽署";
 * issue #365). The sentence sends the cardholder to a card reader, so the tap is not offered again with the PIN kept: the PIN is gone,
 * and the card proof begins again at its first screen, the account kept.
 */
export async function noSecureChannel(): Promise<void> {
  console.log("\na card the secure channel cannot be made with");
  await atHome("the home screen");
  const handed = pinsHanded;
  await getToSign();
  await pinAndTap(cardWithoutChannel);
  await waitText(say("app_stops.channel"), "用自然人憑證簽署: the sentence for a card without a secure channel", 20_000);
  {
    const s = await wholeScreen();
    await shows(s, "用自然人憑證簽署, no secure channel,", [SIGN, say("common.halted"), say("app_read.pin_again")]);
    await check(!s.includes(say("app_read.tap_again")) && !s.includes(say("common.back")) && pinsHanded === handed, "no secure channel: no 再感應一次, no 上一步, and the card was not handed the PIN");
  }
  await press(say("app_read.pin_again"));
  await firstTap();
  await waitNode((n) => n.id === "card-name", "the card read again", 60_000);
  await press(say("common.next"));
  await waitText(BEFORE, "the account before the PIN", 10_000);
  await check((await field("account-threads")).text === "alice", "重新輸入 PIN 碼: the account typed first is kept");
  await press(say("common.next"));
  await atSign("用自然人憑證簽署 again");
  await check((await field("pin")).text === "", "重新輸入 PIN 碼: the PIN's field is empty");
  await pinAndTap();
  await waitText(say("app_sign.confirm_title"), "the confirmation", 120_000);
  await press(say("common.cancel"));
  await atHome("the home screen again, after 取消", 20_000);
  await check(waitingTaps.length === 0, "the confirmation, after a card without a secure channel: 取消 goes back to the home screen, with no tap waiting");
  server.taps = 0;
}
