// What the card proof flow (../card-proof.ts) does to the phone around the app: leaving it and coming back, the system's shade, the clock.
import { sleep } from "../emulator.ts";
import { APP, check, emulator, waitUntil } from "./run.ts";

export const onTop = async (): Promise<string> => (await emulator.shell("dumpsys activity activities")).split("\n").filter((l) => /mResumedActivity|^\s*Intent \{ act=android.intent.action.VIEW/.test(l)).join("\n");

/** Waits for the activity itself to report that onStop has run. The launcher can start before this happens. */
export async function waitForAppToStop(): Promise<void> {
  const stopped = await waitUntil(async () => /mResumed=false mStopped=true mFinished=false/.test(await emulator.shell(`dumpsys activity ${APP}`)));
  if (!stopped) throw new Error("MainActivity did not stop while the app was away");
}

/** The app out of sight and back in front, where it was left. */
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

/** The app in front again (MainActivity.onResume): the home screen asks the server's config again. */
export async function bringBack(): Promise<void> {
  await emulator.shell("input keyevent KEYCODE_HOME");
  await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
}
