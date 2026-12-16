// The public portfolio, with the words of design/copy/designer-page.md.
// React written on the server (./react.ts).
import { PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH, type DesignerWorks, threadsProfileUrl } from "../face-list.ts";
import { FaceThumbnails } from "./face-thumbnails.tsx";
import type { Document } from "./layout.ts";
import { facePicturePath } from "./proof-card.ts";
import { fromReact } from "./react.ts";

export async function designerPage({ threads, faces }: DesignerWorks): Promise<Document> {
  const title = threads === null ? "島民證明" : `@${threads}`;
  const first = faces[0]!; // A portfolio always has at least one listed face.
  const content = await fromReact(
    <div className="designer-works">
      <header>
        {threads === null ? <h1>{title}</h1> : <><h1><a href={threadsProfileUrl(threads)} rel="noreferrer">{title}</a></h1>{"\n"}<a href={`/threads/@${threads}`}>查詢島民證明</a></>}
      </header>
      <section className="face-related"><FaceThumbnails faces={faces} /></section>
    </div>,
  );
  return {
    title,
    kind: "designer-page",
    noindex: threads !== null,
    image: { path: facePicturePath(first.sha256), alt: first.name, size: { width: PAGE_COPY_WIDTH, height: PAGE_COPY_HEIGHT } },
    content,
  };
}
