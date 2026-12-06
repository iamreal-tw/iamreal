/** Display-only decisions. The proof log and its published files never ask this policy. */
export type StopCategory = "official_document" | "police_report";
export type DisplayStop = "other" | "account_owner";
export type OwnerChoice = { readonly only: string | null };

export function displayStop(
  category: StopCategory | undefined,
  owner: OwnerChoice | undefined,
  card: string,
): DisplayStop | null {
  if (category === "official_document" || (category === "police_report" && owner?.only !== card)) return "other";
  if (owner !== undefined && owner.only !== card) return "account_owner";
  return null;
}
