// The page of one card face, with the words of design/copy/face-page.md.
import { PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH, type Face, type FacesNow } from "../face-list.ts";
import { designerCredit, facePagePath, faceThumbnails, findFaceInApp } from "./face-links.ts";
import { isSubmission } from "../face-hold.ts";
import { html } from "./html.ts";
import type { Document } from "./layout.ts";
import { facePicturePath, fullCardFace, pictureFaceOf } from "./proof-card.ts";

export const GOOGLE_PLAY = "https://play.google.com/store/apps/details?id=tw.iamreal.app";
export const APP_STORE = "https://apps.apple.com/app/id6837606453";

function useFace(face: Face, showStores: boolean, appHost: string | null) {
  if (showStores) {
    const facePath = facePagePath(face.code);
    return html`<section class="face-use">
<h2>我也要用這張</h2>
${appHost === null ? "" : html`<p><a class="button" href="https://${appHost}${facePath}">在 app 中開啟</a></p>`}
<p class="face-stores"><a class="button" href="${GOOGLE_PLAY}" data-count="download_app_android">前往 Google Play</a>
<a class="button" href="${APP_STORE}" data-count="download_app_ios">前往 App Store</a></p>
<p class="small">${findFaceInApp(face.name)}</p>
</section>`;
  }
  return html`<p class="face-use"><a class="button" href="/proof#face=${face.code}" data-count="start_card_proof">我也要用這張</a></p>`;
}

/** A designer's face: the designer's other faces (#1697). The project's: the others of its series. Only those a card can choose: listed, and not stopped (#1690). */
function relatedFaces(face: Face, { faces, stopped }: Pick<FacesNow, "faces" | "stopped">) {
  const submission = isSubmission(face);
  const together = submission ? (other: Face) => other.designer === face.designer : (other: Face) => face.series !== null && other.series === face.series;
  const others = faces.filter((other) => together(other) && other.unlistedAt === null && !stopped.includes(other.code) && other.code !== face.code && (face.unlistedAt === null || other.sha256 !== face.sha256));
  if (others.length === 0) return html``;
  return html`<section class="face-related">
<h2>${submission ? "這位設計師的其他卡面" : "同系列的其他卡面"}</h2>
${faceThumbnails(others)}
</section>`;
}

/** A face whose offering is stopped keeps its picture, which the cards that have it still show; nobody else can choose it. */
export function facePage(face: Face, now: Pick<FacesNow, "faces" | "stopped">, showStores: boolean, appHost: string | null): Document {
  const listed = face.unlistedAt === null;
  const offered = !now.stopped.includes(face.code);
  return {
    title: face.name,
    kind: "face-page",
    ...(listed ? { image: { path: facePicturePath(face.sha256), alt: face.name, size: { width: PAGE_COPY_WIDTH, height: PAGE_COPY_HEIGHT } } } : { preview: false }),
    content: html`<div class="face-columns">
<section class="face-main">
<h1>${face.name}</h1>
${listed ? fullCardFace(pictureFaceOf(face)) : html``}
<p class="face-credit small">繪：${designerCredit(face)}</p>
${!listed ? html`<p class="face-status">這張卡面已下架。</p>` : offered ? useFace(face, showStores, appHost) : html`<p class="face-status">這張卡面已停止提供，無法再選用。</p>`}
<p class="small"><a id="report-problem" href="/feedback#${facePagePath(face.code)}">回報問題</a></p>
</section>
${relatedFaces(face, now)}
</div>`,
  };
}
