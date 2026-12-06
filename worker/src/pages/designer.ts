// The public portfolio, with the words of design/copy/designer-page.md.
import { PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH, type DesignerWorks, type Face, threadsProfileUrl } from "../face-list.ts";
import { facePagePath } from "./face-links.ts";
import { html } from "./html.ts";
import type { Document } from "./layout.ts";
import { cardFace, facePicturePath, pictureFaceOf } from "./proof-card.ts";

export function designerPage({ threads, faces, series }: DesignerWorks): Document {
  const title = threads === null ? "島民證明提供" : `@${threads}`;
  const heading = threads === null ? html`<h1>${title}</h1>` : html`<h1><a href="${threadsProfileUrl(threads)}" rel="noreferrer">${title}</a></h1>
<a href="/threads/@${threads}">島民證明</a>`;
  const bySeries = new Map<string | null, Face[]>();
  for (const face of faces) {
    const group = bySeries.get(face.series);
    if (group === undefined) bySeries.set(face.series, [face]);
    else group.push(face);
  }
  const groups = [...series.map(({ code, name }) => ({ code, name })), { code: null, name: "其他卡面" }];
  const first = faces[0]!; // A portfolio always has at least one listed face.
  return {
    title,
    kind: "designer-page",
    noindex: threads !== null,
    image: { path: facePicturePath(first.sha256), alt: first.name, size: { width: PAGE_COPY_WIDTH, height: PAGE_COPY_HEIGHT } },
    content: html`<div class="designer-works">
<header>${heading}</header>
${groups.map(({ code, name }) => {
    const works = bySeries.get(code);
    return works === undefined ? html`` : html`<section class="face-related">
<h2>${name}</h2>
<ul>${works.map((face) => html`
<li><a href="${facePagePath(face.code)}">${cardFace(pictureFaceOf(face), { whole: true })}<span>${face.name}</span></a></li>`)}
</ul>
</section>`;
  })}
</div>`,
  };
}
