// The public portfolio, with the words of design/copy/designer-page.md: the
// designer's order is the size, the first work the largest (design/DESIGN.md,
// 設計師頁). React written on the server (./react.ts).
import { PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH, type DesignerWorks, type Face, threadsProfileUrl } from "../face-list.ts";
import { FaceWork } from "./face-work.tsx";
import type { Document } from "./layout.ts";
import { cardFace, facePicturePath, fullCardFace, fullCardFaceOnDesktop, pictureFaceOf } from "./proof-card.ts";
import { fromReact } from "./react.ts";

/** The works in the first three rows of a desktop, one, two and three: too wide there for the thumbnail. */
const LARGE = 6;

function art(face: Face, i: number) {
  const picture = pictureFaceOf(face);
  if (i === 0) return fullCardFace(picture, { priority: true });
  return i < LARGE ? fullCardFaceOnDesktop(picture) : cardFace(picture, { whole: true });
}

export async function designerPage({ threads, faces }: DesignerWorks): Promise<Document> {
  const title = threads === null ? "島民證明" : `@${threads}`;
  const first = faces[0]!; // A portfolio always has at least one listed face.
  const content = await fromReact(
    <div className="designer-works">
      <header>
        {threads === null ? <h1>{title}</h1> : <><h1><a href={threadsProfileUrl(threads)} rel="noreferrer">{title}</a></h1>{"\n"}<a href={`/threads/@${threads}`}>查詢島民證明</a></>}
      </header>
      <ul>{faces.map((face, i) => <FaceWork key={face.code} face={face} art={art(face, i)} />)}</ul>
    </div>,
  );
  return {
    title,
    kind: "browse-faces designer-page",
    noindex: threads !== null,
    image: { path: facePicturePath(first.sha256), alt: first.name, size: { width: PAGE_COPY_WIDTH, height: PAGE_COPY_HEIGHT } },
    content,
  };
}
