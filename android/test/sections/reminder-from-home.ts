// The section reminderFromHome of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { today } from "../tools/backend.ts";
import { NINE, app, dayText, weeksAfter } from "../tools/copy.ts";
import { reminderNames, reminderStored, storedDay } from "../tools/kept.ts";
import { APP, check, emulator } from "../tools/run.ts";
import { press, shot, shows, waitText, wholeScreen } from "../tools/screen.ts";
import { designShot } from "../tools/screenshots.ts";
import { atHome } from "../tools/steps.ts";

/**
 * The reminder set from the home screen (design/copy/app.md, "主畫面"): the first time back from a card proof it is asked about, once;
 * answered 不用, the row says 沒開, in the app opened again too. 提醒我更新 opens the screen of its interval and time, left without
 * saving; again, and 開啟提醒 there sets the defaults and comes back to the home screen, which shows its day.
 */
export async function reminderFromHome(shortId: string): Promise<void> {
  console.log("\nthe home screen: the reminder asked about once, then 提醒我更新");
  await atHome("the home screen", 10_000);
  {
    const s = await wholeScreen();
    await shows(s, "the home screen, the first time back,", [app("home.remind_ask"), app("reminder.turn_on"), app("home.remind_no")]);
    await check(!s.includes(app("home.remind")) && !s.includes(app("home.remind_off")), "the home screen, asking: the question is in the place of the reminder's row");
    await check(await reminderNames() === "", `a card proof done sets no reminder by itself: ${await reminderNames()}`);
    await shot("home-ask");
    await designShot("app-home-ask-phone.png");
  }
  await press(app("home.remind_no"));
  await waitText(app("home.remind_off"), "the reminder's row, after 不用", 10_000);
  await check(!(await wholeScreen()).includes(app("home.remind_ask")) && await reminderNames() === "asked", `不用: the row says 沒開, and the phone keeps only that it was asked about: ${await reminderNames()}`);
  await emulator.shell(`am force-stop ${APP}`);
  await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await atHome("the app opened again, after 不用", 20_000);
  {
    const s = await wholeScreen();
    await check(s.includes(app("home.remind_off")) && !s.includes(app("home.remind_ask")), "the app opened again does not ask about the reminder again");
  }
  await press(app("home.remind"));
  await waitText(app("reminder.how_often"), "the screen of the interval and the time");
  await check(await reminderNames() === "asked", "提醒我更新 stores nothing more of the reminder: the screen of the interval and the time does, on 開啟提醒");
  const next = (weeks: number): string => app("reminder.next", { day: dayText(weeksAfter(today, weeks)), time: NINE });
  {
    await shot("reminder-schedule");
    await designShot("app-reminder-2-schedule-phone.png");
    const s = await wholeScreen();
    await shows(s, "the screen of the interval and the time", [
      app("test_site.mark"), app("reminder.title"), app("reminder.how_often"), app("reminder.weeks_4"), app("reminder.weeks_12"), app("reminder.suggested"),
      app("reminder.weeks_26"), app("reminder.pick_date"), app("reminder.when"), app("reminder.time"), NINE, app("reminder.change"), next(12),
      app("reminder.turn_on"), app("reminder.cancel"),
    ]);
    await check(!s.includes(app("reminder.save")) && !s.includes(app("reminder.turn_off")), "the screen of the interval and the time, with the reminder off, says 開啟提醒, not 儲存 or 關閉提醒");
  }
  // The next reminder follows the interval chosen, from today, on the same day of the week.
  await press(app("reminder.weeks_4"));
  await waitText(next(4), "the next reminder, a month on", 10_000);
  await press(app("reminder.weeks_12"));
  await waitText(next(12), "the next reminder, three months on", 10_000);
  await check(true, "the next reminder follows the interval chosen");
  // Left without saving: the home screen as it was, nothing stored.
  await press(app("reminder.cancel"));
  await atHome("the home screen again, from the screen of the interval and the time", 10_000);
  await check(await reminderNames() === "asked", "the screen of the interval and the time, left with 取消, stores nothing");
  // Again, then 開啟提醒 there as it opens: the defaults (this Android asks nothing before it lets an app notify).
  await press(app("home.remind"));
  await waitText(app("reminder.how_often"), "the screen of the interval and the time, again");
  await press(app("reminder.turn_on"));
  await atHome("the home screen, the reminder on", 10_000);
  await check(await storedDay() === weeksAfter(today, 12), `the phone stores the day of the next reminder: ${await storedDay()}`);
  await check((await wholeScreen()).includes(weeksAfter(today, 12)), "the home screen's row says the day of the next reminder");
  await check(await reminderNames() === "day,interval,on,time", `the phone stores the reminder's four things and nothing else: ${await reminderNames()}`);
  // Opened with the reminder on: 儲存, and the way to turn it off.
  await press(app("home.remind"));
  await waitText(app("reminder.save"), "the screen of the interval and the time, the reminder on");
  await shows(await wholeScreen(), "the screen of the interval and the time, the reminder on,", [next(12), app("reminder.save"), app("reminder.cancel"), app("reminder.turn_off")]);
  await shot("reminder-schedule-on");
  await designShot("app-reminder-2-schedule-on-phone.png");
  await press(app("reminder.cancel"));
  await atHome("the home screen, the reminder left as it was", 10_000);
  await check(!(await reminderStored()).includes(shortId) && !(await reminderStored()).includes("alice"), "the reminder's file has no short ID and no account");
}
