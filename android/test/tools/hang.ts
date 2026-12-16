// The last step of a card proof, 放到 Threads, for the card proof flow (../card-proof.ts).
import { sleep } from "../emulator.ts";
import { app, say } from "./copy.ts";
import { onTop } from "./phone.ts";
import { APP, SITE, check, emulator } from "./run.ts";
import { field, find, press, shot, shows, textsOf, toTop, visible, waitScreen, waitText, wholeScreen } from "./screen.ts";
import { designShot } from "./screenshots.ts";
import { THREADS, atHome, step } from "./steps.ts";

/** Back in the app from what it opened outside: where it was left, step 6. */
export const backToHang = async (): Promise<void> => {
  await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  // The step is where it was scrolled to: its first line may be above the screen.
  await find((x) => x.text === step(6), "the app again, still at step 6");
};

/** Back in the app from what it opened outside: the home screen, where it was left. */
export const backHome = async (): Promise<void> => {
  await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await atHome("the app again, still at the home screen", 10_000);
};

/** The link to the card's page on the day the card is at its limit (step 4). */
export const LOOK = say("hang.look", { open_proof: say("done.open_proof") });
const WHY = say("hang.why_single");
/** The button of step 6 that opens the profile: its short words. A screen reader reads done.open_profile, with the account. */
export const OPEN = say("hang.open_threads", { platform: THREADS });
/** The lines under step 6's demonstration, one for each of its parts; the screen shows the one it is at. */
const DEMO_LINES = [
  say("hang.demo_buttons", { platform: THREADS }),
  say("done.step_edit"),
  say("done.step_link"),
  say("done.step_add"),
  say("done.step_paste"),
  say("hang.demo_result"),
];
/** What step 6 says (design/copy/card-proof.md, "6. 掛上去", app), but the link: the two buttons, then 完成. */
export const wholeHang = (_account: string): string[] => [
  say("hang.title_single", { platform: THREADS }),
  WHY,
  say("hang.copy"),
  OPEN,
  say("common.done"),
];
/** What step 6 no longer says (#739, #1000): the heading of the web's second thing, the button to the card's page, the words for a card hung before, 下一步. */
const NOT_ON_HANG = [
  say("hang.part_paste", { platform: THREADS }),
  say("done.open_proof"),
  say("hang.rehang"),
  say("common.next"),
];
/** What no step after the submission says when the server's answer was read and is what step 5 said, nor anything of the web's QR code and computer. */
export const neverAfter = (account: string): string[] => [
  say("done.mismatch"),
  say("done.recorded"),
  say("done.kinds_unreadable"),
  say("done.other_cards", { account }),
  say("done.by_phone"),
  say("done.by_phone_scan"),
  say("done.on_computer"),
  say("done.return_title"),
  say("done.return_note"),
];

/** Where IAMREAL_RECORD_SENSE says to keep a recording of step 2's demonstration, played once from its start to its rest (android/README.md). */
export const RECORD_SENSE = process.env.IAMREAL_RECORD_SENSE;

/** Where IAMREAL_RECORD says to keep a recording of step 6's demonstration, played once from its start (android/README.md). */
const RECORD = process.env.IAMREAL_RECORD;

/**
 * The demonstration of step 6 (design/copy/card-proof.md, "示範"): to a screen reader one element with its one sentence; in its corner
 * small words, 停止播放 while it plays and 再看一次 otherwise. It does not start by itself: 播放教學, in the middle of its first frame, plays it,
 * and the small words are there from then on; 停止播放 goes straight to its last frame.
 * Leaves it stopped, at its last frame. `record`: with IAMREAL_RECORD set, it is played once more from its start and recorded.
 * `name`: the step's, in the name of the screenshot of its first frame, whose two buttons are drawn as the step's own (#1803).
 */
async function demonstration(name: string, record: boolean): Promise<void> {
  const picture = await find((n) => n.id === "hang-demo", "the demonstration of step 6");
  await check(picture.description === say("app_demo.hang"), `step 6's demonstration reads as its one sentence of the copy ("${picture.description.slice(0, 20)}…")`);
  const [start, stop, replay] = [say("app_demo.start"), say("app_demo.stop"), say("app_demo.replay")];
  await field("hang-demo-button-start");
  await sleep(1_000);
  const first = textsOf(await visible());
  await check(first.includes(start) && !first.includes(stop) && !first.includes(replay), "step 6: on the screen, the demonstration waits at its first frame for 播放教學");
  await shot(`step-6-${name}-demo-first-frame`);
  await press(start);
  const playing = await waitScreen(stop, "the demonstration playing", 10_000);
  const words = textsOf(playing);
  await check(!words.includes(start), "step 6: 播放教學 is gone once the demonstration plays");
  await check(words.includes(stop) && !words.includes(replay), "step 6: while the demonstration plays its button says 停止播放");
  await press(stop, playing);
  const stopped = textsOf(await waitScreen(replay, "the demonstration stopped", 10_000));
  await check(stopped.includes(replay) && !stopped.includes(stop), "step 6: 停止播放 stops the demonstration, and its button says 再看一次");
  if (record && RECORD !== undefined) {
    // The emulator's own recording, from the host: the one inside it cannot read the screen (no hardware encoder).
    await emulator.adb("emu", "screenrecord", "start", "--fps", "60", "--bit-rate", "12M", "--time-limit", "40", RECORD);
    await sleep(1_000);
    await press(replay);
    await sleep(23_000);
    await emulator.adb("emu", "screenrecord", "stop");
    await waitText(replay, "the demonstration played to its end", 10_000);
    await check(true, `step 6: the demonstration played to its end by itself, recorded as ${RECORD}`);
  }
}

/**
 * Step 6 (design/copy/card-proof.md, "6. 掛上去", app), where an account is new or changed. `buttons`: presses what opens something outside the app. Leaves step 6 on the screen, from its top.
 */
export async function hangStep(o: { name: string; at: string; shortId: string; account: string; replaces?: boolean; buttons?: boolean; design?: string; record?: boolean }): Promise<void> {
  const link = `${SITE}/p/${o.shortId}`;
  await demonstration(o.name, o.record === true);
  await toTop();
  await shot(`step-6-${o.name}`);
  if (o.design !== undefined) await designShot(o.design);
  const s = await wholeScreen();
  await shows(s, "step 6", [o.at, ...wholeHang(o.account), link, say("app_demo.replay")]);
  await check(s.includes(say("app_new_card.replace_link")) === (o.replaces === true), `step 6 ${o.replaces ? "says that the link of the old card is to be replaced" : "says nothing of an old card's link"}`);
  // The words drawn in the demonstration, and the line under it, are not read: a screen reader gets its one sentence.
  await check(!s.includes(say("app_demo_hang.found")) && !s.includes(say("app_demo_hang.row_bio")), "step 6: what is drawn in the demonstration is not read");
  await check(!DEMO_LINES.some((x) => s.includes(x)), "step 6: the line under the demonstration is not read");
  {
    // As the demonstration's first frame draws them (#1000): 複製連結 on the left, 打開 Threads beside it, both above the
    // demonstration. One look at the screen from the step's top.
    await toTop();
    const now = await visible();
    const copy = now.find((n) => n.id === "hang-copy");
    const open = now.find((n) => n.id === "hang-open");
    const picture = now.find((n) => n.id === "hang-demo");
    if (await check(copy !== undefined && open !== undefined && picture !== undefined, "step 6: the two buttons and the top of the demonstration are on the screen together")) {
      await check(copy!.top === open!.top && copy!.bottom === open!.bottom && copy!.right < open!.left, "step 6: 複製連結 and 打開 Threads are side by side, 複製連結 on the left");
      await check(copy!.right - copy!.left === open!.right - open!.left, "step 6: the two buttons are as wide as each other");
      await check(open!.bottom < picture!.top, "step 6: the two buttons are above the demonstration");
      const told = say("done.open_profile", { account: o.account, platform: THREADS });
      // The words of the button have it, not the button around them (ui/Widgets.kt, Button).
      const words = now.find((n) => n.text === OPEN);
      await check(words?.description === told, `step 6: 打開 Threads reads to a screen reader as "${told}" ("${words?.description}")`);
    }
  }
  await check(!s.includes(app("settings.open")), "step 6 has no 設定 in its header");
  const others = say("done.other_cards", { account: o.account });
  const absent = [...NOT_ON_HANG, say("common.back"), say("done.withdrawn_link"), say("done.share", { platform: THREADS }), app("reminder.title"), app("home.remind_ask"), ...neverAfter(o.account)].filter((x) => o.replaces !== true || x !== others);
  // The old card has the account too, and it is said.
  if (o.replaces === true) await check(s.includes(others), "step 6: the old card has the account too, and it is said");
  for (const a of absent) await check(!s.includes(a), `step 6 does not say "${a.slice(0, 40)}"`);
  if (o.buttons) {
    // From the top, where the whole button is on the screen: after 打開 Threads above, only its lower edge may show under the
    // header, and its label, which says 已複製, not at all.
    await toTop();
    await emulator.tap(await field("hang-copy"));
    await waitText(say("done.copied"), "the button after the link was copied", 10_000);
    await check(true, "step 6: 複製連結 turns into 已複製");
    await press(OPEN);
    await sleep(2_000);
    await check((await onTop()).includes(`dat=https://www.threads.com/${o.account}`), `step 6: 打開 ${o.account} 的 Threads 個人檔案 opens https://www.threads.com/${o.account} outside the app`);
    await backToHang();
  }
  await toTop();
}
