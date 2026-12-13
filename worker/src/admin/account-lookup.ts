// Only what the account workspace displays. Do not send the full scoped ID,
// the setting ID, notes or the basis of an official stop to the browser.
export type Setting = { only: string | null; date: string };
export type Row = Setting & { username: string };
export type Account = { username: string; setting: Setting | null; visible: string[] };

/** Normalize ASCII before matching the list. The Worker checks the platform format separately. */
export function lookupName(input: string): string | null {
  return /[^\x00-\x7f]/.test(input) ? null : input.replace(/^@/, "").toLowerCase();
}
