// The line under the card on the page of a card that names its face and
// credits who made it (design/copy/proof-page.md, section 1, 署名), for a
// face of the list (src/faces.ts). Apart from the card (proof-card.ts),
// which draws the same on the page and in the link preview: this line is
// the page's only.
import { isCreditUrl } from "../face-list.ts";
import { facePagePath } from "./face.ts";
import { Html, html } from "./html.ts";
import { type CardFace, isPicture } from "./proof-card.ts";

/**
 * The line under the card (and the amber line): 卡面：<name>　繪：<credit>.
 * The name links to the face's page. The credit is a link when the face has an address, to that address only,
 * in a new tab and with no referrer; an address the list would not have
 * taken (face-list.ts, `isCreditUrl`) is no link. The face the Worker draws
 * has neither name nor credit: no line, and no room is left for it.
 */
export function faceCredit(face: CardFace): Html {
  if (!isPicture(face)) return new Html("");
  const { name, credit, creditUrl } = face.listed;
  const who = isCreditUrl(creditUrl) ? html`<a href="${creditUrl}" target="_blank" rel="noopener noreferrer">${credit}</a>` : html`${credit}`;
  return html`\n<p class="face-credit">卡面：<a href="${facePagePath(face.name)}">${name}</a>　繪：${who}</p>`;
}
