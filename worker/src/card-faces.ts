// What the visitors' pages and the API read of the faces of cards, behind one
// interface, as the pages read the proof log behind `PageData`
// (page-data.ts): they ask `CardFaces` and know nothing of where the answer
// comes from. src/index.ts and src/api.ts are the only places that say which
// one it is.
import { PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH, type DesignerWorks, type FacesNow, facePageCopyKey, faceThumbnailKey } from "./face-list.ts";
import { thumbnailFromPng } from "./face-copies.ts";
import { facesOf } from "./faces.ts";
import type { CardImage } from "./pages/card-image.ts";
import { type CardFace, ISLAND_FACE, type PictureFace, isPicture } from "./pages/proof-card.ts";
import { readPng } from "./png-read.ts";
import { proofLogOf } from "./proof-log.ts";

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
  /** The public portfolio of this designer, or null without listed works. */
  designerWorks(designer: string): Promise<DesignerWorks | null>;
  /** How many cards with an account are drawn with each face they chose themselves, by code; null while that cannot be told (proof-log.ts, `faceUses`). */
  uses(): Promise<Record<string, number> | null>;
  /** Whether a listed face uses this hash. For a comment card match its crop too (null for the default). */
  hasListedPicture(sha256: string, crop?: string | null): Promise<boolean>;
  thumbnail(sha256: string): Promise<Uint8Array | null>;
  /** The copy of a picture the pages show, a PNG, by the SHA-256 of the picture as it was uploaded; null if there is none. */
  pageCopy(sha256: string): Promise<Uint8Array | null>;
}

/**
 * The faces of the deployed Worker: which face a card chose is the proof
 * log's object's (proof-log.ts, `card_faces`); the list is its own object's
 * (faces.ts); the pictures are in the data bucket.
 */
export function cardFacesOf(env: Env): CardFaces {
  const pageCopy = async (sha256: string) => {
    const object = await env.DATA.get(facePageCopyKey(sha256));
    return object === null ? null : new Uint8Array(await object.arrayBuffer());
  };
  return {
    chosen: (scopedId) => proofLogOf(env).pageFace(scopedId),
    shown: (chosen) => facesOf(env).shown(chosen),
    listed: (code) => facesOf(env).listed(code),
    now: () => facesOf(env).now(),
    designerWorks: (designer) => facesOf(env).designerWorks(designer),
    uses: () => proofLogOf(env).faceUses(),
    hasListedPicture: (sha256, crop) => crop === undefined ? facesOf(env).hasListedPicture(sha256) : facesOf(env).hasListedCrop(sha256, crop),
    thumbnail: async (sha256) => {
      const object = await env.DATA.get(faceThumbnailKey(sha256));
      if (object) return new Uint8Array(await object.arrayBuffer());
      const copy = await pageCopy(sha256);
      if (!copy) return null;
      const bytes = await thumbnailFromPng(copy);
      // A failed backfill need not prevent serving the image on this request.
      await facesOf(env).saveMissingThumbnail(sha256, bytes).catch(() => {});
      return bytes;
    },
    pageCopy,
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

/** The face each of `cards` is drawn with, by scoped ID: the one it chose if that is listed, or else the default; the one the Worker draws if neither is. The pages and a card proof's answer read it the same way. */
export async function facesOfCards(faces: CardFaces, cards: readonly { readonly scopedId: string }[]): Promise<Map<string, CardFace>> {
  const out = new Map<string, CardFace>();
  for (const { scopedId } of cards) out.set(scopedId, (await faces.shown(await faces.chosen(scopedId))) ?? ISLAND_FACE);
  return out;
}
