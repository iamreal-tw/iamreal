// Only what the account workspace displays. Do not send the full scoped ID,
// the setting ID, notes or the basis of an official stop to the browser.
export type Setting = { only: string | null; date: string };
export type Row = Setting & { username: string; source: "reply" | "manual" };
export type Account = { username: string; setting: Setting | null; visible: string[] };

export type Selection = { choice: "none" | "clear" } | { choice: "only"; only: string };
export type Current = { before: Account; source: Row["source"] | null };
export type Impact = Current & {
  choice: Selection["choice"]; after: string[];
  hidden: string[]; shown: string[]; limited: string[];
  selected: string | null; selectedAbsent: boolean;
  previousAbsent: boolean; declarations: number; available: boolean; version: string; pending: boolean;
};
export type Review = Impact & { url: string; saved?: string; date?: string };

/** Normalize ASCII before matching the list. The Worker checks the platform format separately. */
export function lookupName(input: string): string | null {
  return /[^\x00-\x7f]/.test(input) ? null : input.replace(/^@/, "").toLowerCase();
}
