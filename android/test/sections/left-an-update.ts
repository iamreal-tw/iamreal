// The section leftAnUpdate of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { sleep } from "../emulator.ts";
import { cardTold, say } from "../tools/copy.ts";
import { awayAndBack } from "../tools/phone.ts";
import { check, waitUntil } from "../tools/run.ts";
import { find, waitText } from "../tools/screen.ts";
import { asked, holdAnswer } from "../tools/server.ts";
import { atHome, pinAndTap, recordsSent, startFromHome } from "../tools/steps.ts";

/**
 * The app left once the card has signed an update, before its record is sent (#1014): it is given up, the home screen says so, and nothing is sent
 * afterwards either.
 */
export async function leftAnUpdate(account: string): Promise<void> {
  console.log("\nan update, the app left before its record is sent");
  const sent = recordsSent();
  await atHome("the home screen", 10_000);
  const cardState = "POST /api/v1/card-state";
  const releaseState = holdAnswer(cardState);
  const states = asked.get(cardState) ?? 0;
  try {
    startFromHome();
    await pinAndTap();
    check(await waitUntil(() => (asked.get(cardState) ?? 0) === states + 1, 60_000), "the card signed, and its state is asked for");
    await awayAndBack();
    // The cancellation must be visible before the answer can let the update advance.
    await waitText(say("app_sign.left"), "the home screen: the update was left", 20_000);
  } finally {
    releaseState();
  }
  await sleep(5_000);
  check(recordsSent() === sent, "an update left before its record was sent: nothing was sent");
  check(cardTold(account).test(find((n) => n.id === "home-card", "the card of the home screen").description), `an update left: the phone still keeps the island proof of ${account}`);
}
