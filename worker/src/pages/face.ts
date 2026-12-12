// The page of one card face, with the words of design/copy/face-page.md.
import { type Day, parseDay } from "iamreal-protocol/date.ts";
import { PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH, type Face, type FacesNow } from "../face-list.ts";
import { designerCredit, facePagePath, faceThumbnails, findFaceInApp } from "./face-links.ts";
import { html } from "./html.ts";
import type { Document } from "./layout.ts";
import { facePicturePath, fullCardFace, pictureFaceOf } from "./proof-card.ts";

export const GOOGLE_PLAY = "https://play.google.com/store/apps/details?id=tw.iamreal.app";
export const APP_STORE = "https://apps.apple.com/app/id6837606453";

function useFace(face: Face, showStores: boolean, appHost: string | null, today: Day) {
  if (face.productId != null) {
    const saleEnd = parseDay(face.saleEndDate ?? "");
    return html`<p class="face-status">${saleEnd !== null && today > saleEnd ? "已停售" : "在 app 裡買"}</p>`;
  }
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

function relatedFaces(face: Face, faces: FacesNow["faces"]) {
  const others = face.series === null ? [] : faces.filter((other) => other.series === face.series && other.unlistedAt === null && other.code !== face.code && (face.unlistedAt === null || other.sha256 !== face.sha256));
  if (others.length === 0) return html``;
  return html`<section class="face-related">
<h2>同系列的其他卡面</h2>
${faceThumbnails(others)}
</section>`;
}

export function facePage(face: Face, faces: FacesNow["faces"], showStores: boolean, appHost: string | null, today: Day): Document {
  const listed = face.unlistedAt === null;
  return {
    title: face.name,
    kind: "face-page",
    ...(listed ? { image: { path: facePicturePath(face.sha256), alt: face.name, size: { width: PAGE_COPY_WIDTH, height: PAGE_COPY_HEIGHT } } } : { preview: false }),
    content: html`<div class="face-columns">
<section class="face-main">
<h1>${face.name}</h1>
${listed ? fullCardFace(pictureFaceOf(face)) : html``}
<p class="face-credit small">繪：${designerCredit(face)}</p>
${listed ? useFace(face, showStores, appHost, today) : html`<p class="face-status">這張卡面已下架。</p>`}
</section>
${relatedFaces(face, faces)}
</div>`,
  };
}
