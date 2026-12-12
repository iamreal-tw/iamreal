import type { Face, UnlistReason } from "./face-list.ts";
import { OFFICIAL } from "./generated-id.ts";

/** Pre-designer rows, like official faces, were listed by the admin. */
export const isSubmission = (face: Face): boolean => face.designer !== null && face.designer !== OFFICIAL;

export type Violation = Exclude<UnlistReason, "designer_request" | "curation" | "technical">;
export const isViolation = (reason: UnlistReason): reason is Violation =>
  reason !== "designer_request" && reason !== "curation" && reason !== "technical";

export const BASIS_LIMIT = 240;
export interface DecisionForm {
  readonly version: string | null;
  readonly basis: string | null;
  readonly action: string | null;
}

/** Null reason records an explicit release. Only the admin sees the basis. */
export type Decision = {
  id: number;
  reason: UnlistReason | null;
  basis: string;
};

export const held = (decision: Decision | undefined): boolean =>
  decision != null && decision.reason !== null && isViolation(decision.reason);
