// What the visitors' pages read of the faces of cards, behind one interface,
// as they read the proof log behind `PageData` (page-data.ts): the pages ask
// `CardFaces` and know nothing of where the answer comes from. src/index.ts
// is the only place that says which one it is.
import { chosenFace } from "#target";
import { facePageCopyKey } from "./face-list.ts";
import { facesOf } from "./faces.ts";
import type { PictureFace } from "./pages/proof-card.ts";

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
 * The faces of the deployed Worker: the list's object and the data bucket.
 * Which face a card chose is `#target`'s to say (src/target.ts,
 * `chosenFace`): none, until there is something to choose one with (#725).
 */
export function cardFacesOf(env: Env): CardFaces {
  return {
    chosen: chosenFace,
    shown: (chosen) => facesOf(env).shown(chosen),
    pageCopy: async (sha256) => {
      const object = await env.DATA.get(facePageCopyKey(sha256));
      return object === null ? null : new Uint8Array(await object.arrayBuffer());
    },
  };
}
