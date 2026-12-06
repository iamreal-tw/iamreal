import type { Face } from "../face-list.ts";
import { html } from "./html.ts";
import { cardFace, pictureFaceOf } from "./proof-card.ts";

/** The public page of a face's code, whether it is listed now or was listed before. */
export const facePagePath = (code: string): string => `/faces/${code}`;

/** The name to look for after opening the app from its home screen. */
export const findFaceInApp = (name: string): string => `在 app 選卡面時找「${name}」`;

export function designerCredit({ credit, designer }: Pick<Face, "credit" | "designer">) {
  return designer === null ? html`${credit}` : html`<a href="/designers/${designer}">${credit}</a>`;
}

/** Card face thumbnails whose captions link to the individual face pages. */
export function faceThumbnails(faces: readonly Face[]) {
  return html`<ul>${faces.map((face) => html`
<li><a href="${facePagePath(face.code)}">${cardFace(pictureFaceOf(face), { whole: true })}<span>${face.name}</span></a></li>`)}
</ul>`;
}
