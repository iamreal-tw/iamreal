// The page of one card face, with the words of design/copy/face-page.md.
import { PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH, type Face, type FacesNow } from "../face-list.ts";
import { html } from "./html.ts";
import type { Document } from "./layout.ts";
import { cardFace, facePicturePath, fullCardFace, pictureFaceOf } from "./proof-card.ts";

export const GOOGLE_PLAY = "https://play.google.com/store/apps/details?id=tw.iamreal.app";
export const APP_STORE = "https://apps.apple.com/app/id6837606453";

/** The public page of a face's code, whether it is listed now or was listed before. */
export const facePagePath = (code: string): string => `/faces/${code}`;

function useFace(face: Face, showStores: boolean) {
  if (face.unlistedAt !== null) return html`<p class="face-status">這張卡面已下架。</p>`;
  if (showStores) {
    return html`<section class="face-use">
<h2>我也要用這張</h2>
<p class="face-stores"><a class="button" href="${GOOGLE_PLAY}" data-count="download_app_android">前往 Google Play</a>
<a class="button" href="${APP_STORE}" data-count="download_app_ios">前往 App Store</a></p>
<p class="small">在 app 選卡面時找「${face.name}」</p>
</section>`;
  }
  return html`<p class="face-use"><a class="button" href="/proof#face=${face.code}" data-count="start_card_proof">我也要用這張</a></p>`;
}

function relatedFaces(face: Face, faces: FacesNow["faces"]) {
  const others = face.series === null ? [] : faces.filter((other) => other.series === face.series && other.unlistedAt === null && other.code !== face.code);
  if (others.length === 0) return html``;
  return html`<section class="face-related">
<h2>同系列的其他卡面</h2>
<ul>${others.map((other) => html`
<li><a href="${facePagePath(other.code)}">${cardFace(pictureFaceOf(other), { whole: true })}<span>${other.name}</span></a></li>`)}
</ul>
</section>`;
}

export function facePage(face: Face, faces: FacesNow["faces"], showStores: boolean): Document {
  return {
    title: face.name,
    kind: "face-page",
    image: { path: facePicturePath(face.sha256), alt: face.name, size: { width: PAGE_COPY_WIDTH, height: PAGE_COPY_HEIGHT } },
    content: html`<div class="face-columns">
<section class="face-main">
<h1>${face.name}</h1>
${fullCardFace(pictureFaceOf(face))}
<p class="face-credit small">繪：${face.credit}</p>
${useFace(face, showStores)}
</section>
${relatedFaces(face, faces)}
</div>`,
  };
}
