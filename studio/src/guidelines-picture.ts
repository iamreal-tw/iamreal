// Both Workers use the same card renderer (ADR-0043). The official example
// is the repository's Taiwan lily, at the same size as the site's page copy.
import { checkWords, CHECK_ACCOUNTS } from "../../worker/src/face-check.ts";
import { PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH } from "../../worker/src/face-list.ts";
import type { PictureFace } from "../../worker/src/pages/proof-card.ts";
import type { Shade } from "../../worker/src/face-shade.ts";
import { cardImagePng } from "../../worker/src/pages/card-image.ts";
import { readPng } from "../../worker/src/png-read.ts";
import { LILY_PNG, POSTER_THUMBNAILS } from "./guidelines-assets.ts";

const bundledFaces = [...POSTER_THUMBNAILS, { code: "lily", name: "台灣百合", png: LILY_PNG }];
/** Artwork the editor sets beside the work, in the order it appears. The guidelines' example shows every bundled face. */
export const PREVIEW_FACES = bundledFaces
  .filter(({ code }) => ["p-turtle-2", "p-temple", "p-hsr", "lily"].includes(code))
  .map(({ code, name }) => ({ code, name }));

const decodePicture = (png: string): Uint8Array =>
  Uint8Array.from(atob(png), (character) => character.charCodeAt(0));

export function bundledArtwork(code: string): Uint8Array | null {
  const face = bundledFaces.find((face) => face.code === code);
  return face === undefined ? null : decodePicture(face.png);
}

export async function lilyExample(ink: PictureFace["ink"], shade: Shade): Promise<Uint8Array> {
  const picture = await readPng(decodePicture(LILY_PNG), PAGE_COPY_WIDTH, PAGE_COPY_HEIGHT);
  const face = { name: "lily", ink, shade, sha256: "", listed: { name: "", credit: "", designer: null } };
  return cardImagePng({ words: checkWords(CHECK_ACCOUNTS[0]), face, over: "none", picture });
}
