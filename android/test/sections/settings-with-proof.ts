// The section settingsWithProof of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { sleep } from "../emulator.ts";
import { today } from "../tools/backend.ts";
import { NINE, app, weeksAfter } from "../tools/copy.ts";
import { onTop } from "../tools/phone.ts";
import { APP, SITE, check, emulator } from "../tools/run.ts";
import { field, press, pressBar, shot, shows, waitText, wholeScreen } from "../tools/screen.ts";
import { designShot } from "../tools/screenshots.ts";
import { atHome } from "../tools/steps.ts";

/** The settings (design/copy/app.md, "設定"), with an island proof kept, and nothing of the reminder that is on. Back at the home screen. */
export async function settingsWithProof(): Promise<void> {
  console.log("\nthe settings");
  await pressBar(app("settings.open"));
  await waitText(app("settings.back"), "the settings");
  {
    await shot("settings");
    await designShot("app-settings-phone.png");
    const s = await wholeScreen();
    await shows(s, "the settings", [
      app("test_site.mark"), app("settings.title"), app("settings.about"), app("settings.version"), app("settings.faq"),
      app("settings.terms"), app("settings.privacy"), app("settings.proof"), app("settings.switch_account"), app("settings.switch_account_now", { account: "@alice" }), app("settings.withdraw", { account: "@alice" }), app("settings.withdraw_means"), app("settings.forget"),
    ]);
    await check(!s.some((x) => x.includes("提醒") || x.includes(weeksAfter(today, 12)) || x.includes(NINE)), "the settings say nothing of the reminder");
    await check((await field("version")).text === "dev", `the settings show the build's version: ${(await field("version")).text}`);
  }
  await press(app("settings.faq"));
  await sleep(2_000);
  await check((await onTop()).includes(`dat=http://${SITE}/faq`), "the settings: 常見問題 opens the site's /faq in the browser");
  await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await press(app("settings.terms"));
  await sleep(2_000);
  await check((await onTop()).includes(`dat=http://${SITE}/terms`), "the settings: 使用條款 opens the site's /terms in the browser");
  await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await pressBar(app("settings.back"));
  await atHome("the home screen again, from the settings", 10_000);
  await check(true, "the settings: 返回 goes back to the home screen");
}
