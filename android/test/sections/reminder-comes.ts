// The section reminderComes of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { sleep } from "../emulator.ts";
import { NINE, app, dayText, weeksAfter } from "../tools/copy.ts";
import { reminderNames, reminderStored, storedDay } from "../tools/kept.ts";
import { APP, check, clock, emulator, waitUntil } from "../tools/run.ts";
import { find, press, shot, shows, toTop, visible, waitText, wholeScreen } from "../tools/screen.ts";
import { designShot } from "../tools/screenshots.ts";
import { HOME_GET, HOME_UPDATE, atHome } from "../tools/steps.ts";

/**
 * The app's notification that is up, as the system describes it, or undefined: its record in the list of
 * notifications posted, up to the next record or the end of that list (not the archive of the ones taken away).
 */
async function posted(): Promise<string | undefined> {
  const lines = (await emulator.shell("dumpsys notification --noredact")).split("\n");
  const at = lines.findIndex((l) => /NotificationRecord\(.*pkg=/.test(l) && l.includes(`pkg=${APP} `));
  if (at < 0) return undefined;
  const end = lines.findIndex((l, i) => i > at && (/NotificationRecord\(/.test(l) || /^ {2}m[A-Z]/.test(l)));
  return lines.slice(at, end < 0 ? undefined : end).join("\n");
}

/**
 * Opens the system's panel of notifications, once it is closed: asked to open while it still closes, Android 10 now and then leaves it
 * closed (14 of 48 times, asked 0.12 to 0.24 s after `collapse`; none of 48 once it was closed, #911). Its window is as tall as the status
 * bar when it is closed, and as the screen otherwise.
 */
async function openNotifications(): Promise<void> {
  const closed = async (): Promise<boolean> => {
    const height = /Window\{\S+ \S+ StatusBar\}:[\s\S]*?Requested w=\d+ h=(\d+)/.exec(await emulator.shell("dumpsys window windows"))?.[1];
    if (height === undefined) throw new Error("the system's status bar has no window");
    return Number(height) < (await emulator.size()).height / 2;
  };
  if (!(await waitUntil(closed, 10_000))) throw new Error("the system's panel of notifications did not close");
  await emulator.shell("cmd statusbar expand-notifications");
}

/** Waits for the reminder's notification; returns what the system says of it. */
async function notification(what: string): Promise<string> {
  for (const until = clock() + 60_000; clock() < until; await sleep(500)) {
    const ours = await posted();
    if (ours !== undefined) return ours;
  }
  throw new Error(`${what}: no notification of the app`);
}

/**
 * Moves the emulator's clock (not the back end's) past `date` at 9 in the evening in Taiwan: past the end of the
 * alarm's window (10 minutes, src/main/…/reminder/Phone.kt), so that the system must deliver it now, whatever
 * other alarms it batches it with.
 */
async function eveningOf(date: string): Promise<void> {
  await emulator.shell(`date @${Math.floor(Date.parse(`${date}T21:10:05+08:00`) / 1000)}`);
}

/** The day of the reminder `day`: the notification, 一週後再提醒我 on it, then the notification opening the home screen; then turned off. */
export async function reminderComes(day: string): Promise<void> {
  console.log("\nthe reminder's notification");
  await check(await storedDay() === day, `after the last card proof the reminder is 12 weeks on: ${await storedDay()}`);
  await eveningOf(day);
  {
    const n = await notification("the reminder's day");
    await check(n.includes(`android.title=String (${app("notification.title")})`) && n.includes(`android.text=String (${app("notification.body")})`), "the notification says 該更新島民證明了 and 拿出自然人憑證，花 3 分鐘更新島民證明。");
    await check(n.includes(app("notification.snooze")), "the notification has 一週後再提醒我");
    await check(!n.includes("alice") && !n.includes("bob"), "the notification names no account");
  }
  // The system's own panel: design/screens/ keeps its sketch of it (design/screens/README.md).
  await openNotifications();
  await emulator.tap(await waitText(app("notification.snooze"), "一週後再提醒我 on the notification", 10_000));
  await sleep(2_000);
  await emulator.shell("cmd statusbar collapse");
  await check(await storedDay() === weeksAfter(day, 1), `一週後再提醒我 on the notification: the reminder is 7 days on (${await storedDay()})`);
  await check(await posted() === undefined, "一週後再提醒我 takes the notification away");

  // A week on: the notification opens the home screen, which says it is the reminder.
  const later = weeksAfter(day, 1);
  await eveningOf(later);
  await notification("a week on");
  await openNotifications();
  await emulator.tap(await waitText(app("notification.title"), "the notification a week on", 10_000));
  await waitText(app("from_notification.note"), "the home screen, opened from the notification", 20_000);
  {
    await shot("from-notification");
    await designShot("app-reminder-4-from-notification-phone.png");
    const s = await wholeScreen();
    await shows(s, "the home screen, opened from the notification,", [app("from_notification.note"), app("notification.snooze")]);
    await check(s.includes(HOME_GET) || s.includes(HOME_UPDATE), "opened from the notification: the home screen");
  }
  // Scrolled until the button is the first of the home screen still in sight: what is said in its place is shorter, and was above
  // the screen (#929). The screen goes back to where all of it is.
  await toTop();
  const snoozed = app("from_notification.snoozed", { day: dayText(weeksAfter(later, 1)), time: NINE });
  {
    const bar = (await visible()).find((n) => n.text === app("settings.open"))!.bottom;
    const button = await find((n) => n.text === app("notification.snooze"), "一週後再提醒我 on the home screen");
    await emulator.scrollBy(button.top - bar - 40);
    const nodes = await visible();
    const now = nodes.find((n) => n.text === app("notification.snooze"));
    await check(now !== undefined && !nodes.some((n) => n.text === app("from_notification.note") && n.top > bar), "scrolled: 一週後再提醒我 is still on the screen, the beginning of the note is not");
    const events = await emulator.tapListening(now!);
    await check(events.split("\n").some((e) => e.includes("TYPE_ANNOUNCEMENT") && e.includes(snoozed)), "一週後再提醒我 pressed: a screen reader is told when the reminder comes");
  }
  await waitText(snoozed, "the home screen after 一週後再提醒我", 10_000);
  await sleep(1_000);
  await shot("from-notification-snoozed");
  /** How high the sentence is drawn on the screen: less than it is, were a part of it above the screen. */
  const said = async (): Promise<number> => {
    const n = (await visible()).find((n) => n.text === snoozed);
    return n === undefined ? 0 : n.bottom - n.top;
  };
  const scrolled = await said();
  await check(await storedDay() === weeksAfter(later, 1), `一週後再提醒我 on the home screen: the reminder is 7 days on (${await storedDay()})`);
  // Opened as the notification opens it, and not scrolled: what is under the header stays where it is.
  {
    await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity -f 0x34000000 --ez tw.iamreal.app.FROM_REMINDER true`);
    const button = await waitText(app("notification.snooze"), "the note again", 10_000);
    const boxTop = async (): Promise<number | undefined> => (await visible()).find((n) => n.id === "from-reminder")?.top;
    const before = await boxTop();
    await emulator.tap(button);
    await waitText(snoozed, "the home screen, not scrolled, after 一週後再提醒我", 10_000);
    await sleep(1_000);
    await check(before !== undefined && await boxTop() === before, `一週後再提醒我 pressed on a screen not scrolled: it does not move (${before}, ${await boxTop()})`);
    const whole = await said();
    await check(scrolled > 0 && scrolled === whole, `一週後再提醒我 pressed on a screen scrolled down: the whole sentence is on it (${scrolled} of ${whole} pixels of its height)`);
  }

  // The phone keeps no island proof (everything was withdrawn), and the reminder is on: its row is under the introduction's questions.
  await check((await wholeScreen()).includes(weeksAfter(later, 1)), "the introduction, the reminder on: the row says the next reminder");
  await press(app("home.remind"));
  // Not 關閉提醒, which is the last of that screen: `press` scrolls to it.
  await waitText(app("reminder.how_often"), "the screen of the interval and the time, from the introduction");
  await press(app("reminder.turn_off"));
  await atHome("the home screen, after 關閉提醒", 10_000);
  {
    const s = await wholeScreen();
    await check(!s.includes(app("home.remind")) && !s.includes(app("home.remind_ask")), "the introduction, the reminder off: no row, and nothing asked");
  }
  await check(await reminderNames() === "asked", `turned off, the phone keeps only that it was asked about: ${await reminderStored()}`);
}
