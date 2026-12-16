// The section atDailyLimit of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { say } from "../tools/copy.ts";
import { LOOK, OPEN, wholeHang } from "../tools/hang.ts";
import { check } from "../tools/run.ts";
import { press, shot, shows, waitText, wholeScreen } from "../tools/screen.ts";
import { anyStep, atHome, pinAndTap, startFromHome, step } from "../tools/steps.ts";

/**
 * With three records of the card today, 更新島民證明 stops at step 4, which is left as it was (design/copy/card-proof.md,
 * "今天已經到了一天的上限"): its sentence, the card's page, and 重新放上連結, which opens step 6 out of the count.
 */
export async function atDailyLimit(account: string): Promise<void> {
  console.log("\n更新島民證明, the card at the day's limit");
  await atHome("the home screen", 10_000);
  await startFromHome();
  await pinAndTap();
  const limit = say("stops.daily_limit", { daily_limit: 3 });
  await waitText(limit, "step 4, the day's limit", 120_000);
  await shot("step-4-limit");
  const s = await wholeScreen();
  await shows(s, "step 4, the day's limit,", [step(2, 2), account, limit, LOOK, say("accounts.restart"), say("hang.rehang")]);
  for (const a of [say("accounts.refresh"), say("accounts.switch"), say("accounts.withdraw", { account }), say("common.next")]) await check(!s.includes(a), `step 4, the day's limit, does not say "${a}"`);
  await press(say("hang.rehang"));
  await waitText(OPEN, "step 6 from the day's limit", 10_000);
  const hang = await wholeScreen();
  await shows(hang, "step 6 from the day's limit,", [...wholeHang(account).filter((x) => x !== say("common.done")), say("accounts.restart"), say("common.back")]);
  await check(!anyStep(hang) && !hang.includes(say("common.done")), "step 6 from the day's limit: no step, no 完成");
  await press(say("common.back"));
  await waitText(limit, "step 4 again, the day's limit", 10_000);
  await press(say("accounts.restart"));
  await atHome("the home screen, after 回到開頭", 20_000);
}
