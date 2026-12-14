// The public portfolio, with the words of design/copy/designer-page.md.
import { PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH, type DesignerWorks, type Face, threadsProfileUrl } from "../face-list.ts";
import { faceThumbnails } from "./face-links.ts";
import { html } from "./html.ts";
import type { Document } from "./layout.ts";
import { facePicturePath } from "./proof-card.ts";

export function designerPage({ threads, faces, series }: DesignerWorks): Document {
  const title = threads === null ? "島民證明提供" : `@${threads}`;
  const heading = threads === null ? html`<h1>${title}</h1>` : html`<h1><a href="${threadsProfileUrl(threads)}" rel="noreferrer">${title}</a></h1>
<a href="/threads/@${threads}">查詢島民證明</a>`;
  const first = faces[0]!; // A portfolio always has at least one listed face.
  return {
    title,
    kind: "designer-page",
    noindex: threads !== null,
    image: { path: facePicturePath(first.sha256), alt: first.name, size: { width: PAGE_COPY_WIDTH, height: PAGE_COPY_HEIGHT } },
    content: html`<div class="designer-works">
<header>${heading}</header>
${threads === null ? officialSeriesSections(faces, series) : html`<section class="face-related">
${faceThumbnails(faces)}
</section>`}
</div>`,
  };
}

/** The official page in the series this project provides (#1697: a designer's faces are not grouped). */
function officialSeriesSections(faces: readonly Face[], series: DesignerWorks["series"]) {
  const members = new Map<string | null, Face[]>();
  for (const face of faces) {
    const group = members.get(face.series);
    if (group === undefined) members.set(face.series, [face]);
    else group.push(face);
  }
  const groups = [...series.map(({ code, name }) => ({ code, name })), { code: null, name: "其他卡面" }];
  return groups.map(({ code, name }) => {
    const works = members.get(code);
    return works === undefined ? html`` : html`<section class="face-related">
<h2>${code && groups.some(g => g.code !== code && g.name === name && members.has(g.code)) ? `${name}（${code}）` : name}</h2>
${faceThumbnails(works)}
</section>`;
  });
}
