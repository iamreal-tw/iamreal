// What the admin says of display stops, which only the account owners'
// settings make (../display-stops.ts, ADR-0005): the number on the overview,
// and why an account owner's reply was not applied.
import { displayStopsOf } from "../display-stops.ts";
import { proofLogOf } from "../proof-log.ts";

export async function singleChoiceStopCount(env: Env): Promise<number | null> {
  try {
    const store = displayStopsOf(env);
    const usernames = await store.accountsChoosingOneCard();
    if (usernames.length === 0) return 0;
    return await store.countHiddenBySingleChoices(await proofLogOf(env).currentThreadsDeclarations(usernames));
  } catch {
    return null;
  }
}

/** Why an account owner's reply was not applied (`changeFromReply`), as the problem page says it. */
export const REPLY_PROBLEMS = {
  invalid: "請核對島民編號、帳號和依據欄位。",
  missing: "島民編號和帳號必須對應到一張島民證明。請先核對島民證明頁。",
  unchanged: "顯示狀態未變更，請核對目前的設定。",
  not_written: "無法確認公開紀錄已寫入，顯示狀態未變更。請再試一次。",
};
