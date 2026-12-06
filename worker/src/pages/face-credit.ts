// The line under a proof card (design/copy/proof-page.md, section 1, 署名).
import { designerCredit, facePagePath } from "./face-links.ts";
import { html } from "./html.ts";
import { type CardFace, isPicture } from "./proof-card.ts";

/** The face's name and attribution, each linking to its own page. */
export function faceCredit(face: CardFace) {
  if (!isPicture(face)) return html``;
  return html`\n<p class="face-credit">卡面：<a href="${facePagePath(face.name)}">${face.listed.name}</a>　繪：${designerCredit(face.listed)}</p>`;
}
