// Card proofs from the app's screens, on an Android emulator, with a fake
// card, against the Worker (worker/) in the local workerd. Nothing real:
// test keys, a card that is not there, a fake MOICA.
//
// The Worker, the keys, the card and the CRLs are web/test/app-backend.ts's,
// which both apps' tests share. It runs this file as its command, and when
// this file ends well has Go's iamreal-verify re-verify the proof log these
// card proofs wrote, record by record.
//
// The flow is in parts (#1034): parts.ts, next to this file, says which
// section is in which, and one run of this file is one part, with a
// card and a phone that have nothing as it begins. flow.ts runs a part, or
// all of them one after the other:
//
//   cd ../web && node --experimental-strip-types ../android/test/flow.ts [<part>]
//
// .github/old-apps/android.ts runs this file of an older commit the same way,
// with a part's number as its one argument, against a newer app-backend.ts
// (#1771): keep that argument.
//
// See android/docs/build.md for the simulator and local verifier setup.
//
// This file begins and ends a run: it builds and installs the app, goes through
// the part's sections in the order of parts.ts, and checks what the part left.
// Each section is a file of sections/, named after it. What they share is in
// tools/: run.ts (which part, the emulator, the checks), copy.ts, backend.ts,
// server.ts (the server of 2 below, and what the sections set of it),
// screen.ts and screenshots.ts, phone.ts, steps.ts, proof.ts (one card proof,
// screen by screen), turned-away.ts, hang.ts, faces.ts, kept.ts, settings.ts,
// counts.ts, island.ts (the island proof the phone keeps as the sections go).
//
// Needs: an emulator that is running (android/README.md, "模擬器"; ANDROID_SERIAL
// names it when several are), and ANDROID_HOME and JAVA_HOME as for the
// build. This file reads what app-backend.ts wrote
// (web/test-output/app/backend.json) and talks HTTP; it uses no code of web/
// or worker/. A phone on a cable is never given a command: every adb command
// names the emulator (emulator.ts).
//
// 1. Reads backend.json: where the back end listens, the issuer keys, the
//    card (its certificates, its key, its PIN).
// 2. Puts a small server between the app and that back end. It hands every
//    request on as it is, and notes what each called itself (User-Agent).
//    Four paths are the test's own, for the fake build of the app:
//    /__test/issuers (the issuer keys), /__test/tap (which card is held to
//    the phone, src/fake/), /__test/pin (a card was handed a PIN) and
//    /__test/phone (whether the phone has NFC). For the minimum app version
//    it can also change the `min_app` of the back end's config on its way
//    to the app, or leave the config unanswered.
// 3. Builds the app's build type `fake` (the fake card, the library of the
//    tests, this server as its site), installs it on the emulator, turns
//    the emulator's network off and forwards its port 18169 to the server
//    (`adb reverse`): the app reaches this server and nothing else.
// 4. Goes through the card proof the way a cardholder does (taps and typing,
//    the screen read with uiautomator), nine records in all the parts
//    together (#1014, #1015, #1017), and one more in each part that begins
//    with an island proof (ownProof). Each way has its own number of steps: a first island proof (six
//    screens and two taps: the card is read without a PIN, then the account,
//    用自然人憑證簽署 with the PIN, the confirmation, 選一張卡面, 放到 Threads),
//    更新島民證明 of the home screen (one screen, published as the card signs,
//    then the home screen with the card) and one to change the card's face
//    (換一張卡面), during whose submission the system's back, a turn of the
//    phone and the app left change nothing; the next day, after 忘記, the card
//    on a phone that keeps none (another account typed: the three choices,
//    更新島民證明 there and another tap for the list the card had not signed),
//    another account (改成別的帳號 of the settings, four screens), a new card
//    (我換了新的自然人憑證) and its withdrawal (停用 @bob of the settings, two,
//    then the introduction with what was done above it). Between them, without a
//    record: an update left before it was sent, one signed by another card,
//    更新島民證明 at the day's limit, with a card that has no account
//    (another tap, then 取消), one whose other tap has the PIN typed again,
//    and 取得我的島民證明 typed with the account the card has; the back end's
//    clock and the emulator's are moved a day on. Every sentence it expects on
//    a screen is read from design/copy/card-proof.json. A card with another
//    certificate is held to the phone once a card has taken the PIN, and at
//    another tap: it gets none. A card the secure channel cannot be made with
//    is held there: no PIN goes, the PIN typed is dropped, and the tap is not
//    offered again. At the end the app's storage holds nothing of a card proof
//    but the card proof device ID.
// 5. The reminder (issues #297, #742): the first time back on the home
//    screen it is asked about, and not again after 不用; set from the home
//    screen (提醒我更新, then 開啟提醒 on the screen it opens), the card
//    proofs after it set it again, the settings have none of it. The
//    emulator's clock is moved to the day and the time of the reminder: the
//    notification's words, "一週後再提醒我" on it, the notification opening
//    the home screen with the reminder's sentence, and the reminder turned
//    off (關閉提醒), after which the app's storage holds only that it was
//    asked about. Every sentence is read from design/copy/app.json and
//    card-proof.json.
//
// 6. What interrupts a card proof (issues #171, #949, #1004), before any
//    record is made: a card that leaves at each part of the tap, a PIN the card
//    refuses (once ends the card proof: the home screen says whose card it is,
//    its name masked, and what the card said is left, 2, 1, no number, or that
//    this PIN locked it), a card that was locked before, the PIN on its way
//    when the card leaves (never sent again by itself), NFC turned off, the
//    app left with a PIN on the phone (the PIN is typed again), in the
//    background with the card's signatures, the 5 minutes of the confirmation
//    not pressed (the emulator's clock is moved), the app ended by the system.
//    Then the minimum app version (the sentence above the home screen before
//    its start date, the screen in place of the home screen from it on, a
//    field that cannot be read, a config that does not come), NFC turned off
//    as the PIN is to be typed, and a phone without NFC.
// 7. The maintainer stops taking card proofs, and takes them again (#394, #402;
//    app-backend.ts's PUT /__app-test/paused), before the part's first record:
//    the app opened while stopped (the home screen's sentence in place of its button);
//    stopped after the PIN was typed, so that challenges answers paused before
//    the tap (no card asked for), then records does after the
//    confirmation (stops.paused, and only 回到開頭); taken again, the first
//    card proof goes through.
// 8. Too many people (ADR-0026, #419), in the card proof again: the server
//    here answers a request as the Worker does when it turns one away
//    (429 rate_limited or 503 busy, Retry-After). The config of the home screen that
//    has no mark turned away: the home screen goes on as it was. The start
//    (config?start) turned away, busy then rate limited: the home screen stays and
//    says so above its button, and the app does not wait for a card. The start
//    answered: the card proof goes on with that config, and asks for no
//    other. Then the challenge (before the tap), the card's
//    state (after it) and the submission (after the confirmation) turned away:
//    the same request is sent again, and the card is
//    held to the phone no more than in any card proof.
// 9. The counts (spec/counts.md, #433) of the part, as the server in between saw them:
//    every count is the app's and carries nothing of a card, an account or
//    a scoped ID; each card proof that was done sent every step of the
//    table once, and how long the CRL, the tree and the proof took; the
//    interruptions above were sent as their reasons, and a card that left
//    as an action with its tap; 複製連結 after the first card proof was
//    done one count, under its attempt ID, and none once the app was left
//    with the system's back and opened again; 分享到 Threads, on the home
//    screen, none; the system's share sheet, once without IDs or device details. Each
//    submission carried the device ID of the card proof's counts.
//
// With IAMREAL_STORE_SCREENS set to a directory, the first declaration also
// leaves there the four screenshots of the app's page on Google Play (#489;
// android/README.md, "商店頁的圖片").
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import type { Done, SectionName } from "./parts.ts";
import { anotherAccountWithoutImage } from "./sections/another-account-typed.ts";
import { anotherCardThenCancel } from "./sections/another-card-then-cancel.ts";
import { anotherListTooLate } from "./sections/another-list-too-late.ts";
import { atDailyLimit } from "./sections/at-daily-limit.ts";
import { earlyAccess } from "./sections/early-access.ts";
import { facesFromHome } from "./sections/faces-from-home.ts";
import { facesOfferingAndBan } from "./sections/faces-offering-and-ban.ts";
import { feedbackForms } from "./sections/feedback-forms.ts";
import { firstProof } from "./sections/first-proof.ts";
import { nextDayWithTheCardsAccount } from "./sections/first-with-the-cards-account.ts";
import { forgetFromSettings } from "./sections/forget-from-settings.ts";
import { recoverRedacted } from "./sections/recover-redacted.ts";
import { homeAndPage } from "./sections/home-with-proof.ts";
import { interruptions } from "./sections/interruptions.ts";
import { leavingTheApp } from "./sections/leaving-the-app.ts";
import { leftAnUpdate } from "./sections/left-an-update.ts";
import { anotherShortId } from "./sections/new-card.ts";
import { noChannelAtTheThirdTap } from "./sections/no-channel-at-the-third-tap.ts";
import { noClockOfThePin } from "./sections/no-clock-of-the-pin.ts";
import { noSecureChannel } from "./sections/no-secure-channel.ts";
import { oldVersionAndNoNfc } from "./sections/old-version-and-no-nfc.ts";
import { pinTypedAgainForTheThirdTap } from "./sections/pin-typed-again-for-the-third-tap.ts";
import { pullDown } from "./sections/pull-down.ts";
import { reminderComes } from "./sections/reminder-comes.ts";
import { reminderFromHome } from "./sections/reminder-from-home.ts";
import { settingsWithProof } from "./sections/settings-with-proof.ts";
import { stoppedTakingCardProofs } from "./sections/stopped-taking-card-proofs.ts";
import { switchAccount } from "./sections/switch-account.ts";
import { updateTurnedAway } from "./sections/update-turned-away.ts";
import { updateWithAnotherCard } from "./sections/update-with-another-card.ts";
import { updateWithoutAccount } from "./sections/update-without-account.ts";
import { withdrawal } from "./sections/withdrawal.ts";
import { PIN, backend, backendFile, setClocks } from "./tools/backend.ts";
import { APP_COPY, weeksAfter } from "./tools/copy.ts";
import { countsChecked } from "./tools/counts.ts";
import { HANDLE, island, ownProof, shortIds } from "./tools/island.ts";
import { KEPT_IMAGE, KEPT_PREFS, REMINDER_FILE, keptFiles, namesOfReminder, reminderStored } from "./tools/kept.ts";
import { APP, DEVICE_PORT, NO_RECORDS, PART, PLAN, android, check, emulator, failures, out, saveFailure } from "./tools/run.ts";
import { DENSITY, DESIGN_SCREENS, STATUS_BAR, demoStatusBar, designCapture, designSize, testSize } from "./tools/screenshots.ts";
import { asked, askings, askingsChecked, checkSubmissionRedaction, front, server, userAgents, waitingTaps } from "./tools/server.ts";

/** The sections gone through, in order. */
const gone: SectionName[] = [];

/** What each section of parts.ts does. */
const RUN: Record<SectionName, () => Promise<void>> = {
  anotherCardThenCancel,
  noSecureChannel,
  interruptions,
  noClockOfThePin,
  leavingTheApp,
  oldVersionAndNoNfc,
  feedbackForms,
  stoppedTakingCardProofs,
  earlyAccess,
  firstProof,
  reminderFromHome: () => reminderFromHome(island.shortId),
  settingsWithProof,
  homeWithProof: homeAndPage,
  recoverRedacted,
  leftAnUpdate: () => leftAnUpdate(HANDLE.alice),
  updateTurnedAway,
  facesOfferingAndBan: () => facesOfferingAndBan(island.shortId),
  facesFromHome: () => facesFromHome(island.shortId),
  atDailyLimit: () => atDailyLimit(HANDLE.alice),
  pullDown: () => pullDown(island.shortId),
  forgetFromSettings: () => forgetFromSettings(HANDLE.alice),
  firstWithTheCardsAccount: nextDayWithTheCardsAccount,
  anotherAccountTyped: anotherAccountWithoutImage,
  switchAccount,
  updateWithoutAccount: () => updateWithoutAccount(HANDLE.bob),
  noChannelAtTheThirdTap: () => noChannelAtTheThirdTap(HANDLE.bob),
  anotherListTooLate: () => anotherListTooLate(HANDLE.bob),
  pinTypedAgainForTheThirdTap: () => pinTypedAgainForTheThirdTap(HANDLE.bob),
  updateWithAnotherCard: () => updateWithAnotherCard(HANDLE.bob),
  newCard: anotherShortId,
  withdrawal,
  reminderComes: () => reminderComes(weeksAfter(island.day, 12)),
};

/** The emulator's setting for the keyboard on the screen, before the test changed it. */
let imeBefore = "";
try {
  // 3. The app ---------------------------------------------------------------------
  if (process.env.IAMREAL_SKIP_BUILD === undefined) {
    console.log("building the app (build type fake)");
    execFileSync(join(android, "gradlew"), ["-q", ":app:assembleFake"], { cwd: android, stdio: "inherit" });
  }
  await new Promise<void>((r) => front.listen(0, "127.0.0.1", r));
  server.port = (front.address() as AddressInfo).port;
  await emulator.adb("root");
  await emulator.adb("wait-for-device");
  await emulator.adb("install", "-r", join(android, "app", "build", "outputs", "apk", "fake", "app-fake.apk"));
  // A phone's density, no keyboard drawn over the screen, the clock left alone.
  imeBefore = (await emulator.shell("settings get secure show_ime_with_hard_keyboard")).trim();
  await emulator.shell(`wm density ${DENSITY}; settings put secure show_ime_with_hard_keyboard 0; settings put global auto_time 0`);
  // No network but the port forwarded below: what the app opens in a browser (Threads) is asked of no one.
  await emulator.shell("svc wifi disable; svc data disable");
  // The emulator's clock is the back end's.
  await setClocks(new Date(backend.now));
  await emulator.shell(`pm clear ${APP}`);
  await emulator.adb("reverse", `tcp:${DEVICE_PORT}`, `tcp:${server.port}`);
  await emulator.shell("input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard");
  // The reminder's days are the phone's: the test's are Taiwan's.
  if ((await emulator.shell("getprop persist.sys.timezone")).trim() !== "Asia/Taipei") throw new Error("the emulator's time zone is not Asia/Taipei (android/README.md, \"模擬器\")");
  // The splash on a screen of design/screens/'s size: 844 between the system's bars (Android 10's navigation bar is 48 dp).
  if (DESIGN_SCREENS !== undefined) await designSize(STATUS_BAR + 844 + 48);
  // The splash first: the name and the site of app.json, for 1.2 seconds, which may be over before the screen can be read from here.
  // The test's build writes what the first screen had on it (Emulator.firstScreen, #983).
  {
    await emulator.shell(`am force-stop ${APP}; am start -n ${APP}/tw.iamreal.app.MainActivity`);
    const seen = await emulator.firstScreen(APP);
    if (DESIGN_SCREENS !== undefined && seen.includes(APP_COPY.splash.site)) await designCapture("app-splash-phone.png", 844);
    await check(seen.includes(APP_COPY.splash.site) && seen.includes(APP_COPY.splash.name), `the app opens on the splash: ${APP_COPY.splash.name} │ ${APP_COPY.splash.site} (${JSON.stringify(seen)})`);
    if (DESIGN_SCREENS !== undefined) await testSize();
  }

  // 4. The sections of this part --------------------------------------------------------
  for (const step of PLAN.steps) {
    const began = Date.now();
    if ("own" in step) await ownProof(step.own);
    else {
      await RUN[step.section]();
      gone.push(step.section);
    }
    console.log(`note   ${"own" in step ? `an island proof of the part's own, @${step.own}` : step.section}: ${Math.round((Date.now() - began) / 1000)} seconds`);
  }

  // What the app's requests say of the phone: nothing. Not Android's own User-Agent, which names the model and the version.
  await check(JSON.stringify([...userAgents]) === JSON.stringify(["iamreal"]), `every request of the app to the API and the CRL archive calls itself "iamreal" and nothing more: ${JSON.stringify([...userAgents])}`);

  await askingsChecked();
  await countsChecked(shortIds);
  // The short ID goes to the API in the bodies of requests only (ADR-0016), never in an address.
  const inAddress = [...asked.keys()].filter((l) => / \/api\//.test(l) && shortIds.some((id) => l.includes(id)));
  await check(inAddress.length === 0, `no request of the app to the API has a short ID in its address: ${JSON.stringify(inAddress)}`);

  // What the app left on the emulator: the highest CRL number it used and the card proof device ID, the island proof where this part ends with
  // one, and nothing else. No PIN, no file of a card proof. The reminder's file holds its four things; turned off, only that it was asked about.
  const keepsProof = PLAN.ends.startsWith("@");
  const proofFiles = await keptFiles();
  const expectedProof = keepsProof ? proofFiles.includes(KEPT_PREFS) && proofFiles.every((f) => f === KEPT_PREFS || f === KEPT_IMAGE) : proofFiles.length === 0;
  await check(expectedProof, `the phone keeps ${keepsProof ? "the island proof" : "no island proof"} at the end: ${JSON.stringify(proofFiles)}`);
  const allowedProofFiles = keepsProof ? proofFiles : [];
  const stored = (await emulator.shell(`find /data/data/${APP} -type f`)).split("\n").map((l) => l.trim()).filter(Boolean).filter((f) => f !== REMINDER_FILE).sort();
  await check(JSON.stringify(stored) === JSON.stringify([`/data/data/${APP}/shared_prefs/card_proof_device_id.xml`, `/data/data/${APP}/shared_prefs/highest_crl_number.xml`, ...allowedProofFiles].sort()), `the app's storage holds the CRL numbers it used and the card proof device ID${allowedProofFiles.length === 0 ? "" : ", the island proof"}, and nothing else: ${JSON.stringify(stored)}`);
  const kept = await emulator.shell(`cat /data/data/${APP}/shared_prefs/card_proof_device_id.xml`);
  const keptIds = [...kept.matchAll(/>([0-9a-f]{32})\.(\d{4}-\d{2}-\d{2})</g)];
  await check(keptIds.length === 1 && (kept.match(/[0-9a-f]{32}/g) ?? []).length === 1, `the card proof device ID is kept once, with the date it was made on, and no other: ${kept.replace(/\s+/g, " ")}`);
  const reminder = await reminderStored();
  const names = namesOfReminder(reminder);
  if (PLAN.ends === "off") await check(names === "asked" && !/<int|<long|<boolean/.test(reminder), `the reminder's file, turned off, holds only that it was asked about: ${reminder}`);
  else await check(names === (PLAN.ends === "new" ? "" : "day,interval,on,time"), `the reminder's file holds ${PLAN.ends === "new" ? "nothing" : "its four things only"}: ${reminder}`);
  await check((await emulator.shell(`grep -r -l ${PIN} /data/data/${APP} /sdcard 2>/dev/null; true`)).trim() === "", "the PIN is in no file of the app's or of the shared storage");
} catch (e) {
  await checkSubmissionRedaction();
  await check(false, e instanceof Error ? (e.stack ?? e.message) : String(e));
  if (failures > 5) await saveFailure();
} finally {
  // The emulator as it was: its own clock, network, density and keyboard setting, the port no longer forwarded, adb not root.
  try {
    await emulator.shell(`date @${Math.floor(Date.now() / 1000)}; settings put global auto_time 1; svc wifi enable; svc data enable`);
    await emulator.shell(`wm size reset; wm density reset; am force-stop ${APP}`);
    await demoStatusBar(false);
    if (/^[01]$/.test(imeBefore)) await emulator.shell(`settings put secure show_ime_with_hard_keyboard ${imeBefore}`);
    await emulator.adb("reverse", "--remove", `tcp:${DEVICE_PORT}`);
    await emulator.adb("unroot");
  } catch {
    // The emulator is gone: nothing to put back.
  }
  for (const res of waitingTaps) res.writeHead(204).end();
  front.closeAllConnections();
  await new Promise((r) => front.close(r));
  await checkSubmissionRedaction();
}

// With every check passed, app-backend.ts goes on to iamreal-verify. What this part went through is read with the other parts' (flow.ts, --all-of).
if (failures === 0 && !NO_RECORDS) {
  const done: Done = { part: PART, sections: gone, asked: askings.map((a) => ({ proof: a.proof, image: a.image, ms: a.ms! })), lostWindows: emulator.lostWindows };
  writeFileSync(join(out, "done.json"), `${JSON.stringify(done)}\n`);
}
const lost = emulator.lostWindows;
// app-backend.ts prints it as the last of this part, after iamreal-verify; flow.ts --all-of says it of all the parts together.
if (lost > 1) writeFileSync(join(dirname(backendFile), "warning.txt"), `the system gave up the app's window ${lost} times (#898): the computer is too busy for the emulator, or something new is wrong with how the app draws`);
console.log(`\n${failures === 0 ? "all passed" : `${failures} failed`}; times the system gave up the app's window, and it was laid out again: ${lost}`);
process.exit(failures === 0 ? 0 : 1);
