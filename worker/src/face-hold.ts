// A maintainer's ban of a face (GLOSSARY.md, 禁止使用; ADR-0043): what it
// keeps, and what is read of the takedowns and holds from before it.
import type { Face, UnlistReason } from "./face-list.ts";
import { OFFICIAL } from "./generated-id.ts";

/** Pre-designer rows, like official faces, were listed by the admin. */
export const isSubmission = (face: Face): boolean => face.designer !== null && face.designer !== OFFICIAL;

/** The longest reason a maintainer writes to the designer of a banned face. */
export const BAN_REASON_MOST = 240;

/**
 * The reason a maintainer writes for the designer of a banned face: one
 * paragraph of plain text, its runs of white space made one space; null if
 * it is empty or too long.
 */
export function banReasonOf(text: unknown): string | null {
  if (typeof text !== "string") return null;
  const reason = text.replace(/\s+/gu, " ").trim();
  return reason === "" || [...reason].length > BAN_REASON_MOST ? null : reason;
}

/** A face's ban now: its version (0 before any ban), and since when it is banned, with the reason for its designer; null if it is not. */
export interface BanNow {
  readonly version: number;
  readonly banned: { readonly at: string; readonly reason: string | null } | null;
}

/** Who took a face off the list before bans (face_unlistings): read for its history only. */
export type RemovalActor = "designer" | "maintainer" | null;

/** What the admin's history of a face lists: its lines of the public file, each with what it was. */
export interface FaceHistory {
  listings: { time: string; action: "list" | "unlist"; ban?: "ban" | "unban"; removal?: { reason: UnlistReason | null; actor: RemovalActor } }[];
  /** The holds and releases of the takedowns from before bans: kept as they were written. */
  decisions: { time: string; reason: UnlistReason | null; basis: string }[];
}
