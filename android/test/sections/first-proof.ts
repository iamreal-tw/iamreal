// The section firstProof of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { sleep } from "../emulator.ts";
import { today, toBackend } from "../tools/backend.ts";
import { app, say } from "../tools/copy.ts";
import { FACES, faceLine, firstFace, limitedCategory, openAppAddress, openFaceLink, useButton } from "../tools/faces.ts";
import { backToHang, hangStep } from "../tools/hang.ts";
import { HANDLE, keeps } from "../tools/island.ts";
import { onTop } from "../tools/phone.ts";
import { cardProof } from "../tools/proof.ts";
import { APP, check, emulator } from "../tools/run.ts";
import { field, press, textsOf, toTop, visible, waitNode, waitText } from "../tools/screen.ts";
import { storeShot } from "../tools/screenshots.ts";
import { asked, countsSent, refusedLimitedChoices, server } from "../tools/server.ts";
import { anyStep, atHome, homeSaysDone, startFromHome, step } from "../tools/steps.ts";

/** A first declaration: @alice. Up to the home screen with the island proof kept. */
export async function firstProof(): Promise<void> {
  server.slow = true;
  const catalog = JSON.parse((await toBackend("GET", "/api/v1/faces")).text) as { faces: { code: string; thumbnail: string }[] };
  const thumbnail = catalog.faces.find((f) => f.code === FACES.light.code)!.thumbnail;
  const limited = { code: "chishima", name: "千島醬", credit: "島民證明", thumbnail, max_ordinal: 1000 };
  server.limitedFace = limited;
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
  await firstFace({ name: "first", linked: FACES.light, limited: limited.code, pick: FACES.dark, design: "card-proof-app-6-faces-phone.png" });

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

  await press(app("home.faces"));
  await limitedCategory(limited.code, "home-picker");
  await emulator.tap(await waitNode((n) => n.id === `face-${limited.code}`, "the limited face to try"));
  await emulator.tap(await useButton());
  await waitText(say("app_faces.not_changed"), "an eligibility refusal uses the usual failure message", 20_000);
  await check(refusedLimitedChoices.length === 1 && refusedLimitedChoices[0] === limited.code, "the limited face's code was sent once");
  await check((asked.get("GET /api/v1/limited-faces") ?? 0) > 0, "the public limited catalog was requested");
  await waitText(faceLine(FACES.dark.name), "the original card face after refusal");
  await press(say("common.back"));
  await atHome("the home screen after closing the picker");
  const privateReads = () => [asked.get("POST /api/v1/card-page"), asked.get("POST /api/v1/face-preview")];
  const [pagesBeforeLink, previewsBeforeLink] = privateReads();
  await openFaceLink(limited.code);
  await waitText(faceLine(limited.name), "an eligible card can preview the linked limited face");
  const [pagesAfterLink, previewsAfterLink] = privateReads();
  await check(pagesAfterLink === pagesBeforeLink && previewsAfterLink === previewsBeforeLink, "the limited link sends no card-specific request");
  await press(say("common.back"));
  await atHome("the home screen after closing the linked face");
  server.limitedFace = null;
}
