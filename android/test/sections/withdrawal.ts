// The section withdrawal of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { secondCard } from "../tools/backend.ts";
import { app, say, weeksAfter } from "../tools/copy.ts";
import { neverAfter, wholeHang } from "../tools/hang.ts";
import { HANDLE, island } from "../tools/island.ts";
import { keptFiles, storedDay } from "../tools/kept.ts";
import { cardProof } from "../tools/proof.ts";
import { APP, check, emulator } from "../tools/run.ts";
import { shot, shows, waitScreen, waitText, wholeScreen } from "../tools/screen.ts";
import { designShot } from "../tools/screenshots.ts";
import { server } from "../tools/server.ts";
import { pressInSettings } from "../tools/settings.ts";
import { HOME_GET, HOME_TITLE, HOME_UPDATE, THREADS, anyStep, homeTop } from "../tools/steps.ts";

/** 停用 @bob 的島民證明 of the settings: two screens, and a third once 上一步 of the confirmation shows the accounts. */
export async function withdrawal(): Promise<void> {
  server.redactedWithdrawal = true;
  await cardProof({
    what: "停用 @bob 的島民證明 of the settings",
    name: "withdrawal",
    thorough: false,
    start: () => pressInSettings(HANDLE.bob, app("settings.withdraw", { account: HANDLE.bob })),
    does: "withdraw",
    held: secondCard,
    account: "bob",
    current: "bob",
    date: island.day,
  });
  server.redactedWithdrawal = false;
  // Everything withdrawn: after acknowledging the recorded withdrawal, the home screen shows the introduction, with the two sentences above it.
  const said = [say("done.withdraw_all"), say("finish.unlink_single", { platform: THREADS })];
  const now = await waitScreen(
    (nodes) => said.every((text) => nodes.some((n) => n.text === text)) && Number.isFinite(homeTop(nodes)),
    "what was done, with the introduction",
    10_000,
  );
  await check(said.every((x) => now.some((n) => n.text === x && n.bottom <= homeTop(now))), "everything withdrawn: the two sentences are above the introduction");
  await shot("home-withdrawn");
  await designShot("app-home-withdrawn-phone.png");
  const s = await wholeScreen();
  await shows(s, "the home screen, everything withdrawn,", [...said, HOME_TITLE, HOME_GET]);
  const absent = [HOME_UPDATE, app("home.share"), app("home.hang"), app("home.faces"), HANDLE.bob, ...wholeHang(HANDLE.bob), ...neverAfter(HANDLE.bob)];
  for (const a of absent) await check(!s.includes(a), `the home screen, everything withdrawn, does not say "${a.slice(0, 40)}"`);
  await check(!anyStep(s) && (await keptFiles()).length === 0, `everything withdrawn: the phone keeps no island proof (${JSON.stringify(await keptFiles())})`);
  await check(await storedDay() === weeksAfter(island.day, 12), `the reminder that is on is set again by this card proof too: ${await storedDay()}`);
  // Said once: the app opened again is the introduction alone.
  await emulator.shell(`am force-stop ${APP}`);
  await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await waitText(HOME_GET, "the app opened again, after the withdrawal", 20_000);
  // Read once, from the top: the screen is left at the bottom.
  const reopened = await wholeScreen();
  await check(!said.some((x) => reopened.includes(x)), "the app opened again says nothing of the withdrawal");
}
