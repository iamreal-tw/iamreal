// Card face thumbnails whose captions link to the individual face pages: on
// the page of a face, its designer's other faces. JSX, so not in
// face-links.ts, which pages and scripts without JSX read too.
import type { ReactElement } from "react";
import type { Face } from "../face-list.ts";
import { facePagePath } from "./face-links.ts";
import { cardFace, pictureFaceOf } from "./proof-card.ts";
import { raw } from "./react.ts";

export function FaceThumbnails({ faces }: { faces: readonly Face[] }): ReactElement {
  return (
    <ul>
      {faces.map((face) => (
        <li key={face.code}><a href={facePagePath(face.code)}>{raw(cardFace(pictureFaceOf(face), { whole: true }))}<span>{face.name}</span></a></li>
      ))}
    </ul>
  );
}
