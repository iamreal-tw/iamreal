// The screenshots of the card proof flow (../card-proof.ts): every screen it went through, and those of design/screens/ and of the store's page.
import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { sleep } from "../emulator.ts";
import { check, emulator } from "./run.ts";
import { toTop, visible } from "./screen.ts";

const runFile = promisify(execFile);

/**
 * Where to save the screens design/screens/ has of the app, when IAMREAL_DESIGN_SCREENS names a directory (design/screens/README.md):
 * each as a phone's screen there is, 390 wide, a pixel a dp, from under the system's bar to the end of the step, at least 844 tall.
 */
export const DESIGN_SCREENS = process.env.IAMREAL_DESIGN_SCREENS;
/** The system's bar at the top, in dp, on the emulator's Android 10: left out of those screens. */
export const STATUS_BAR = 24;
/** A phone's density, which the test gives the emulator's screen. */
export const DENSITY = 420;

/** Makes the emulator's screen one of design/screens/'s (390 dp wide, a pixel a dp) for a moment: `height` tall with the system's bars. */
export async function designSize(height: number): Promise<void> {
  await emulator.shell(`wm size 390x${height}; wm density 160`);
  await sleep(1_500);
}

/** Puts the emulator's screen back as the test has it. */
export async function testSize(): Promise<void> {
  await emulator.shell(`wm size reset; wm density ${DENSITY}`);
  await sleep(1_500);
}

/** Saves the screen as `file` of DESIGN_SCREENS, `height` tall from `top` (under the system's bar). Cropped with macOS's sips: the option is for a Mac. */
export async function designCapture(file: string, height: number, top = STATUS_BAR): Promise<void> {
  const png = join(DESIGN_SCREENS!, file);
  writeFileSync(png, await emulator.screenshot());
  await runFile("sips", ["--cropOffset", String(top), "0", "-c", String(height), "390", png]);
}

/**
 * Where to save the four screenshots of the app's page on Google Play (#489), when IAMREAL_STORE_SCREENS names a directory: the
 * first declaration's step 2 with the panel waiting for the card, step 3 with the PIN typed, step 4 with @alice typed, the home screen with the card. Each is
 * the emulator's whole screen as the test has it, a phone's (1080 by 2280, density 420), with the system's bar in its demo mode for
 * the moment: a set time, a full battery and signal, no notification.
 */
const STORE_SCREENS = process.env.IAMREAL_STORE_SCREENS;
/** The start of a broadcast to the demo mode of Android's system bar (SystemUI's "demo mode"). */
const DEMO_BROADCAST = "am broadcast -a com.android.systemui.demo -e command";
/** The emulator's setting that allows the demo mode, before the test changed it. */
let demoAllowedBefore = "";

/** Puts the system's bar in its demo mode for the store's screenshots, or takes it out and puts the setting back as it was. */
export async function demoStatusBar(on: boolean): Promise<void> {
  if (STORE_SCREENS === undefined) return;
  if (!on) {
    await emulator.shell(`${DEMO_BROADCAST} exit`);
    // Not set ("null") is off, as 0 is.
    await emulator.shell(`settings put global sysui_demo_allowed ${demoAllowedBefore === "1" ? 1 : 0}`);
    return;
  }
  if (demoAllowedBefore === "") demoAllowedBefore = (await emulator.shell("settings get global sysui_demo_allowed")).trim();
  await emulator.shell(
    [
      "settings put global sysui_demo_allowed 1",
      `${DEMO_BROADCAST} enter`,
      `${DEMO_BROADCAST} clock -e hhmm 0900`,
      `${DEMO_BROADCAST} battery -e level 100 -e plugged false`,
      `${DEMO_BROADCAST} network -e wifi show -e level 4 -e fully true`,
      `${DEMO_BROADCAST} network -e mobile show -e datatype none -e level 4 -e fully true`,
      `${DEMO_BROADCAST} notifications -e visible false`,
    ].join("; "),
  );
}

/**
 * The screen as `file` of STORE_SCREENS, if it is set, from the top of the step (`fromTop`) or as it is (a panel over the step).
 * Checks it is one Google Play takes for a phone: a PNG of 24-bit colour with no alpha, each side 320 to 3,840 pixels, the long side
 * at most 2.3 times the short (https://support.google.com/googleplay/android-developer/answer/9866151).
 */
export async function storeShot(file: string, fromTop = true): Promise<void> {
  if (STORE_SCREENS === undefined) return;
  if (fromTop) await toTop();
  await demoStatusBar(true);
  await sleep(1_000);
  const png = await emulator.screenshotRgb();
  await demoStatusBar(false);
  mkdirSync(STORE_SCREENS, { recursive: true });
  writeFileSync(join(STORE_SCREENS, file), png);
  // The PNG's signature, then its header (IHDR): the width, the height, the bits of a sample and the colour type (2: RGB, no alpha).
  const signed = png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) && png.toString("latin1", 12, 16) === "IHDR";
  const [width, height] = signed ? [png.readUInt32BE(16), png.readUInt32BE(20)] : [0, 0];
  await check(signed && png[24] === 8 && png[25] === 2, `the store's screenshot ${file} is a PNG of 24-bit colour with no alpha`);
  const [short, long] = [Math.min(width, height), Math.max(width, height)];
  await check(short >= 320 && long <= 3_840 && long <= 2.3 * short, `the store's screenshot ${file} is ${width}x${height}: each side 320 to 3,840 pixels, the long side at most 2.3 times the short`);
}

/** The step on the screen as `file` of DESIGN_SCREENS, if it is set: the whole step, on a screen tall enough for it. */
export async function designShot(file: string): Promise<void> {
  if (DESIGN_SCREENS === undefined) return;
  await designSize(4_000);
  // The end of the step: its last text (not the step's own node, as tall as the screen), the bottom half of a button around it and the step's space under it.
  const bottom = Math.max(...(await visible()).filter((n) => n.text !== "").map((n) => n.bottom));
  await designCapture(file, Math.max(844, bottom + 72 - STATUS_BAR));
  await testSize();
}
