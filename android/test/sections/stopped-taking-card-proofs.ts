// The section stoppedTakingCardProofs of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { toBackend } from "../tools/backend.ts";
import { say } from "../tools/copy.ts";
import { awayAndBack } from "../tools/phone.ts";
import { APP, check, emulator } from "../tools/run.ts";
import { field, press, shot, shows, textsOf, toTop, visible, waitScreen, waitText, wholeScreen } from "../tools/screen.ts";
import { designShot } from "../tools/screenshots.ts";
import { away, failNext, pinsHanded, server, turnAway, waitingTaps } from "../tools/server.ts";
import { CONFIRM, HOME_GET, HOME_TITLE, SIGN, getToSign, pinAndTap, pressSign, signButton, typePin } from "../tools/steps.ts";

// 7. Card proofs stopped ---------------------------------------------------------------
// (A section of parts.ts, before any record.)

/** The maintainer stops taking card proofs, or takes them again: the back end's setting (app-backend.ts, PUT /__app-test/paused). */
async function setPaused(paused: boolean | "proof_untrusted"): Promise<void> {
  const res = await toBackend("PUT", "/__app-test/paused", String(paused));
  if (res.status !== 204) throw new Error(`stopping or taking card proofs: HTTP ${res.status}`);
}

/** The home screen as it is while card proofs are stopped: its sentence in place of its button (design/copy/card-proof.md, step 1). */
async function stepOneStopped(where: string, sentence = say("before.paused")): Promise<void> {
  await waitText(sentence, `${where}: the home screen's sentence for card proofs stopped`, 20_000);
  const s = await wholeScreen();
  await shows(s, `${where}, the home screen,`, [HOME_TITLE, sentence, say("before.why_physical")]);
  await check(!s.includes(HOME_GET), `${where}: the home screen has no 取得我的島民證明`);
  if (sentence === say("before.paused_proof_untrusted")) await check(!s.includes(say("before.paused")), `${where}: no claim about existing proofs`);
  // The button comes back near the top, which the whole screen was read past.
  await toTop();
}

/** The confirmation stopped at `item` with the server's paused: its sentence and request ID, and only 回到開頭; then back to the home screen, which says so. */
async function stepFiveStopped(item: string, where: string): Promise<void> {
  await waitText(say("stops.paused"), `${where}: stops.paused`, 120_000);
  const s = await wholeScreen();
  await shows(s, `${where}, step 5,`, [CONFIRM, item, say("common.halted"), say("stops.paused"), say("accounts.restart")]);
  // Stopped at that item: 停在這裡 after its label, the sentence after it.
  const halted = s.indexOf(say("common.halted"));
  await check(halted > 0 && s[halted - 1] === item && s[halted + 1] === say("stops.paused"), `${where}: stopped at "${item}" with stops.paused (${JSON.stringify(s.slice(Math.max(0, halted - 1), halted + 2))})`);
  await check(s.some((t) => new RegExp(`^${say("stops.request_id", { request_id: "[0-9A-Za-z-]+" })}$`).test(t)), `${where}: the request ID under the sentence`);
  for (const a of [say("progress.retry"), say("app_read.tap_again"), say("app_read.pin_again"), say("common.cancel"), say("stops.submit_failed"), say("stops.report")]) await check(!s.includes(a), `${where}: step 5 does not offer or say "${a}"`);
  await shot(`paused-5-${where.replaceAll(" ", "-")}`);
  await press(say("accounts.restart"));
  await stepOneStopped(`${where}, 回到開頭`);
}

export async function stoppedTakingCardProofs(): Promise<void> {
  console.log("\ncard proofs stopped by the maintainer, and taken again");
  // The app opened while card proofs are stopped.
  await setPaused(true);
  await emulator.shell(`am force-stop ${APP}`);
  await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await stepOneStopped("opened while card proofs are stopped");
  await shot("paused-1-before");
  await designShot("card-proof-app-1-paused-phone.png");

  await setPaused("proof_untrusted");
  await awayAndBack();
  await stepOneStopped("the reason is now a proof incident", say("before.paused_proof_untrusted"));
  await shot("paused-1-before-proof-untrusted");

  // Taken again while the app was away: the home screen asks again as it comes back.
  await setPaused(false);
  await awayAndBack();
  const resumed = await waitScreen(HOME_GET, "the home screen's 取得我的島民證明, card proofs taken again", 20_000);
  await check(!textsOf(resumed).includes(say("before.paused")), "card proofs taken again: the home screen no longer says they are stopped");

  // Stopped after the PIN was typed: challenges answers paused. The challenge the start asks for (#553) is turned away, so
  // that the tap asks for its own first; it is in hand before the panel opens, so no card is asked for and no PIN is
  // handed over. The card proof is over on 感應卡片.
  away("POST /api/v1/challenges", 503, "busy");
  await waitText(HOME_GET, "the home screen's 取得我的島民證明", 20_000);
  await getToSign();
  await check((turnAway.get("POST /api/v1/challenges") ?? []).length === 0, "a challenge was asked for by the signing (the start's), and was turned away");
  await setPaused(true);
  {
    const handed = pinsHanded;
    await typePin();
    await pressSign();
    await waitText(say("stops.paused"), "challenges paused: stops.paused", 60_000);
    const s = await wholeScreen();
    await shows(s, "challenges paused, 用自然人憑證簽署,", [SIGN, say("stops.paused"), say("accounts.restart")]);
    await check(s.some((t) => new RegExp(`^${say("stops.request_id", { request_id: "[0-9A-Za-z-]+" })}$`).test(t)), "challenges paused: the request ID under the sentence");
    for (const a of [say("progress.retry"), say("app_read.pin_again"), say("app_read.tap_again"), say("common.back"), say("stops.report")]) await check(!s.includes(a), `challenges paused: the signing does not offer or say "${a}"`);
    const nodes = await visible();
    await check(pinsHanded === handed && waitingTaps.length === 0 && !nodes.some(signButton), "challenges paused: no card was asked for, no PIN handed over, and no button for a tap");
    await shot("paused-3-challenges");
    // The app opened again: the home screen says so.
    await emulator.shell(`am force-stop ${APP}`);
    await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
    await stepOneStopped("challenges paused, the app opened again");
  }

  // Stopped once the card signed: records answers paused, after the confirmation and the proof.
  await setPaused(false);
  await awayAndBack();
  await waitText(HOME_GET, "the home screen's 取得我的島民證明", 20_000);
  await getToSign();
  await pinAndTap();
  await waitText(say("app_sign.confirm_title"), "the confirmation", 120_000);
  await setPaused(true);
  await emulator.tap(await field("declare"));
  await stepFiveStopped(say("progress.submit"), "records paused");

  // Taken again: the card proof after it goes through.
  await setPaused(false);
  await awayAndBack();
  await waitText(HOME_GET, "the home screen's 取得我的島民證明, card proofs taken again", 20_000);
  // The name was redacted after the phone read the state and before its valid proof arrived.
  await getToSign();
  await pinAndTap();
  await waitText(say("app_sign.confirm_title"), "the confirmation before refusal", 120_000);
  failNext.set("POST /api/v1/records", { status: 400, code: "account_redacted", requestId: "5d0b7e3a9c2f4e61" });
  await emulator.tap(await field("declare"));
  await waitText(say("stops.account_redacted"), "the submitted account was refused", 120_000);
  await shot("account-refused");
  await press(say("accounts.switch"));
  await waitText(say("common.next"), "the replacement account can be entered directly", 20_000);
  await shot("account-refused-retry");
  await press(say("common.cancel"));
  await waitText(HOME_GET, "the home screen after cancelling the replacement", 20_000);
  server.taps = 0;
}
