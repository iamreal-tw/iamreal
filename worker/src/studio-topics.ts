import { POLITICS_CATEGORY } from "iamreal-protocol/face-categories.ts";
import { type FacesNow, OFFICIAL_CATEGORY, isServerCategory } from "./face-list.ts";

export interface AdminFaces extends FacesNow {
  readonly openTopics: readonly string[];
  readonly missingTopic: readonly string[];
}

/** Curation and default placement stay separate from the submission picker. */
export const mayOpenTopic = (code: string): boolean =>
  !isServerCategory(code) && ![OFFICIAL_CATEGORY, POLITICS_CATEGORY, "default", "row", "curated", "curation", "featured"].includes(code);
