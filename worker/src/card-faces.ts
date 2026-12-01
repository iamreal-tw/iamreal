// What the visitors' pages read of the faces of cards, behind one interface,
// as they read the proof log behind `PageData` (page-data.ts): the pages ask
// `CardFaces` and know nothing of where the answer comes from. src/index.ts
// is the only place that says which one it is.
import { facePageCopyKey } from "./face-list.ts";
import { facesOf } from "./faces.ts";
import { type CardFace, ISLAND_FACE, type PictureFace } from "./pages/proof-card.ts";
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
  /** The copy of a picture the pages show, a PNG, by the SHA-256 of the picture as it was uploaded; null if there is none. */
  pageCopy(sha256: string): Promise<Uint8Array | null>;
}

/**
 * The faces of the deployed Worker: which face a card chose is the proof
 * log's object's (proof-log.ts, `card_faces`); the list is its own object's
 * (faces.ts); the pictures are in the data bucket.
 */
export function cardFacesOf(env: Env): CardFaces {
  return {
    chosen: (scopedId) => proofLogOf(env).pageFace(scopedId),
    shown: (chosen) => facesOf(env).shown(chosen),
    pageCopy: async (sha256) => {
      const object = await env.DATA.get(facePageCopyKey(sha256));
      return object === null ? null : new Uint8Array(await object.arrayBuffer());
    },
  };
}

/** The face each of `cards` is drawn with, by scoped ID: the one it chose if that is listed, or else the default; the one the Worker draws if neither is. The pages and a card proof's answer read it the same way. */
export async function facesOfCards(faces: CardFaces, cards: readonly { readonly scopedId: string }[]): Promise<Map<string, CardFace>> {
  const out = new Map<string, CardFace>();
  for (const { scopedId } of cards) out.set(scopedId, (await faces.shown(await faces.chosen(scopedId))) ?? ISLAND_FACE);
  return out;
}
