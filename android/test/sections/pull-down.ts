// The section pullDown of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { sleep } from "../emulator.ts";
import { KEPT_PREFS, keptFiles } from "../tools/kept.ts";
import { APP, check, emulator } from "../tools/run.ts";
import { visible, waitNode, waitText } from "../tools/screen.ts";
import { asked, failNext } from "../tools/server.ts";
import { HOME_GET, atHome } from "../tools/steps.ts";

/** Pulls the home screen down from its top with one continuous touch. */
export const pull = async (): Promise<void> => {
  const { width, height } = await emulator.size();
  const x = width >> 1;
  const from = Math.round(height * 0.3);
  const middle = Math.round(height * 0.5);
  const to = Math.round(height * 0.7);
  // Android 10's input swipe stops sending MOVE when its duration elapses, even if it spent
  // that time waiting for the app to handle earlier events. Send both moves before lifting (#983).
  await emulator.shell([
    `input motionevent DOWN ${x} ${from}`,
    `input motionevent MOVE ${x} ${middle}`,
    `input motionevent MOVE ${x} ${to}`,
    `input motionevent UP ${x} ${to}`,
  ].join(" && "));
};

/**
 * Pulling down (design/copy/app.md, "主畫面"): card-page asked once, the card stays; the server having no such card any more,
 * everything kept is deleted and the home screen is the introduction again. The files are put back after, for what follows.
 */
export async function pullDown(shortId: string): Promise<void> {
  console.log("\npulling the home screen down");
  await atHome("the home screen", 10_000);
  const pages = (): number => asked.get("POST /api/v1/card-page") ?? 0;
  let before = pages();
  await pull();
  for (let i = 0; i < 100 && pages() === before; i++) await sleep(100);
  if (pages() !== before) await sleep(1_500);
  const nodes = await visible();
  const files = await keptFiles();
  await check(pages() === before + 1, `pulled down: card-page asked once (${pages() - before})`);
  await check(nodes.some((n) => n.id === "home-card"), "pulled down: the card stays");
  await check(files.includes(KEPT_PREFS), "pulled down: what is kept stays");

  // With adb's root, under names the app does not look for, and the owner and the mode they had.
  for (const f of files) await emulator.shell(`cp -p ${f} /data/local/tmp/`);
  failNext.set("POST /api/v1/card-page", { status: 404, code: "proof_unknown", requestId: "5d0b7e3a9c2f4e61" });
  before = pages();
  await pull();
  await waitText(HOME_GET, "the introduction, the server having no such card", 20_000);
  const left = await keptFiles();
  await check(pages() === before + 1 && left.length === 0, `the server has no card page for ${shortId} any more: nothing of it is left on the phone (${JSON.stringify(left)})`);

  await emulator.shell(`am force-stop ${APP}`);
  for (const f of files) {
    const copy = `/data/local/tmp/${f.split("/").at(-1)}`;
    await emulator.shell(`cp -p ${copy} ${f} && restorecon ${f}; rm ${copy}`);
  }
  await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await waitNode((n) => n.id === "home-card", "the home screen with the island proof put back", 20_000);
}
