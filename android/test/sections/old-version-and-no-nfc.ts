// The section oldVersionAndNoNfc of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { sleep } from "../emulator.ts";
import { nfc, today, tomorrow } from "../tools/backend.ts";
import { say } from "../tools/copy.ts";
import { backHome } from "../tools/hang.ts";
import { awayAndBack, emulatorNow, onTop } from "../tools/phone.ts";
import { APP, DEVICE_PORT, SITE, check, emulator, waitUntil } from "../tools/run.ts";
import { find, press, shot, shows, textsOf, visible, waitNode, waitScreen, waitText, wholeScreen } from "../tools/screen.ts";
import { asked, countsSent, holdAnswer, pinsHanded, server, waitingTaps } from "../tools/server.ts";
import { CARD_STEP, HOME_GET, HOME_TITLE, HOME_UPDATE, accountToSign, anyStep, atHome, atSign, firstTap, getToSign, homeTop, pressSign, signButton, startFromHome, typePin } from "../tools/steps.ts";

/** Android's store, as the copy's {store} (design/copy/card-proof.md). */
const STORE = "Google Play";
const STORE_PAGE = "dat=https://play.google.com/store/apps/details?id=tw.iamreal.app";

/**
 * The minimum app version and a phone without NFC (issue #171; ADR-0035; design/copy/card-proof.md, "1. 開始之前", app). The fake
 * build is build 2,000,000, as the development build (app/build.gradle.kts, buildNumbers); the test writes the `min_app` the app
 * is given, one above it.
 */
export async function oldVersionAndNoNfc(): Promise<void> {
  console.log("\nthe minimum app version, a config that cannot be read or does not come, a phone without NFC");
  const bound = (from: string): { value: unknown } => ({ value: { android: { build: 2_000_001, from }, ios: { build: 1, from: today } } });
  const soon = say("app_before.update_soon", { min_app_from: tomorrow, store: STORE });
  const update = say("app_before.update", { store: STORE });
  const domain = `127.0.0.1:${DEVICE_PORT}`;
  await atHome("the home screen");
  await check(!textsOf(await visible()).includes(update), "the home screen, a build the config takes: nothing about updating");

  // Older than the minimum, before its start date: said above the home screen, and the card proof goes on.
  server.minApp = bound(tomorrow);
  await awayAndBack();
  {
    const nodes = await waitScreen(
      (nodes) => nodes.some((n) => n.text === soon) && Number.isFinite(homeTop(nodes)),
      "the home screen with the sentence of the minimum version",
      20_000,
    );
    const top = (text: string): number => nodes.find((n) => n.text === text)?.top ?? Number.NaN;
    await check(top(soon) < homeTop(nodes), "the home screen, before the start date: the sentence is above everything of it");
    await shows(await wholeScreen(), "the home screen, before the start date,", [soon, update, HOME_TITLE, HOME_GET]);
  }
  await shot("step-1-update-soon");
  await press(update);
  await sleep(2_000);
  await check((await onTop()).includes(STORE_PAGE), "the home screen, before the start date: the button opens the app's page of Google Play outside the app");
  // The start date comes with the home screen on the screen: the start stops before a PIN is asked for, and the home screen is replaced.
  // Make the two requests overlap: the foreground refresh shows the update gate while the start's own answer is still held.
  const config = "GET /api/v1/config";
  const startConfig = "GET /api/v1/config?start";
  const configBefore = asked.get(config) ?? 0;
  const startBefore = asked.get(startConfig) ?? 0;
  const countsBefore = countsSent.length;
  const before = await emulatorNow();
  const started = Date.now();
  const releaseConfig = holdAnswer(config);
  const releaseStart = holdAnswer(startConfig);
  try {
    await backHome();
    if (!await waitUntil(() => (asked.get(config) ?? 0) > configBefore)) throw new Error("the foreground config was not requested");
    await emulator.shell(`date @${Math.floor(Date.parse(`${tomorrow}T00:00:30+08:00`) / 1000)}`);
    await startFromHome();
    if (!await waitUntil(() => (asked.get(startConfig) ?? 0) > startBefore)) throw new Error("the card proof's start config was not requested");
    releaseConfig();
    await waitText(say("app_before.too_old_title"), "the screen in place of the home screen, from the foreground config", 20_000);
    releaseStart();
    // The update gate alone does not mean that the start has checked the date.
    const refusedStart = () => countsSent.slice(countsBefore).some((count) => count.event === "stop" && count.reason === "app_too_old");
    if (!await waitUntil(refusedStart, 20_000)) throw new Error("the marked start did not stop for the minimum app version");
  } finally {
    releaseConfig();
    releaseStart();
    await emulator.shell(`date @${before + Math.round((Date.now() - started) / 1000)}`);
  }
  await awayAndBack();
  await waitText(soon, "the home screen again, the clock back before the start date", 20_000);

  // The start date comes after the PIN was typed: the tap is not made.
  await getToSign();
  await typePin();
  {
    const at = await emulatorNow();
    const since = Date.now();
    const handedBefore = pinsHanded;
    await emulator.shell(`date @${Math.floor(Date.parse(`${tomorrow}T00:00:30+08:00`) / 1000)}`);
    await pressSign();
    await waitText(say("app_before.too_old_title"), "the screen in place of the home screen, from the signing", 20_000);
    await check(waitingTaps.length === 0 && pinsHanded === handedBefore, "from the start date: the signing stops before it waits for a card, no PIN handed over");
    await emulator.shell(`date @${at + Math.round((Date.now() - since) / 1000)}`);
  }
  await awayAndBack();
  await waitText(soon, "the home screen again, the clock back before the start date", 20_000);

  // From the start date on: the home screen is replaced, nothing of a card proof can be reached.
  server.minApp = bound(today);
  await awayAndBack();
  await waitText(say("app_before.too_old_title"), "the screen in place of the home screen", 20_000);
  {
    const s = await wholeScreen();
    await shows(s, "an old version", [say("app_before.too_old", { min_app_from: today }), say("app_before.nothing_sent"), update, say("app_before.or_reader", { domain })]);
    await check(![HOME_TITLE, HOME_GET, HOME_UPDATE, say("app_sign.card_start")].some((x) => s.includes(x)), "an old version: no step, no 下一步");
  }
  await shot("step-1-too-old");
  await press(update);
  await sleep(2_000);
  await check((await onTop()).includes(STORE_PAGE), "an old version: the button opens the app's page of Google Play outside the app");
  await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await waitText(say("app_before.too_old_title"), "the app again, still replaced", 20_000);

  // A minimum version the app cannot read: the home screen as usual, and the start stops, as for any config it cannot read: it says so
  // above the home screen, and no PIN was asked for.
  const startStopped = async (sentence: string, what: string, ms: number): Promise<void> => {
    const nodes = await waitScreen(
      (nodes) => nodes.some((n) => n.text.startsWith(sentence)) && Number.isFinite(homeTop(nodes)),
      `the home screen: the sentence for ${what}`,
      ms,
    );
    const said = nodes.find((n) => n.text.startsWith(sentence))!;
    await check(said.top < homeTop(nodes) && !anyStep(textsOf(nodes)) && waitingTaps.length === 0, `${what}: said above the home screen, and no step was begun`);
  };
  server.minApp = { value: "2" };
  await awayAndBack();
  await atHome("the home screen, with a minimum version that cannot be read", 20_000);
  await startFromHome();
  await startStopped(say("stops.server_unreadable", { code: "malformed_response" }), "a minimum version that cannot be read", 20_000);
  // A config that does not come.
  server.minApp = "unanswered";
  await startFromHome();
  await startStopped(say("stops.server_unreadable", { code: "network" }), "a config that does not come", 40_000);
  // The back end's own again: the first screen. Its 取消: the home screen.
  server.minApp = undefined;
  await startFromHome();
  await waitNode((n) => n.id === "card-start", "感應卡片, with the back end's own config", 20_000);
  await press(say("common.cancel"));
  await atHome("the home screen");

  // The phone's NFC turned off: said on the first screen, in place of its button. Back with it on, the button is there.
  server.phoneNfcOn = false;
  await startFromHome();
  {
    const nodes = await waitScreen(say("app_stops.nfc_off"), "感應卡片, NFC turned off", 20_000);
    await shows(textsOf(nodes), "感應卡片, NFC turned off,", [CARD_STEP, say("app_read.nfc_settings"), say("common.cancel")]);
    await check(!nodes.some((n) => n.id === "card-start"), "感應卡片, NFC turned off: no 開始感應");
  }
  await shot("step-card-nfc-off");
  server.phoneNfcOn = true;
  await awayAndBack();
  const nfcOn = await waitScreen((nodes) => nodes.some((n) => n.id === "card-start"), "感應卡片, back with NFC on", 10_000);
  await check(!textsOf(nfcOn).includes(say("app_stops.nfc_off")), "感應卡片, back with NFC on: nothing about NFC");
  // Turned off since the card was read: said where the PIN is, before it is typed.
  await firstTap();
  await waitNode((n) => n.id === "card-name", "the card read", 60_000);
  server.phoneNfcOn = false;
  await accountToSign();
  {
    const nodes = await visible();
    const s = textsOf(nodes);
    await check(s.includes(say("app_pin.nfc_off")) && s.includes(say("app_read.nfc_settings")) && !nodes.some(signButton), "用自然人憑證簽署, NFC turned off: said under the PIN's field, the settings in place of the button");
  }
  server.phoneNfcOn = true;
  await awayAndBack();
  await atSign("用自然人憑證簽署, back with NFC on");
  await press(say("common.cancel"));
  await atHome("the home screen");

  // A phone whose NFC is not there when the card is asked for: the home screen is replaced.
  await startFromHome();
  await firstTap(nfc("none"));
  await waitText(say("app_before.no_nfc_title"), "the screen in place of the home screen, from 感應卡片", 20_000);
  // The app sends its counts one after the other, off the card proof's way: its stop is let arrive before the app is ended below.
  for (let i = 0; i < 100 && !countsSent.some((c) => c.event === "stop" && c.reason === "no_nfc"); i++) await sleep(100);
  // A phone without NFC, as the app opens.
  server.phoneHasNfc = false;
  await emulator.shell(`am force-stop ${APP}`);
  await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await waitText(say("app_before.no_nfc_title"), "the screen in place of the home screen, as the app opens", 20_000);
  {
    const s = await wholeScreen();
    await shows(s, "a phone without NFC", [say("app_before.no_nfc"), say("app_before.no_nfc_reader", { domain })]);
    await check(![HOME_TITLE, HOME_GET, HOME_UPDATE, say("app_sign.card_start")].some((x) => s.includes(x)), "a phone without NFC: no step, no 下一步");
  }
  await shot("step-1-no-nfc");
  // The site's name is the link to it: the one way left.
  await emulator.tap(await find((n) => n.id === "open-site", "the site's name"));
  await sleep(2_000);
  await check((await onTop()).includes(`dat=http://${SITE}`), "a phone without NFC: the site's name opens the site in the browser");
  server.phoneHasNfc = true;
  await emulator.shell(`am force-stop ${APP}`);
  await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await atHome("the home screen, on a phone with NFC", 20_000);
  server.taps = 0;
}
