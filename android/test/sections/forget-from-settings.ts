// The section forgetFromSettings of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { sleep } from "../emulator.ts";
import { app } from "../tools/copy.ts";
import { KEPT_IMAGE, KEPT_PREFS, keptFiles } from "../tools/kept.ts";
import { check, emulator } from "../tools/run.ts";
import { press, pressBar, shot, shows, textsOf, visible, waitText, wholeScreen } from "../tools/screen.ts";
import { keptRows, pressInSettings } from "../tools/settings.ts";
import { HOME_GET } from "../tools/steps.ts";

/**
 * 讓這支手機忘記這張島民證明 in the settings, which show [account]: it asks first, and then nothing of it is left, on the phone or
 * in the app; the rows are gone, and behind the settings is the introduction.
 */
export async function forgetFromSettings(account: string): Promise<void> {
  console.log("\nthe settings: 讓這支手機忘記這張島民證明");
  const rows = keptRows(account);
  await pressInSettings(account, app("settings.forget"));
  await waitText(app("settings.forget_title"), "the question before forgetting", 10_000);
  await shows(textsOf(await visible()), "the question before forgetting,", [app("settings.forget_body"), app("settings.forget_confirm"), app("settings.forget_cancel")]);
  await press(app("settings.forget_cancel"));
  await sleep(1_000);
  await check((await keptFiles()).includes(KEPT_PREFS), "取消: the island proof is still kept");
  await press(app("settings.forget"));
  await waitText(app("settings.forget_confirm"), "the question before forgetting", 10_000);
  const partial = KEPT_IMAGE + ".part";
  await emulator.shell(`mkdir ${partial} && touch ${partial}/test-file`);
  try {
    await press(app("settings.forget_confirm"));
    await waitText(app("settings.forget_failed"), "forgetting can be retried after a failed deletion");
    await shot("forget-failed");
  } finally {
    await emulator.shell(`rm ${partial}/test-file && rmdir ${partial}`);
  }
  await press(app("settings.forget_confirm"));
  await sleep(1_500);
  await check((await keptFiles()).length === 0, `忘記: nothing of the island proof is left on the phone (${JSON.stringify(await keptFiles())})`);
  const s = await wholeScreen();
  await check(!rows.some((r) => s.includes(r)), "忘記: the settings no longer show the island proof's rows");
  await pressBar(app("settings.back"));
  await waitText(HOME_GET, "the introduction, after 忘記", 10_000);
  const after = await wholeScreen();
  await check(!after.some((t) => t.includes(account)), `忘記: ${account} is gone from the app (${JSON.stringify(after.slice(0, 8))})`);
}
