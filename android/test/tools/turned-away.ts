// Too many people, in a card proof (../card-proof.ts, 8): the server turns its requests away, one after the other.
import { sleep } from "../emulator.ts";
import { app, say } from "./copy.ts";
import { awayAndBack } from "./phone.ts";
import { check, waitUntil } from "./run.ts";
import { field, find, press, shot, shows, textsOf, visible, waitText, wholeScreen } from "./screen.ts";
import { designShot } from "./screenshots.ts";
import { SUBMISSION, asked, away, holdAnswer, pinsHanded, server, turnAway, waitingTaps } from "./server.ts";
import { HOME_UPDATE, STATE_ITEM, anyStep, atHome, recordsSent, signButton, startFromHome } from "./steps.ts";

// 8. Too many people ---------------------------------------------------------------
// (Called from cardProof, for the card proof again.)

/** The home screen: the config without the mark turned away goes unnoticed; the start turned away keeps the home screen, and says so above its button. */
export async function turnedAwayAtStart(): Promise<void> {
  console.log("too many people: the home screen");
  // The config the home screen asks as the app comes back, turned away: the home screen is as it was (docs/api/card-proof.md, `config`).
  const plain = asked.get("GET /api/v1/config") ?? 0;
  away("GET /api/v1/config", 429, "rate_limited");
  await awayAndBack();
  for (let i = 0; i < 100 && (asked.get("GET /api/v1/config") ?? 0) === plain; i++) await sleep(100);
  await atHome("the home screen, its config turned away", 20_000);
  await check((turnAway.get("GET /api/v1/config") ?? []).length === 0, "the home screen asked its config as the app came back, and it was turned away");
  for (const a of [say("before.busy"), say("before.paused")]) await check(!textsOf(await visible()).includes(a), `the home screen's config turned away: the home screen does not say "${a}"`);

  for (const [status, code] of [[503, "busy"], [429, "rate_limited"]] as const) {
    const starts = asked.get("GET /api/v1/config?start") ?? 0;
    const tapsBefore = server.taps;
    away("GET /api/v1/config?start", status, code);
    await startFromHome();
    await waitText(say("before.busy"), `the home screen: too many people (${status})`, 20_000);
    const s = await wholeScreen();
    // The island proof kept: the sentence right above the main button, 分享到 Threads; 更新島民證明 stays to be pressed again.
    await shows(s, `the home screen, the start turned away (${status}),`, [say("before.busy"), app("home.share"), HOME_UPDATE]);
    await check(s.indexOf(say("before.busy")) === s.indexOf(app("home.share")) - 1, `the home screen, ${status}: the sentence is right above the main button`);
    await sleep(1_000);
    const words = textsOf(await visible());
    await check((asked.get("GET /api/v1/config?start") ?? 0) === starts + 1, `the home screen, ${status}: 更新島民證明 asked config with the mark of a start, once`);
    await check(waitingTaps.length === 0 && server.taps === tapsBefore && !anyStep(words), `the home screen, ${status}: still the home screen, and the app does not wait for a card`);
    if (status === 503) {
      await shot("busy-1-before");
      await designShot("card-proof-app-1-busy-phone.png");
    }
  }
  // The start goes through below, with no other config.
  server.configsBeforeStart = asked.get("GET /api/v1/config") ?? 0;
}

/** The card signed, its state turned away; 再試一次 asks again, the card not held to the phone again, and an update goes on to its submission. */
export async function turnedAwayAtCardState(): Promise<void> {
  console.log("too many people: the card's state");
  await check((asked.get("GET /api/v1/config") ?? 0) === server.configsBeforeStart, "the start's config is the card proof's: no other was asked for");
  await waitText(say("stops.too_many"), "用自然人憑證簽署: the card's state turned away", 60_000);
  const s = await wholeScreen();
  await shows(s, "用自然人憑證簽署, the card's state turned away,", [say("app_sign.title"), STATE_ITEM, say("common.halted"), say("stops.too_many"), say("progress.retry"), say("common.back")]);
  await check(!s.includes(say("stops.report")), "the card's state turned away: no 回報問題 (too many people is no error)");
  await check(!(await visible()).some(signButton) && !s.includes(say("app_read.tap_again")), "the card's state turned away: 再試一次, and no tap offered");
  await shot("busy-3-pin");
  await designShot("card-proof-app-3-busy-phone.png");
  const [tapsBefore, handed, states] = [server.taps, pinsHanded, asked.get("POST /api/v1/card-state") ?? 0];
  await press(say("progress.retry"));
  await check(await waitUntil(() => (asked.get("POST /api/v1/card-state") ?? 0) === states + 1, 20_000), "再試一次: the card's state asked once more");
  await check(server.taps === tapsBefore && pinsHanded === handed && waitingTaps.length === 0, "再試一次: the card was not held to the phone again, nor handed the PIN");
}

/** An update stopped at the submission, turned away: stops.too_many, 再試一次 and 取消; 再試一次 sends the same record again, and the card proof goes on. */
export async function turnedAwayAtSubmission(answerFirst: () => void): Promise<void> {
  console.log("too many people: the submission");
  const item = say("progress.submit");
  const detail = say("progress.submit_detail");
  try {
    await check(await waitUntil(() => (turnAway.get(SUBMISSION) ?? []).length === 0, 300_000), "the first submission reached the server");
    await find((node) => node.text === detail, "the first submission's verification detail");
  } finally {
    answerFirst();
  }
  await waitText(say("progress.title"), "the submission, stopped", 300_000);
  await waitText(say("stops.too_many"), "the submission turned away", 10_000);
  const s = await wholeScreen();
  await check(!s.includes(detail), "a stopped submission hides the verification detail");
  const pausedElapsed = (await field("proof-elapsed")).text;
  await sleep(1_100);
  await check((await field("proof-elapsed")).text === pausedElapsed, "a stopped submission freezes elapsed time");
  await shows(s, "the submission turned away,", [say("progress.title"), item, say("common.halted"), say("stops.too_many"), say("progress.retry"), say("common.cancel")]);
  await check(!s.includes(say("stops.report")), "the submission turned away: no 回報問題");
  const halted = s.indexOf(say("common.halted"));
  await check(halted > 0 && s[halted - 1] === item && s[halted + 1] === say("stops.too_many"), `the submission turned away: stopped at "${item}" (${JSON.stringify(s.slice(Math.max(0, halted - 1), halted + 2))})`);
  for (const a of [say("app_read.tap_again"), say("accounts.restart"), say("stops.submit_failed")]) await check(!s.includes(a), `the submission turned away: does not offer or say "${a}"`);
  await shot("busy-5-the-submission");
  await designShot("card-proof-app-5-busy-phone.png");
  const [tapsBefore, handed] = [server.taps, pinsHanded];
  server.dropNextRecord = true;
  await press(say("progress.retry"));
  await waitText(say("stops.submit_failed"), "the submission received no answer", 20_000);
  await shows(await wholeScreen(), "the submission received no answer,", [item, say("stops.submit_failed"), say("progress.retry"), say("common.cancel")]);
  await shot("submission-with-no-answer");
  const attempts = recordsSent();
  const answerRetry = holdAnswer(SUBMISSION);
  try {
    await press(say("progress.retry"));
    await check(await waitUntil(() => recordsSent() > attempts, 20_000), "the retry reached the server");
    await find((node) => node.text === detail, "the retry's verification detail");
  } finally {
    answerRetry();
  }
  await check(server.taps === tapsBefore && pinsHanded === handed && waitingTaps.length === 0, "再試一次 after the submission: the card was not held to the phone again");
}
