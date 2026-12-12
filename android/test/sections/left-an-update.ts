// The section leftAnUpdate of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { sleep } from "../emulator.ts";
import { app, cardTold, say } from "../tools/copy.ts";
import { awayAndBack } from "../tools/phone.ts";
import { APP, check, emulator, waitUntil } from "../tools/run.ts";
import { find, press, shot, textsOf, visible, waitScreen, waitText } from "../tools/screen.ts";
import { designShot } from "../tools/screenshots.ts";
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
    await startFromHome();
    await pinAndTap();
    await check(await waitUntil(() => (asked.get(cardState) ?? 0) === states + 1, 60_000), "the card signed, and its state is asked for");
    await awayAndBack();
    // The cancellation must be visible before the answer can let the update advance.
    await waitText(say("app_sign.left"), "the home screen: the update was left", 20_000);
  } finally {
    releaseState();
  }
  await sleep(5_000);
  await check(recordsSent() === sent, "an update left before its record was sent: nothing was sent");
  await check(cardTold(account).test((await find((n) => n.id === "home-card", "the card of the home screen")).description), `an update left: the phone still keeps the island proof of ${account}`);

  const title = app("interrupted_proof.title");
  const inApp = (command: string) => emulator.shell(`run-as ${APP} sh -c '${command}'`);
  const releaseProof = () => inApp("rm -f files/hold-proof files/proof-held");
  const restart = () => emulator.shell(`am force-stop ${APP}; am start -n ${APP}/tw.iamreal.app.MainActivity`);
  const beginHeldProof = async () => {
    await inApp("mkdir -p files && touch files/hold-proof");
    await startFromHome();
    await pinAndTap();
    await check(await waitUntil(async () => (await inApp("if test -f files/proof-held; then echo held; fi")).trim() === "held", 60_000), "the update is in the proof work");
    await check(await inApp("cat no_backup/proof-in-progress") === "proving\n", "the running calculation has only its fixed state in the no-backup directory");
  };
  try {
    await beginHeldProof();
    await emulator.shell(`am force-stop ${APP}`);
    await releaseProof();
    await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
    await waitText(title, "the notice after the process died during calculation");
    // The title can be on screen a frame before the card under it is: wait for both, then measure one snapshot.
    const closeText = app("interrupted_proof.close");
    const nodes = await waitScreen(
      (nodes) => nodes.some((n) => n.text === closeText) && nodes.some((n) => n.id === "home-card"),
      "the notice and the kept card",
      10_000,
    );
    const notice = nodes.find((n) => n.text === closeText);
    const card = nodes.find((n) => n.id === "home-card");
    await check(notice !== undefined && card !== undefined && notice.bottom <= card.top, "the notice is above the kept card");
    await shot("app-home-kept-proof-interrupted-phone");
    await designShot("app-home-kept-proof-interrupted-phone.png");
    await press(app("interrupted_proof.close"));
    await restart();
    await atHome("the next launch after closing the notice");
    await check(!textsOf(await visible()).includes(title), "the notice is shown only on the first launch");

    await beginHeldProof();
    await awayAndBack();
    await waitText(say("app_sign.left"), "the update was cancelled during calculation");
    await check((await inApp("if test -s no_backup/proof-in-progress; then echo live; fi")).trim() === "", "cancellation retires the marker while the calculation is still held");
    await emulator.shell(`am force-stop ${APP}`);
    await releaseProof();
    await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
    await atHome("the next launch after cancelling the calculation");
    await check(!textsOf(await visible()).includes(title), "cancelling the calculation leaves no notice at launch");
    await check(recordsSent() === sent, "the killed and cancelled calculations did not submit");
  } finally {
    await releaseProof();
  }
}
