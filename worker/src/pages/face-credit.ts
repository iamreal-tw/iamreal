// The line under a proof card (design/copy/proof-page.md, section 1, 署名).
import { type ReactElement, createElement as h } from "react";
import { designerCredit, facePagePath } from "./face-links.ts";
import { type CardFace, isPicture } from "./proof-card.ts";
import { raw } from "./react.ts";

/** The face's name and attribution, each linking to its own page; none for a face this code draws. */
export function faceCredit(face: CardFace): ReactElement | null {
  if (!isPicture(face)) return null;
  return h("p", { className: "face-credit" }, "卡面：", h("a", { href: facePagePath(face.name) }, face.listed.name), "　繪：", raw(designerCredit(face.listed)));
}
