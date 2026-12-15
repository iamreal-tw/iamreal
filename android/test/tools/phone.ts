// What the card proof flow (../card-proof.ts) does to the phone around the app: leaving it and coming back, the system's shade, the clock.
import { sleep } from "../emulator.ts";
import { APP, check, emulator, waitUntil } from "./run.ts";

export const onTop = async (): Promise<string> => (await emulator.shell("dumpsys activity activities")).split("\n").filter((l) => /mResumedActivity|^\s*Intent \{ act=android.intent.action.VIEW/.test(l)).join("\n");

/**
 * Whether `dumpsys activity <package>` has MainActivity itself reporting that onStop has run. Only MainActivity's sections
 * are read, and each field on its own: another activity of the package, or an image of Android that writes the fields in
 * another order, neither stops the wait early nor holds it until it runs out.
 */
export function mainActivityStopped(dump: string): boolean {
  const ours = dump.split(/\n(?=\s*(?:TASK|ACTIVITY) )/).filter((s) => s.trimStart().startsWith(`ACTIVITY ${APP}/tw.iamreal.app.MainActivity `));
  const value = (section: string, name: string): string | undefined => new RegExp(`\\b${name}=(\\w+)`).exec(section)?.[1];
  return ours.length > 0 && ours.every((s) => value(s, "mResumed") === "false" && value(s, "mStopped") === "true" && value(s, "mFinished") === "false");
}

/** Waits for the activity itself to report that onStop has run. The launcher can start before this happens. */
export async function waitForAppToStop(): Promise<void> {
  const stopped = await waitUntil(async () => mainActivityStopped(await emulator.shell(`dumpsys activity ${APP}`)));
  if (!stopped) throw new Error("MainActivity did not stop while the app was away");
}

/**
 * The app out of sight and back in front, where it was left: MainActivity has stopped before it is started again, so it
 * comes back through onResume, where the home screen asks the server's config again. Home and the start sent one right
 * after the other can leave a busy emulator with the app never out of the front, and no new onResume.
 */
export async function awayAndBack(): Promise<void> {
  await emulator.shell("input keyevent KEYCODE_HOME");
  await waitForAppToStop();
  await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
}

/** The system's notifications pulled down over the app, and put away. */
export async function shadeDownAndUp(): Promise<void> {
  await emulator.shell("cmd statusbar expand-notifications");
  await sleep(1_500);
  await check(/mCurrentFocus=.*(StatusBar|NotificationShade)/.test(await emulator.shell("dumpsys window | grep mCurrentFocus")), "the notifications are down, over the app");
  await emulator.shell("cmd statusbar collapse");
  await sleep(1_000);
}

/** The emulator's clock alone, in seconds since 1970: the back end's is left as it is. */
export const emulatorNow = async (): Promise<number> => Number((await emulator.shell("date +%s")).trim());

/** The emulator's clock from now on: so many seconds after where it would be, 0 to put it right. The back end's is left as it is. */
export async function clockFromHere(): Promise<(seconds: number) => Promise<void>> {
  const [at, since] = [await emulatorNow(), Date.now()];
  return async (seconds) => {
    await emulator.shell(`date @${at + seconds + Math.round((Date.now() - since) / 1000)}`);
  };
}
