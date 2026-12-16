/** Display-only decisions. The proof log and its published files never ask this policy. */
export type StopCategory = "official_document";
export type DisplayStop = "other" | "account_owner";
export type OwnerChoice = { readonly only: string | null };

export function displayStop(
  category: StopCategory | undefined,
  owner: OwnerChoice | undefined,
  card: string,
): DisplayStop | null {
  if (category !== undefined) return "other";
  if (owner !== undefined && owner.only !== card) return "account_owner";
  return null;
}
