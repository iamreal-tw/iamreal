import type { Face } from "../face-list.ts";
import { OFFICIAL } from "../generated-id.ts";
import { html } from "./html.ts";

/** The public page of a face's code, whether it is listed now or was listed before. */
export const facePagePath = (code: string): string => `/faces/${code}`;

export function designerCredit({ credit, designer }: Pick<Face, "credit" | "designer">) {
  return html`<a href="/designers/${designer ?? OFFICIAL}">${credit}</a>`;
}
