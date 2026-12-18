// One work of a gallery: its picture, and under it its name, which links to
// its page, and its limit if it has one. In /faces (design/copy/browse-faces.md),
// with its credit, and on a designer's page (design/copy/designer-page.md).
import type { ReactElement, ReactNode } from "react";
import type { Face } from "../face-list.ts";
import { facePagePath } from "./face-links.ts";
import { type Html, thousands } from "./html.ts";
import { raw } from "./react.ts";

export function FaceWork({ face, art, credit }: { face: Face; art: Html; credit?: ReactNode }): ReactElement {
  return (
    <li>
      <div className="art">{raw(art)}</div>
      <div className="caption">
        <a href={facePagePath(face.code)}>{face.name}</a>
        {credit}
        {face.maxOrdinal !== undefined && <small>前 {thousands(face.maxOrdinal)} 張限定</small>}
      </div>
    </li>
  );
}
