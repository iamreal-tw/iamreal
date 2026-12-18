// Who designed a face: the line under a proof card (design/copy/proof-page.md,
// section 1, 署名), and the credit on the page of the face (face-page.md).
import type { ReactElement } from "react";
import { facePagePath } from "./face-links.ts";
import { type CardFace, isPicture } from "./proof-card.ts";

/** A preview without a designer has no portfolio link. */
export function DesignerCredit({ credit, designer }: { credit: string; designer: string | null }): ReactElement {
  return designer === null ? <>{credit}</> : <a href={`/designers/${designer}`}>{credit}</a>;
}

/** The face's name and attribution, each linking to its own page; none for a face this code draws. */
export function faceCredit(face: CardFace): ReactElement | null {
  if (!isPicture(face)) return null;
  return <p className="face-credit">卡面：<a href={facePagePath(face.name)}>{face.listed.name}</a>　設計：<DesignerCredit credit={face.listed.credit} designer={face.listed.designer} /></p>;
}
