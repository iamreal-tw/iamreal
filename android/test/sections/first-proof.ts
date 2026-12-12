// The section firstProof of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { sleep } from "../emulator.ts";
import { today } from "../tools/backend.ts";
import { app, say } from "../tools/copy.ts";
import { FACES, firstFace, openAppAddress, openFaceLink } from "../tools/faces.ts";
import { backToHang, hangStep } from "../tools/hang.ts";
import { HANDLE, keeps } from "../tools/island.ts";
import { onTop } from "../tools/phone.ts";
import { cardProof } from "../tools/proof.ts";
import { APP, check, emulator } from "../tools/run.ts";
import { field, press, textsOf, toTop, visible, waitNode, waitText } from "../tools/screen.ts";
import { storeShot } from "../tools/screenshots.ts";
import { countsSent, server } from "../tools/server.ts";
import { anyStep, atHome, homeSaysDone, startFromHome, step } from "../tools/steps.ts";

/** A first declaration: @alice. Up to the home screen with the island proof kept. */
export async function firstProof(): Promise<void> {
  server.slow = true;
  const shortId = await cardProof({
    what: "a first declaration: @alice",
    name: "first",
    thorough: true,
    does: "get",
    account: "alice",
    current: "",
    newImage: true,
    date: today,
    start: async () => {
      // The thorough walkthrough restarts the app before this callback.
      await openFaceLink(FACES.light.code);
      await atHome("a face link with no proof yet starts at the introduction", 10_000);
      await openAppAddress("https://test-app.iamreal.tw/faces/test-dark?account=alice&face=test-light#account=alice");
      await atHome("a face link with a query and fragment leaves the earlier choice pending", 10_000);
      await openFaceLink("gone");
      await atHome("an unknown face leaves the earlier choice pending", 10_000);
      await startFromHome();
    },
  });
  await firstFace({ name: "first", linked: FACES.light, pick: FACES.dark, design: "card-proof-app-6-faces-phone.png" });

  // Step 6: the link on the profile.
  await hangStep({ name: "first", at: step(6), shortId, account: HANDLE.alice, buttons: true, design: "card-proof-app-6-hang-phone.png", record: true });
  // The system's back leaves the app. The process goes on and the app opens again at step 6, but the attempt ID of the card proof
  // that was done went with the app: 複製連結 now sends nothing (spec/counts.md, "Actions of a card proof"; countsChecked: one
  // done_copy_link in all).
  await emulator.shell("input keyevent KEYCODE_BACK");
  await sleep(1_500);
  await check(!new RegExp(`mResumedActivity.*${APP.replaceAll(".", "\\.")}/`).test(await onTop()), "step 6: the system's back leaves the app");
  await backToHang();
  const countedBefore = countsSent.length;
  await toTop();
  await emulator.tap(await field("hang-copy"));
  await waitText(say("done.copied"), "the button after the link was copied, in the app opened again", 10_000);
  await sleep(2_000);
  await check(!countsSent.slice(countedBefore).some((c) => c.event === "action"), "step 6 in the app opened again: 複製連結 sends no count");
  // 完成: the home screen, with the island proof kept.
  await press(say("common.done"));
  await atHome("the home screen, after 完成", 10_000);
  await waitNode((n) => n.id === "home-card", "the card of the home screen", 20_000);
  await homeSaysDone(app("home.finished_got"), "the first island proof");
  await check(!anyStep(textsOf(await visible())), "the first island proof: six screens, then the home screen with the card");
  await storeShot("phone-4-home.png");
  keeps(shortId, HANDLE.alice);
}
