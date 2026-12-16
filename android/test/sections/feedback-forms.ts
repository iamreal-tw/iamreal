// The section feedbackForms of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Node, sleep } from "../emulator.ts";
import { PHOTO_CAMERA, holds, jpegMarkers, jpegSize, noisePng, photo } from "../photo.ts";
import { toBackend } from "../tools/backend.ts";
import { app, say } from "../tools/copy.ts";
import { APP, DEV_BUILD, check, clock, emulator, out } from "../tools/run.ts";
import { field, hideKeyboard, press, pressBar, shot, shows, textsOf, visible, waitNode, waitScreen, waitText, wholeScreen } from "../tools/screen.ts";
import { failNext } from "../tools/server.ts";
import { atHome, getToSign, pinAndTap } from "../tools/steps.ts";

// 4½. The feedback form (#618) -------------------------------------------------------

/**
 * The pictures the test chooses, on the emulator where the system's choice of files lists them (its Downloads): the
 * photo that is sent, a tall one, and noise that takes the app a while to make anew.
 */
const PHOTO_FILE = "iamreal-photo.jpg";
const TALL_FILE = "iamreal-tall.jpg";
const NOISE_FILES = ["iamreal-noise-1.png", "iamreal-noise-2.png"];
/** Named a PNG, which it is not: it cannot be attached. */
const NOT_PICTURE_FILE = "iamreal-not-a-picture.png";

/**
 * Chooses `files` in the system's choice of files (Android 10 has no photo picker), from 選擇截圖: one with a tap; several
 * with a long press on the first, a tap on each of the others, then its SELECT.
 */
async function choose(files: string[]): Promise<void> {
  await press(app("feedback.pick"));
  // It opens where it was left: its recent images (which do not list a file pushed by adb), or its Downloads.
  const isFile = (file: string) => (n: Node): boolean => n.description.startsWith(`${file},`);
  const opened = await waitNode((n) => isFile(files[0]!)(n) || n.description === "Show roots", "the system's choice of files");
  if (!isFile(files[0]!)(opened)) {
    await sleep(1_000);
    if (!(await visible()).some(isFile(files[0]!))) {
      await emulator.tap(opened);
      await emulator.tap(await waitText("Downloads", "its Downloads"));
    }
  }
  const [first, ...others] = files;
  if (others.length === 0) {
    await emulator.tap(await waitNode(isFile(first!), `${first} in its Downloads`));
    return;
  }
  await emulator.longPress(await waitNode(isFile(first!), `${first} in its Downloads`));
  await waitText("1 selected", "the first file selected", 10_000);
  for (const file of others) await emulator.tap(await waitNode(isFile(file), `${file} in its Downloads`));
  await waitText(`${files.length} selected`, `the ${files.length} files selected`, 10_000);
  await emulator.tap(await waitText("SELECT", "its SELECT", 10_000));
}

/** The soft grey of a cell (`--soft`), and the grey of the test's photos. */
const SOFT: [number, number, number] = [0xf6, 0xf7, 0xf7];
const GREY: [number, number, number] = [128, 128, 128];
const near = (a: [number, number, number], b: [number, number, number]): boolean => a.every((v, i) => Math.abs(v - b[i]!) <= 12);

/** What a thumbnail shows: a grey photo, wide or tall, as the screen shows it, or something else (the noise). */
async function shape(n: Node): Promise<"wide" | "tall" | "other"> {
  const px = await emulator.pixels();
  const inset = Math.round((n.right - n.left) * 0.04);
  if (!near(px.at(n.x, n.y), GREY)) return "other";
  if (near(px.at(n.x, n.top + inset), SOFT)) return "wide";
  if (near(px.at(n.left + inset, n.y), SOFT)) return "tall";
  return "other";
}

/**
 * The thumbnail of a grey photo, `wide` or tall, as the screen shows it: the whole photo as large as fits in the square,
 * its middle and both its ends grey, the cell's soft grey on the two sides it does not fill (design/copy/feedback.md,
 * "選好的截圖").
 */
async function fitted(n: Node, wide: boolean, what: string): Promise<void> {
  const px = await emulator.pixels();
  const side = n.right - n.left;
  const inset = Math.round(side * 0.04);
  const middle = px.at(n.x, n.y);
  const ends = wide ? [px.at(n.left + inset, n.y), px.at(n.right - inset, n.y)] : [px.at(n.x, n.top + inset), px.at(n.x, n.bottom - inset)];
  const sides = wide ? [px.at(n.x, n.top + inset), px.at(n.x, n.bottom - inset)] : [px.at(n.left + inset, n.y), px.at(n.right - inset, n.y)];
  await check(Math.abs(n.bottom - n.top - side) <= 2, `${what}: the thumbnail is a square (${side}×${n.bottom - n.top})`);
  await check(near(middle, GREY) && ends.every((p) => near(p, GREY)), `${what}: the photo, whole, from one side of the square to the other (${JSON.stringify([middle, ...ends])})`);
  await check(sides.every((p) => near(p, SOFT)), `${what}: the soft grey on the two other sides, nothing cut off (${JSON.stringify(sides)})`);
}

/** The cells' names, as a screen reader reads them, first to last: 截圖 1, 移除截圖 1, …, and 處理中. */
const cellNames = (nodes: Node[]): string[] =>
  nodes
    .filter((n) => /^feedback-(shot|remove|making)-/.test(n.id))
    // By cell, left to right (移除 is a little wider than its thumbnail), then top to bottom.
    .sort((a, b) => (Math.abs(a.x - b.x) > 20 ? a.x - b.x : a.top - b.top))
    .map((n) => n.description || n.text);

/** A feedback the back end kept, and its screenshots (web/test/app-backend.ts, `GET /__app-test/feedback`). */
interface Kept {
  key: string;
  feedback: Record<string, unknown>;
  screenshots: { type: string; base64: string }[];
}

async function keptFeedback(): Promise<Kept[]> {
  const res = await toBackend("GET", "/__app-test/feedback");
  if (res.status !== 200) throw new Error(`reading the feedback kept: HTTP ${res.status}`);
  return JSON.parse(res.text) as Kept[];
}

/** The form's sentences, as design/copy/app.md has them, top to bottom, 往來信件和 AI 業者的保存期限 closed; the count's and the request ID's apart. */
const FORM = [
  ...["title", "intro", "message", "message_note", "email", "email_note", "screenshots", "pick", "screenshots_note", "kept", "kept_more", "send"].map((k) => app(`feedback.${k}`)),
];

/** What 往來信件和 AI 業者的保存期限 opens to (design/copy/feedback.md, "頁面"). */
const KEPT_OPENED = [app("feedback.kept_ai"), app("feedback.kept_yours", { privacy: app("feedback.privacy") })];

/**
 * Slows the app's thread that makes screenshots anew (named `feedback`, made at the first choice), so that a cell is
 * 處理中 for long enough to be read off the screen: that thread at the lowest priority, every core of the emulator kept
 * busy by loops of a priority below the app's other threads, which go on as they were. Gives back what stops it.
 */
async function slowMaking(): Promise<() => Promise<void>> {
  const pid = (await emulator.shell(`pidof ${APP}`)).trim();
  const tid = (await emulator.shell(`ps -T -o TID,CMD -p ${pid}`)).split("\n").map((l) => l.trim().split(/\s+/)).find((f) => f[1] === "feedback")?.[0];
  if (tid === undefined) throw new Error("the app has no thread named feedback");
  await emulator.shell(`renice -n 19 -p ${tid}`);
  const cores = Number((await emulator.shell("nproc")).trim());
  const loops = (await emulator.shell(`for i in $(seq ${2 * cores}); do nohup nice -n 5 sh -c 'while :; do :; done' >/dev/null 2>&1 & echo $!; done`)).trim().split(/\s+/);
  return async () => {
    await emulator.shell(`kill ${loops.join(" ")}`);
    await emulator.shell(`renice -n -19 -p ${tid}`);
  };
}

/**
 * What the back end kept of the feedback just sent: the one more than `before` (the keys kept before it; two in the same
 * second are listed by their keys, not by when they came). Checked to be the text, the email and the device's fields only.
 */
async function lastKept(before: Set<string>, where: string, message: string, email: string | null, device: Record<string, string>): Promise<Kept | undefined> {
  const added = (await keptFeedback()).filter((k) => !before.has(k.key));
  if (!await check(added.length === 1, `${where}: the back end kept the feedback, one more (${added.length})`)) return undefined;
  const k = added[0]!;
  const f = k.feedback;
  await check(JSON.stringify(Object.keys(f).sort()) === JSON.stringify(["device", "email", "message", "received"]), `${where}: what was kept is the time, the text, the email and the device: ${JSON.stringify(Object.keys(f))}`);
  await check(f.message === message && f.email === email, `${where}: the text and the email as written: ${JSON.stringify([f.message, f.email])}`);
  const sorted = (o: unknown): string => JSON.stringify(Object.entries(o as Record<string, string>).sort());
  await check(sorted(f.device) === sorted(device), `${where}: the device's fields are the counts' (no app version for \`dev\`, its build number): ${JSON.stringify(f.device)}`);
  // No card proof device ID, attempt ID or other ID of 32 hexadecimal digits (ADR-0041, "不和過卡連起來").
  await check(!/[0-9a-f]{32}/.test(JSON.stringify(f)), `${where}: no ID of 32 hexadecimal digits in what was kept`);
  return k;
}

/**
 * The feedback form (design/copy/app.md, "意見回饋"): from the settings' 提供回饋, with a large photo with a place and a
 * camera in its EXIF, chosen in the system's choice of files (Android 10 has no photo picker); and from a card proof that
 * stopped at step 3 with an error and a request ID, its 回報問題, with that ID as the text's first line. Each is sent to
 * the back end, which keeps it. Starts and ends at the home screen.
 */
export async function feedbackForms(): Promise<void> {
  console.log("\nthe feedback form: from the settings with a photo, and from a card proof that stopped with a request ID");
  const keys = async (): Promise<Set<string>> => new Set((await keptFeedback()).map((k) => k.key));
  const keptBefore = await keys();
  const release = (await emulator.shell("getprop ro.build.version.release")).trim();
  const model = (await emulator.shell("getprop ro.product.model")).trim();
  // The fake build's version, `dev`, is no version and is left out; its build number, the development build's, is sent (docs/api/feedback.md, "A build number").
  const device = { client: "android", os_version: release, app_build: DEV_BUILD, model };
  const big = photo(4000, 3000, 25.0478, 121.5319);
  await check(holds(big, "Exif") && holds(big, PHOTO_CAMERA) && jpegMarkers(big).includes(0xe1) && jpegSize(big).width === 4000, "the photo chosen has a place and a camera in its EXIF, and is 4,000 pixels wide");
  mkdirSync(out, { recursive: true });
  const noise = noisePng(4000, 4000);
  for (const [file, bytes] of [[PHOTO_FILE, big], [TALL_FILE, photo(1200, 2000, 25.0478, 121.5319)], ...NOISE_FILES.map((f) => [f, noise] as const), [NOT_PICTURE_FILE, new TextEncoder().encode("not a picture")] as const] as const) {
    writeFileSync(join(out, file), bytes);
    await emulator.adb("push", join(out, file), `/sdcard/Download/${file}`);
    await emulator.shell(`am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/${file}`);
  }

  // From the settings.
  await atHome("the home screen");
  await pressBar(app("settings.open"));
  await waitText(app("settings.back"), "the settings");
  {
    const s = await wholeScreen();
    await check(![app("settings.proof"), app("settings.switch_account"), app("settings.forget")].some((r) => s.includes(r)), "the settings without an island proof kept have none of its rows");
  }
  await press(app("settings.feedback"));
  await waitText(app("feedback.title"), "the feedback form, from the settings", 10_000);
  await shot("feedback");
  {
    const s = await wholeScreen();
    await shows(s, "the feedback form", [...FORM, app("feedback.count", { count: 0 })]);
    await check(!KEPT_OPENED.some((t) => s.includes(t)), "the feedback form: 往來信件和 AI 業者的保存期限 is closed");
    await press(app("feedback.kept_more"));
    await shows(await wholeScreen(), "the feedback form, 往來信件和 AI 業者的保存期限 opened,", KEPT_OPENED);
    await shot("feedback-kept-opened");
    // Closed again: what follows wants 送出 near the cells.
    await press(app("feedback.kept_more"));
    const closed = await wholeScreen();
    await check(!KEPT_OPENED.some((t) => closed.includes(t)), "the feedback form: 往來信件和 AI 業者的保存期限 closed again");
    // What is sent of the phone is not listed: the privacy page says it (app.md, "意見回饋").
    await check(!s.includes(model), `the feedback form: the phone's model is not shown (${model})`);
    await check(!s.includes(app("feedback.request_note")), "the feedback form, from the settings: no sentence of a request ID");
    await check((await field("feedback-message")).text === "", "the feedback form, from the settings: the box is empty");
    await check(!(await field("feedback-send")).enabled, "the feedback form: nothing written, 送出 cannot be pressed");
  }
  // Written first: then 送出 cannot be pressed only for a screenshot 處理中.
  const MESSAGE = "step_3_keeps_turning";
  await emulator.tap(await field("feedback-message"));
  await emulator.type(MESSAGE);
  // The keyboard down first: with it up, the email's field can be behind it, and a swipe to scroll lands on the keyboard.
  await hideKeyboard();
  await check((await field("feedback-send")).enabled, "written: 送出 can be pressed");
  // One that cannot be attached: its cell goes, and the sentence of why is above 送出 (design/copy/feedback.md, "附上截圖時").
  await choose([NOT_PICTURE_FILE]);
  const wrongType = await waitScreen(app("feedback.screenshot_type"), "the sentence of a file that is not a picture", 20_000);
  const cellsOnError = cellNames(wrongType);
  await check(cellsOnError.length === 0, `a file that is not a picture: no cell (${JSON.stringify(cellsOnError)})`);
  // The screenshots chosen (design/copy/feedback.md, "選好的截圖"): first three at once, the two noises and the tall photo.
  // A cell each, in the order chosen, 處理中 until it is made anew, each in turn. A noise takes the app a while, and the
  // third cell waits for both: 處理中, no 移除, one of the three (選擇截圖 cannot be pressed), and 送出 cannot be pressed.
  const named = (n: number): string[] => [app("feedback.screenshot", { number: n }), app("feedback.remove_screenshot", { number: n })];
  // From the bottom of the form, so that 送出 is near the cells.
  await wholeScreen();
  const fast = await slowMaking();
  try {
    await choose([...NOISE_FILES, TALL_FILE]);
    let v = await visible();
    await check(!textsOf(v).includes(app("feedback.screenshot_type")), "chosen again: the sentence goes");
    for (const until = clock() + 10_000; !v.some((n) => n.id === "feedback-making-3") && clock() < until; ) v = await visible();
    await check(v.some((n) => n.id === "feedback-making-3" && n.text === app("feedback.making")), `the third cell says 處理中 (${JSON.stringify(textsOf(v))})`);
    await check(v.some((n) => n.id === "feedback-making-3") && !v.some((n) => n.id === "feedback-remove-3"), "a cell 處理中 has no 移除");
    // While it is 處理中: from the same reading of the screen, or found below it.
    const send = v.find((n) => n.id === "feedback-send") ?? await field("feedback-send");
    const pick = v.find((n) => n.id === "feedback-pick") ?? await field("feedback-pick");
    // Found again after them (find() scrolls to it, or stops the test when it is gone): they were read while it was 處理中.
    await field("feedback-making-3");
    await check(send !== undefined && !send.enabled, `a screenshot 處理中: 送出 cannot be pressed (${send === undefined ? "not on the screen" : send.enabled ? "enabled" : "disabled"})`);
    await check(pick !== undefined && !pick.enabled, `three cells, one of them 處理中: 選擇截圖 cannot be pressed (${pick === undefined ? "not on the screen" : pick.enabled ? "enabled" : "disabled"})`);
  } finally {
    await fast();
  }
  for (const n of [1, 2, 3]) await waitNode((m) => m.description === app("feedback.screenshot", { number: n }), `the thumbnail of cell ${n}`, 60_000);
  await check((await field("feedback-send")).enabled, "every screenshot made anew: 送出 can be pressed");
  /** What each cell's thumbnail shows, first to last: the test knows the screenshots by it. */
  const shapes = async (count: number): Promise<string[]> => {
    const order: string[] = [];
    for (let n = 1; n <= count; n++) order.push(await shape(await field(`feedback-shot-${n}`)));
    return order;
  };
  /** Each thumbnail of a photo, whole in its square. */
  const allFitted = async (order: string[], when: string): Promise<void> => {
    for (const [i, kind] of order.entries()) if (kind !== "other") await fitted(await field(`feedback-shot-${i + 1}`), kind === "wide", `${when}, the ${kind} photo, cell ${i + 1}`);
  };
  {
    const names = cellNames(await visible());
    await check(JSON.stringify(names) === JSON.stringify([1, 2, 3].flatMap(named)), `three cells, read as 截圖 1 to 3 and 移除截圖 1 to 3 (${JSON.stringify(names)})`);
    await check((await field("feedback-remove-1")).text === app("feedback.remove"), "移除 says 移除");
    const cells: Node[] = [];
    for (const n of [1, 2, 3]) cells.push(await field(`feedback-shot-${n}`));
    const within2px = (a: number, b: number): boolean => Math.abs(a - b) <= 2;
    await check(cells.every((c) => within2px(c.top, cells[0]!.top) && within2px(c.right - c.left, cells[0]!.right - cells[0]!.left)), `the three cells are in one row, of one size (${JSON.stringify(cells.map((c) => [c.left, c.top, c.right, c.bottom]))})`);
    await check(!(await field("feedback-pick")).enabled, "three screenshots: 選擇截圖 cannot be pressed");
    const order = await shapes(3);
    await check(JSON.stringify(order) === JSON.stringify(["other", "other", "tall"]), `in the order chosen: the two noises, then the tall photo (${JSON.stringify(order)})`);
    await allFitted(order, "three chosen at once");
  }
  // 移除 the first: those after it move up and are numbered again; the focus goes to 選擇截圖, which can be pressed again.
  await emulator.tap(await field("feedback-remove-1"));
  const afterFirst = await waitScreen((nodes) => nodes.some((n) => n.id === "feedback-pick" && n.enabled), "選擇截圖, after 移除", 10_000);
  const firstNames = cellNames(afterFirst);
  await check(JSON.stringify(firstNames) === JSON.stringify([1, 2].flatMap(named)), `移除 the first: two cells, numbered again (${JSON.stringify(firstNames)})`);
  await check(afterFirst.find((n) => n.id === "feedback-pick")?.focused === true, "移除: the focus is on 選擇截圖");
  const firstShapes = await shapes(2);
  await check(JSON.stringify(firstShapes) === JSON.stringify(["other", "tall"]), `移除 the first: the other noise and the tall photo are left (${JSON.stringify(firstShapes)})`);
  // One more, the photo that is sent: after the others.
  await choose([PHOTO_FILE]);
  await waitNode((m) => m.description === app("feedback.screenshot", { number: 3 }), "the photo's thumbnail, cell 3", 60_000);
  await shot("feedback-screenshots");
  {
    const order = await shapes(3);
    await check(JSON.stringify(order) === JSON.stringify(["other", "tall", "wide"]), `one more: after the others (${JSON.stringify(order)})`);
    await allFitted(order, "one more");
    const s = await wholeScreen();
    await check(![PHOTO_FILE, TALL_FILE, ...NOISE_FILES].some((f) => s.some((t) => t.includes(f))), "the form does not show the files' names");
  }
  // 移除 the one in the middle, then the first: the photo that is sent is the one left, 截圖 1.
  await emulator.tap(await field("feedback-remove-2"));
  const afterMiddle = await waitScreen((nodes) => cellNames(nodes).length === 4, "two cells after removing the middle one", 10_000);
  const middleNames = cellNames(afterMiddle);
  await check(JSON.stringify(middleNames) === JSON.stringify([1, 2].flatMap(named)) && JSON.stringify(await shapes(2)) === JSON.stringify(["other", "wide"]), `移除 the middle one: the noise and the photo, numbered again (${JSON.stringify(middleNames)})`);
  await emulator.tap(await field("feedback-remove-1"));
  const afterLast = await waitScreen((nodes) => cellNames(nodes).length === 2, "one cell after removing the first", 10_000);
  const lastNames = cellNames(afterLast);
  await check(JSON.stringify(lastNames) === JSON.stringify(named(1)), `移除 the first: one cell, 截圖 1 (${JSON.stringify(lastNames)})`);
  await allFitted(await shapes(1), "the one left");
  await check(JSON.stringify(await shapes(1)) === JSON.stringify(["wide"]), "the one left is the photo that is sent");
  // An email not in its form is said before sending.
  await emulator.tap(await field("feedback-email"));
  await emulator.type("alice");
  await hideKeyboard();
  await check((await field("feedback-count")).text === app("feedback.count", { count: MESSAGE.length }), `the count is the text's: ${(await field("feedback-count")).text}`);
  await press(app("feedback.send"));
  await waitText(app("feedback.email_invalid"), "the sentence of an email not in its form", 10_000);
  await check((await keys()).size === keptBefore.size, "an email not in its form: nothing sent");
  await emulator.tap(await field("feedback-email"));
  await emulator.type("@example.com");
  await hideKeyboard();
  await press(app("feedback.send"));
  const received = await waitScreen(app("feedback.received"), "收到了, after 送出", 30_000);
  await shot("feedback-received");
  await check(!textsOf(received).includes(app("feedback.send")), "received: the form is replaced by the one sentence");
  const fromSettings = await lastKept(keptBefore, "from the settings", MESSAGE, "alice@example.com", device);
  if (fromSettings !== undefined && await check(fromSettings.screenshots.length === 1, `one screenshot kept: ${fromSettings.screenshots.length}`)) {
    const kept = Buffer.from(fromSettings.screenshots[0]!.base64, "base64");
    const size = jpegSize(kept);
    await check(fromSettings.screenshots[0]!.type === "image/jpeg" && kept[0] === 0xff && kept[1] === 0xd8, "the screenshot kept is a JPEG");
    await check(!jpegMarkers(kept).includes(0xe1) && !holds(kept, "Exif") && !holds(kept, PHOTO_CAMERA), `the screenshot kept has no EXIF, neither the place nor the camera (its segments: ${jpegMarkers(kept).map((m) => m.toString(16)).join(" ")})`);
    await check(size.width === 2000 && size.height === 1500 && kept.length <= 1_048_576, `the screenshot kept is 2,000 pixels on its long side, and 1 MiB at most: ${size.width}×${size.height}, ${kept.length} bytes`);
  }
  // 返回: the settings; 返回: the home screen.
  await pressBar(app("settings.back"));
  await waitText(app("settings.feedback"), "the settings, after 返回", 10_000);
  await pressBar(app("settings.back"));
  await atHome("the home screen, after 返回", 10_000);

  // From a card proof that stopped: 感應卡片's card state answered with an error, with a request ID.
  const REQUEST_ID = "3f9c2a7e5b1d4c80";
  await getToSign();
  // The app does not keep the system from taking a picture of the screen, even of the PIN's step (ADR-0041).
  {
    const ours = (await emulator.shell("dumpsys window windows")).split(/\n(?=  Window #)/).filter((w) => w.includes(`${APP}/tw.iamreal.app.MainActivity`));
    await check(ours.length > 0 && ours.every((w) => /\bfl=/.test(w) && !/\bSECURE\b/.test(w)), "the PIN's step: the app's window is not FLAG_SECURE, so a screenshot can be taken");
  }
  failNext.set("POST /api/v1/card-state", { status: 500, code: "internal", requestId: REQUEST_ID });
  await pinAndTap();
  const idLine = say("stops.request_id", { request_id: REQUEST_ID });
  await waitText(idLine, "感應卡片: the request ID of the card state that failed", 60_000);
  await shot("feedback-from-stop");
  {
    const s = await wholeScreen();
    const at = (t: string): number => s.indexOf(t);
    await shows(s, "感應卡片, the card state failed,", [say("stops.server_unreadable", { code: "internal" }), idLine, say("stops.report"), say("app_read.pin_again")]);
    await check(at(say("stops.server_unreadable", { code: "internal" })) < at(idLine) && at(idLine) < at(say("stops.report")) && at(say("stops.report")) < at(say("app_read.pin_again")), "感應卡片: the sentence, the request ID, 回報問題, then the button");
  }
  await press(say("stops.report"));
  await waitText(app("feedback.title"), "the feedback form, from 回報問題", 10_000);
  const first = `${app("feedback.request_line", { request_id: REQUEST_ID })}\n\n`;
  {
    const s = await wholeScreen();
    await shows(s, "the feedback form, from 回報問題,", [app("feedback.request_note")]);
    await check((await field("feedback-message")).text.startsWith(app("feedback.request_line", { request_id: REQUEST_ID })), `the text's first line is the request ID: ${JSON.stringify((await field("feedback-message")).text)}`);
  }
  await hideKeyboard();
  const keptThen = await keys();
  await press(app("feedback.send"));
  await waitText(app("feedback.received"), "收到了, from 回報問題", 30_000);
  // The request ID is in the text only: what was kept has no other member, no other ID.
  await lastKept(keptThen, "from 回報問題", first, null, device);
  // 返回: 感應卡片 as it stopped. The system's back: from the beginning, then the home screen.
  await pressBar(app("settings.back"));
  await waitText(idLine, "感應卡片 as it stopped, after 返回", 10_000);
  await emulator.shell("input keyevent KEYCODE_BACK");
  await waitNode((n) => n.id === "card-start", "感應卡片, after the system's back", 20_000);
  await emulator.shell("input keyevent KEYCODE_BACK");
  await atHome("the home screen, after the system's back", 10_000);
}
