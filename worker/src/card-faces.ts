// What the visitors' pages and the API read of the faces of cards, behind one
// interface, as the pages read the proof log behind `PageData`
// (page-data.ts): they ask `CardFaces` and know nothing of where the answer
// comes from. src/index.ts and src/api.ts are the only places that say which
// one it is.
import { chosenFace } from "#target";
import { PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH, type FacesNow, facePageCopyKey } from "./face-list.ts";
import { facesOf } from "./faces.ts";
import type { CardImage } from "./pages/card-image.ts";
import { type PictureFace, isPicture } from "./pages/proof-card.ts";
import { readPng } from "./png-read.ts";

export interface CardFaces {
  /** The code of the face the card of this scoped ID chose, or null for none. */
  chosen(scopedId: string): Promise<string | null>;
  /**
   * The face a card that chose `chosen` is drawn with: that one if it is
   * listed, or else the default one; null for the face the Worker draws
   * itself (faces.ts, `shown`).
   */
  shown(chosen: string | null): Promise<PictureFace | null>;
  /** The face of this code as a card is drawn with it, if it is listed now; null if it is not (faces.ts, `listed`). */
  listed(code: string): Promise<PictureFace | null>;
  /** The list and the settings beside it (faces.ts, `now`). */
  now(): Promise<FacesNow>;
  /** The copy of a picture the pages show, a PNG, by the SHA-256 of the picture as it was uploaded; null if there is none. */
  pageCopy(sha256: string): Promise<Uint8Array | null>;
}

/**
 * The faces of the deployed Worker: the list's object and the data bucket.
 * Which face a card chose is `#target`'s to say (src/target.ts,
 * `chosenFace`): none, until there is something to choose one with (#725).
 */
export function cardFacesOf(env: Env): CardFaces {
  return {
    chosen: chosenFace,
    shown: (chosen) => facesOf(env).shown(chosen),
    listed: (code) => facesOf(env).listed(code),
    now: () => facesOf(env).now(),
    pageCopy: async (sha256) => {
      const object = await env.DATA.get(facePageCopyKey(sha256));
      return object === null ? null : new Uint8Array(await object.arrayBuffer());
    },
  };
}

/**
 * `image` with its face's picture read, if the face is one (pages/card-image.ts,
 * `CardImage`): the copy the pages show. Throws if a listed face's picture is
 * not in the bucket.
 */
export async function withPicture(faces: CardFaces, image: CardImage): Promise<CardImage> {
  if (!isPicture(image.face)) return image;
  const copy = await faces.pageCopy(image.face.sha256);
  if (copy === null) throw new Error("a listed face's picture is not in the bucket");
  return { ...image, picture: await readPng(copy, PAGE_COPY_WIDTH, PAGE_COPY_HEIGHT) };
}
