// The settings' rows for the island proof the phone keeps, for the card proof flow (../card-proof.ts).
import { app } from "./copy.ts";
import { press, pressBar, shows, waitText, wholeScreen } from "./screen.ts";
import { atHome } from "./steps.ts";

/** The rows of the settings with an island proof kept for [account] (design/copy/app.md, "設定"). */
export function keptRows(account: string): string[] {
  return [app("settings.proof"), app("settings.switch_account"), app("settings.switch_account_now", { account }), app("settings.new_card"), app("settings.new_card_means"), app("settings.withdraw", { account }), app("settings.withdraw_means"), app("settings.forget")];
}

/** From the home screen into the settings, which show the island proof of `account`, and `row` pressed there. */
export async function pressInSettings(account: string, row: string): Promise<void> {
  await atHome("the home screen", 10_000);
  await pressBar(app("settings.open"));
  await waitText(app("settings.back"), "the settings");
  await shows(await wholeScreen(), "the settings with an island proof,", keptRows(account));
  await press(row);
}
