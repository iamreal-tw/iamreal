// The section facesFromHome of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { pull } from "./pull-down.ts";
import { sleep } from "../emulator.ts";
import { toBackend, today } from "../tools/backend.ts";
import { app, say } from "../tools/copy.ts";
import { FACES, categoryTabs, faceLine, faceRequests, openAppAddress, openFaceLink, useButton } from "../tools/faces.ts";
import { backHome } from "../tools/hang.ts";
import { KEPT_PREFS, keptPermit, startAgain } from "../tools/kept.ts";
import { emulatorNow, onTop } from "../tools/phone.ts";
import { cardProof } from "../tools/proof.ts";
import { APP, SITE, check, emulator, waitUntil } from "../tools/run.ts";
import { find, press, shot, shows, waitNode, waitText, wholeScreen } from "../tools/screen.ts";
import { DESIGN_SCREENS, STATUS_BAR, designCapture, designSize, testSize } from "../tools/screenshots.ts";
import { asked, faceChoices, server } from "../tools/server.ts";
import { atHome, homeSaysDone } from "../tools/steps.ts";

async function faceLinks(): Promise<void> {
  const listing = "GET /api/v1/faces";
  const before = asked.get(listing) ?? 0;
  const sent = faceRequests().chosen;
  server.faceLinks = true;
  try {
    emulator.shell(`am force-stop ${APP}`);
    openFaceLink("gone");
    check(await waitUntil(() => (asked.get(listing) ?? 0) > before, 20_000), "the cold-start link checked its code against the face list");
    await atHome("an unknown or unlisted link leaves the home screen up", 10_000);
    const beforeIgnored = faceRequests();
    const pageRequests = asked.get("POST /api/v1/card-page") ?? 0;
    for (const address of [
      "https://test-app.iamreal.tw/?face=test-dark&account=alice",
      "https://test-app.iamreal.tw/faces/test-dark?account=alice",
      "https://test-app.iamreal.tw/faces/test-dark#test-light",
      "https://test-app.iamreal.tw/threads/alice",
      "https://test.iamreal.tw/faces/test-dark",
      "https://test-app.iamreal.tw/faces/TEST-DARK",
    ]) {
      openAppAddress(address);
      await atHome("an ignored app link leaves the home screen up", 10_000);
    }
    check(faceRequests().previews === beforeIgnored.previews, "ignored app links do not preview a face");
    openFaceLink(FACES.light.code);
    await waitText(faceLine(FACES.light.name), "the linked face when the app is already open", 20_000);
    emulator.shell(`am force-stop ${APP}`);
    openFaceLink(FACES.dark.code);
    await waitText(faceLine(FACES.dark.name), "the linked face when the app starts cold", 20_000);
    await waitNode((n) => n.id === `face-${FACES.dark.code}`, "the category containing the linked face");
    check(faceRequests().previews === beforeIgnored.previews && (asked.get("POST /api/v1/card-page") ?? 0) === pageRequests, "incoming links reveal only the public thumbnail and ask nothing of the card");
    shot("linked-political-face");
    emulator.tap(await waitNode((n) => n.id === "faces-credit", "the linked credit"));
    check(await waitUntil(() => onTop().includes(`dat=http://${SITE}/designers/ds-7k2q9fm4`), 20_000), "the credit opens the designer's public URL");
    await waitText("@alice", "the designer page opened by the app", 20_000);
    shot("linked-designer-page");
    emulator.shell("input keyevent KEYCODE_BACK");
    await waitText(faceLine(FACES.dark.name), "back to the same face");
    emulator.tap(await waitNode((n) => n.id === "faces-category-official", "the other category"));
    emulator.tap(await waitNode((n) => n.id === `face-${FACES.light.code}`, "the ordinary face"));
    await waitText(faceLine(FACES.light.name), "the ordinary face's preview");
    shot("linked-face-other-selection");
    check(faceRequests().chosen === sent, "opening a face link and following its credit only previews the face");
  } finally {
    server.faceLinks = false;
    await startAgain();
  }
}

/**
 * 換一張卡面 of the home screen (#736, 定了的, 21 to 23; #900, #902). The app started again, with the permit the phone kept:
 * a face pressed, 換成這一張, and the server has it, of a request with the permit and the face alone; no card is held to the
 * phone and no PIN typed. Three months on by the phone's clock, the permit is deleted and the page is the one without a
 * permit: it asks card-page once for the day's records; a face is previewed without the card; 更新島民證明後換上 is
 * 更新島民證明, and the face is the card's right after it, on the home screen. The permit of before that record,
 * as a phone that did not do it would still keep it, is refused: deleted, and the page offers the update, where the card is
 * at the day's limit: the page says so before a card is read.
 */
export async function facesFromHome(shortId: string): Promise<void> {
  console.log("\n換一張卡面 from the home screen");
  await atHome("the home screen", 10_000);
  const pages = (): number => asked.get("POST /api/v1/card-page") ?? 0;
  const records = (): number => asked.get("POST /api/v1/records") ?? 0;
  const designPage = async (file: string): Promise<void> => {
    if (DESIGN_SCREENS === undefined) return;
    // The first category: the card's own face is there too, with 使用中.
    emulator.tap(categoryTabs()[0]!);
    await sleep(1_000);
    // As tall as a phone's screen: the page fills the screen, and its button stands at the bottom.
    // Two more than that: sips does not crop to the very edge of a picture.
    await designSize(STATUS_BAR + 844 + 2);
    designCapture(file, 844);
    await testSize();
  };

  // With the permit the phone kept.
  const earlier = keptPermit();
  check(earlier !== undefined, "the card proof before left its permit to choose a face on the phone");
  if (earlier === undefined) return;
  await faceLinks();
  const recordsBefore = records();
  let first = true;
  for (const f of [FACES.light, FACES.dark]) {
    await startAgain();
    const before = pages();
    const sent = faceChoices.length;
    press(app("home.faces"));
    await waitText(say("faces.use"), "the page of faces, with the permit the phone kept", 20_000);
    await waitNode((n) => n.id.startsWith("face-"), "the faces of the first category", 20_000);
    if (first) {
      shot("faces-page-kept-permit");
      const s = wholeScreen();
      check(![say("faces.page_title"), say("app_faces.use_after_check"), say("app_faces.daily_limit", { count: 3 })].some((x) => s.includes(x)), "the page of faces with the kept permit: 換成這一張, no title, nothing of an update");
      await sleep(1_000);
      check(pages() === before, `with a permit, the day's records are not asked for (${pages() - before})`);
      first = false;
    }
    emulator.tap(await waitNode((n) => n.id === `faces-category-${f.category}`, `the category ${f.category}`));
    emulator.tap(await waitNode((n) => n.id === `face-${f.code}`, `the face ${f.code}`));
    await waitText(faceLine(f.name), "the line of the face picked", 20_000);
    if (f === FACES.dark) {
      await waitText(say("faces.designer_notice"), "the designer notice before using the permit");
      shot("faces-page-designer-notice");
      await designPage("app-faces-phone.png");
    } else {
      check(!wholeScreen().includes(say("faces.designer_notice")), "no designer notice for the official face");
    }
    press(say("faces.use"));
    await atHome("the home screen, the server having the face", 20_000);
    check(JSON.stringify(faceChoices.slice(sent)) === JSON.stringify([["face", "face_permit"]]), `換成這一張 chose the face once, with the permit and the face alone: ${JSON.stringify(faceChoices.slice(sent))}`);
    check((await toBackend("GET", `/p/${shortId}`)).text.includes(f.name), `the card's page, /p/${shortId}, names the face ${f.name}`);
    check(emulator.shell(`cat ${KEPT_PREFS}`).includes(`>${f.code}<`) && keptPermit()?.text === earlier.text, "the phone keeps the face chosen, and the permit for another");
  }
  check(records() === recordsBefore, "no card proof was done to choose them");

  // The permit's moment come by the phone's clock: the permit is deleted, and the page is the one without. The moment the
  // phone keeps is put in the past (with adb's root), not the clock three months on: the reminder would ring and the card
  // proof device ID be changed (ADR-0039).
  {
    emulator.shell(`am force-stop ${APP}`);
    emulator.shell(`sed -i 's|name="face_permit_expires">[0-9]*<|name="face_permit_expires">${emulatorNow() - 1}<|' ${KEPT_PREFS}`);
    check((keptPermit()?.expires ?? Infinity) < emulatorNow(), "the test put the permit's moment in the past");
    await startAgain();
    const pagesBefore = pages();
    openFaceLink(FACES.light.code);
    await waitText(say("app_faces.use_after_check"), "the page of faces, the permit past its moment", 20_000);
    await waitText(faceLine(FACES.light.name), "the link still preselects its face without a permit", 20_000);
    check(keptPermit() === undefined && emulator.shell(`cat ${KEPT_PREFS}`).includes(`>${shortId}<`), "past its moment, the permit is deleted; the island proof stays");
    await sleep(1_000);
    check(pages() === pagesBefore, "without a permit, a face link shows the thumbnail without asking for the day's records");
    emulator.tap(await waitNode((n) => n.id === `face-${FACES.light.code}`, "the linked face in the picker"));
    // A press in the picker may ask for the day's records. Wait so this request is not counted as the next page's.
    await waitUntil(() => pages() > pagesBefore, 20_000);
    await sleep(1_000);
    check(pages() === pagesBefore + 1, `without a permit any more, the page asked card-page once (${pages() - pagesBefore})`);
    emulator.shell("input keyevent KEYCODE_BACK");
    await atHome("the home screen, after the page of faces", 10_000);
  }

  server.cardDisplayRedacted = true;
  try {
    const askedBefore = pages();
    press(app("home.faces"));
    await waitText(say("app_faces.use_after_check"), "the face picker asks for today's count");
    check(await waitUntil(() => !emulator.shell(`cat ${KEPT_PREFS}`).includes(">alice<")), "the same card was cleared on disk");
    emulator.shell("input keyevent KEYCODE_BACK");
    await waitText(say("display_stop.redacted"), "the home screen shows the redaction on return");
    check(!wholeScreen().includes("@alice"), "the previous name is absent on return");
    check(pages() === askedBefore + 1, "returning made no additional card-page request");
    shot("home-after-face-redaction");
  } finally {
    server.cardDisplayRedacted = false;
  }
  pull();
  await waitText(app("home.share"), "the restored card is visible");
  let before = pages();
  press(app("home.faces"));
  await waitText(say("app_faces.use_after_check"), "the page of faces, without a permit", 20_000);
  await waitNode((n) => n.id.startsWith("face-"), "the faces of the first category", 20_000);
  {
    shot("faces-page-home");
    const s = wholeScreen();
    shows(s, "the page of faces from the home screen", [say("common.back"), say("app_faces.use_after_check")]);
    check(!s.includes(say("faces.use")) && !s.includes(app("settings.open")) && !s.includes(say("faces.page_title")), "the page of faces without a permit: no 換成這一張, no 設定, no title");
    // Which categories there are, and their order, is the server's to say (docs/api/card-proof.md, `faces`): as it answers.
    const listed = (JSON.parse((await toBackend("GET", "/api/v1/faces")).text) as { categories: { name: string }[] }).categories.map((c) => c.name);
    const tabs = categoryTabs().map((n) => n.description);
    check([FACES.dark, FACES.light].every((f) => listed.includes(f.categoryName)) && JSON.stringify(tabs) === JSON.stringify(listed), `the page of faces: the categories in the server's order: ${JSON.stringify(tabs)}`);
    check(!(await useButton()).enabled, "the page of faces: nothing picked, the button cannot be pressed");
  }
  await waitText(say("faces.designer_notice"), "the current designer face is shown when the permit is over");
  shot("faces-page-update-designer-notice");
  await designPage("app-faces-update-phone.png");
  check(pages() === before + 1, `the page of faces asked card-page once, for the day's records (${pages() - before})`);
  emulator.tap(find((n) => n.id === `faces-category-${FACES.light.category}`, "the second category"));
  emulator.tap(await waitNode((n) => n.id === `face-${FACES.light.code}`, `the face ${FACES.light.code}`));
  await waitText(faceLine(FACES.light.name), "the line of the face picked", 20_000);
  const chosenBefore = faceRequests().chosen;
  // The system's back: the home screen; nothing chosen.
  emulator.shell("input keyevent KEYCODE_BACK");
  await atHome("the home screen, after the system's back on the page of faces", 10_000);
  press(app("home.faces"));
  await waitText(say("app_faces.use_after_check"), "the page of faces again", 20_000);
  // The list is asked for again, and this process answers: not `find`, which keeps it from answering while it looks.
  emulator.tap(await waitNode((n) => n.id === `faces-category-${FACES.light.category}`, "the second category"));
  emulator.tap(await waitNode((n) => n.id === `face-${FACES.light.code}`, `the face ${FACES.light.code}`));
  await waitText(faceLine(FACES.light.name), "the line of the face picked", 20_000);

  await cardProof({
    what: "換一張卡面 from the home screen: an update, the face chosen after it",
    name: "face",
    thorough: false,
    interrupted: true,
    does: "update",
    start: () => press(say("app_faces.use_after_check")),
    face: FACES.light.name,
    shortId,
    account: "alice",
    current: "alice",
    date: today,
  });
  check(faceRequests().chosen === chosenBefore + 1, `the face picked before the card proof was chosen right after it, once (${faceRequests().chosen - chosenBefore})`);
  // The card's page draws the face, and the home screen keeps its new link.
  const page = (await toBackend("GET", `/p/${shortId}`)).text;
  check(page.includes(FACES.light.name), `the card's page, /p/${shortId}, names the face ${FACES.light.name}`);
  const version = new RegExp(`<meta property="og:image" content="[^"]*/${shortId}/card\\.png\\?v=([0-9a-f]+)">`).exec(page)?.[1];
  await atHome("the home screen, after the face was changed", 10_000);
  await homeSaysDone(app("home.finished_updated"), "更新島民證明後換上");
  await waitUntil(() => version !== undefined && emulator.shell(`cat ${KEPT_PREFS}`).includes(`>${version}<`), 20_000);
  check(emulator.shell(`cat ${KEPT_PREFS}`).includes(`>${FACES.light.code}<`) && version !== undefined && emulator.shell(`cat ${KEPT_PREFS}`).includes(`>${version}<`), `the phone keeps the face chosen and the new version of the link (${version})`);
  press(app("home.share"));
  await sleep(2_000);
  check(onTop().includes(encodeURIComponent(`/p/${shortId}?v=${version}`)), "the home screen shares the link with the new version");
  await backHome();

  // A phone that did not do that update still keeps the permit of before it, which the record ended: put in the place of the
  // one kept (with adb's root). A face pressed, 換成這一張: the server refuses it, the permit is deleted, and the page offers the
  // update with the face as its preview, saying nothing went wrong. Three records today: the page says so before a card is
  // read, and its button cannot be pressed.
  const newer = keptPermit();
  check(newer !== undefined && newer.text !== earlier.text, "the update's permit is the one the phone keeps now");
  emulator.shell(`am force-stop ${APP}`);
  emulator.shell(`sed -i 's|name="face_permit">[^<]*<|name="face_permit">${earlier.text}<|' ${KEPT_PREFS}`);
  check(keptPermit()?.text === earlier.text, "the test put the earlier permit in the place of the one kept");
  await startAgain();
  const sent = faceChoices.length;
  press(app("home.faces"));
  await waitText(say("faces.use"), "the page of faces, with the earlier permit", 20_000);
  before = pages();
  emulator.tap(await waitNode((n) => n.id === `face-${FACES.dark.code}`, `the face ${FACES.dark.code}`));
  await waitText(faceLine(FACES.dark.name), "the line of the face picked", 20_000);
  press(say("faces.use"));
  const limit = say("app_faces.daily_limit", { count: 3 });
  await waitText(limit, "the page of faces, the permit refused and the card at the day's limit", 20_000);
  shot("faces-page-limit");
  {
    const s = wholeScreen();
    shows(s, "the page of faces, the permit refused,", [say("app_faces.use_after_check"), faceLine(FACES.dark.name)]);
    check(![say("faces.use"), say("faces.expired"), say("app_faces.not_changed")].some((x) => s.includes(x)), "the permit refused: the update is offered, and nothing says an error");
  }
  check(faceChoices.length === sent + 1 && keptPermit() === undefined, "the server refused the permit of before the last record, once, and the phone deleted it");
  check(emulator.shell(`cat ${KEPT_PREFS}`).includes(`>${FACES.light.code}<`), "the card is as it was");
  check(!(await useButton()).enabled, "the card at the day's limit: the page says so before a card is read, and the button cannot be pressed");
  check(pages() === before + 1, `the page of faces asked card-page once, when it had no permit any more (${pages() - before})`);
  emulator.shell("input keyevent KEYCODE_BACK");
  await atHome("the home screen, after the page of faces", 10_000);
}
