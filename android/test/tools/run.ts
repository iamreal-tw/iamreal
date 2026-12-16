// This run of the card proof flow (../card-proof.ts): which part it is, where its files are, the emulator, and its checks.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Emulator, sleep } from "../emulator.ts";
import { NO_RECORD_PARTS, PARTS, type SectionName, plan } from "../parts.ts";

const here = dirname(fileURLToPath(import.meta.url));
export const android = join(here, "..", ".."); // this file is in android/test/tools/
export const repo = join(android, "..");
/** The part of the flow this run is (parts.ts), and what it does. */
export const PART = Number(process.argv[2]);
if (process.argv.length !== 3 || PARTS[PART - 1] === undefined) {
  console.error(`usage: card-proof.ts <part, 1 to ${PARTS.length}>, as the command of web/test/app-backend.ts: flow.ts runs it so`);
  process.exit(2);
}
export const NO_RECORDS = process.env.IAMREAL_ANDROID_NO_RECORDS === "1";
export const SECTIONS_HERE: readonly SectionName[] = (NO_RECORDS ? NO_RECORD_PARTS : PARTS)[PART - 1]!;
if (SECTIONS_HERE.length === 0) throw new Error(`part ${PART} has no sections that run without records`);
export const PLAN = plan(SECTIONS_HERE);
export const out = join(android, "test-output", `part-${PART}${NO_RECORDS ? "-no-records" : ""}`);
/** What is kept of this run's failures: a directory of its own, which the next run leaves there. The newest ten runs that failed stay. */
const failuresDir = join(android, "test-failures");
const thisRunsFailures = join(failuresDir, new Date().toISOString().slice(0, 19).replaceAll(":", "-"));
export const APP = "tw.iamreal.app.dev.fake";
/** The build number of the development build and of the fake build (app/build.gradle.kts, buildNumbers). */
export const DEV_BUILD = "2000000";
/** The port of the emulator the fake build asks (src/fake/…/Target.kt). */
export const DEVICE_PORT = 18169;
export const SITE = `127.0.0.1:${DEVICE_PORT}`;
export const NAME = "測試用戶";
/** The name as the app writes it, only after a PIN the card refused. */
export const NAME_MASKED = "測○○戶";

export let failures = 0;
export const check = async (ok: boolean, what: string): Promise<boolean> => {
  console.log(`${ok ? "ok    " : "FAIL  "} ${what}`);
  if (!ok && ++failures <= 5) await saveFailure();
  return ok;
};

const sdk = process.env.ANDROID_HOME;
if (sdk === undefined) throw new Error("ANDROID_HOME is not set");
export const emulator = Emulator.find(join(sdk, "platform-tools", "adb"));
console.log(`the emulator is ${emulator.serial}`);

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

/**
 * Every request of the app, as this process read it and as its answer was sent or its connection closed, by this machine's clock: kept with
 * a failure. A count is told by its event and its codes. The log includes requests handled while adb was reading the screen.
 */
const requests: string[] = [];
export const noted = (what: string): void => void requests.push(`${new Date().toISOString().slice(11, 23)} ${what}`);

/** What there is to find out why a check failed, in test-failures/<when the test began>/<n>/: the screen, what uiautomator reads of it, the app's window and views, the log, the app's requests. Of the first five, and of what stopped the test. */
export async function saveFailure(): Promise<void> {
  const failure = failures;
  const dir = join(thisRunsFailures, String(failure));
  mkdirSync(dir, { recursive: true });
  for (const old of readdirSync(failuresDir).sort().slice(0, -10)) rmSync(join(failuresDir, old), { recursive: true, force: true });
  for (const [file, read] of Object.entries<() => string | Promise<string | Buffer>>({
    "screen.png": () => emulator.screenshot(),
    "logcat.txt": () => emulator.adb("logcat", "-d", "-v", "threadtime"),
    "activity.txt": () => emulator.shell(`dumpsys activity ${APP}`),
    "gfxinfo.txt": () => emulator.shell(`dumpsys gfxinfo ${APP}`),
    "window.txt": () => emulator.shell("dumpsys window windows"),
    "nodes.json": async () => JSON.stringify(await emulator.dump(), null, 1),
    "requests.txt": () => `${requests.join("\n")}\n`,
  })) {
    try {
      writeFileSync(join(dir, file), await read());
    } catch (e) {
      console.log(`       ${file} could not be saved: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
    }
  }
  console.log(`       the screen, its nodes, the app's views and the log at failure ${failure}: ${dir}`);
}
/** The time a wait for the screen goes by: what it took to have the app's window drawn again is not time the app had. */
export const clock = (): number => Date.now() - emulator.redrawMs;

/** Waits until `done`, at most `ms`: whether it came. */
export async function waitUntil(done: () => boolean | Promise<boolean>, ms = 10_000): Promise<boolean> {
  for (const until = clock() + ms; clock() < until; await sleep(300)) if (await done()) return true;
  return done();
}
