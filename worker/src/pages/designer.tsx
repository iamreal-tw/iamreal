// The public portfolio, with the words of design/copy/designer-page.md.
// React written on the server (./react.ts).
import type { ReactElement } from "react";
import { PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH, type DesignerWorks, type Face, threadsProfileUrl } from "../face-list.ts";
import { FaceThumbnails } from "./face-thumbnails.tsx";
import type { Document } from "./layout.ts";
import { facePicturePath } from "./proof-card.ts";
import { fromReact } from "./react.ts";

export async function designerPage({ threads, faces, series }: DesignerWorks): Promise<Document> {
  const title = threads === null ? "島民證明提供" : `@${threads}`;
  const first = faces[0]!; // A portfolio always has at least one listed face.
  const content = await fromReact(
    <div className="designer-works">
      <header>
        {threads === null ? <h1>{title}</h1> : <><h1><a href={threadsProfileUrl(threads)} rel="noreferrer">{title}</a></h1>{"\n"}<a href={`/threads/@${threads}`}>查詢島民證明</a></>}
      </header>
      {threads === null ? <OfficialSeriesSections faces={faces} series={series} /> : <section className="face-related"><FaceThumbnails faces={faces} /></section>}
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

/** The official page in the series this project provides (#1697: a designer's faces are not grouped). */
function OfficialSeriesSections({ faces, series }: Pick<DesignerWorks, "faces" | "series">): ReactElement {
  const members = new Map<string | null, Face[]>();
  for (const face of faces) {
    const group = members.get(face.series);
    if (group === undefined) members.set(face.series, [face]);
    else group.push(face);
  }
  const groups = [...series.map(({ code, name }) => ({ code, name })), { code: null, name: "其他卡面" }];
  return (
    <>
      {groups.map(({ code, name }) => {
        const works = members.get(code);
        return works === undefined ? null : (
          <section key={code ?? ""} className="face-related">
            <h2>{code && groups.some((g) => g.code !== code && g.name === name && members.has(g.code)) ? `${name}（${code}）` : name}</h2>
            <FaceThumbnails faces={works} />
          </section>
        );
      })}
    </>
  );
}
