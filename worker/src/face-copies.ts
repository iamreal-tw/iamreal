// The smaller pictures made from a face's picture (face-list.ts has their
// sizes): the copy the pages show, stored when a face is listed (faces.ts),
// and the two that are drawn from that copy when they are asked for
// (visitor.ts; the thumbnail by admin/index.ts too). Nothing here is of the Worker's runtime: the bench for
// candidate faces (scripts/face-bench.ts) and the tests make them too.
import { type FacePart, PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH, SMALL_HEIGHT, smallPart, SMALL_WIDTH, THUMBNAIL_HEIGHT, THUMBNAIL_WIDTH } from "./face-list.ts";
import { CARD_VIEW } from "./pages/proof-card.ts";
import { Canvas, type Pixels, png } from "./raster.ts";

/** A PNG `width` by `height` of the part of a picture that `part` is, in the units a face is drawn in (CARD_VIEW). */
async function partOf(picture: Pixels, part: FacePart, width: number, height: number): Promise<Uint8Array> {
  const canvas = new Canvas(width, height, [255, 255, 255]);
  // The whole picture, laid so that the part falls on the canvas and the rest outside it.
  canvas.picture(picture, -(part.x / part.width) * width, -(part.y / part.height) * height, (CARD_VIEW.width / part.width) * width, (CARD_VIEW.height / part.height) * height);
  return png(canvas);
}

const WHOLE: FacePart = { x: 0, y: 0, width: CARD_VIEW.width, height: CARD_VIEW.height };

/** The copy of a face's picture the pages show: PAGE_COPY_WIDTH wide. */
export const pageCopyOf = (picture: Pixels): Promise<Uint8Array> => partOf(picture, WHOLE, PAGE_COPY_WIDTH, PAGE_COPY_HEIGHT);

/** The thumbnail of a face's picture, as the list of faces gives it (api.ts, `GET /api/v1/faces`): THUMBNAIL_WIDTH wide, made from the copy the pages show. */
export const thumbnailOf = (pageCopy: Pixels): Promise<Uint8Array> => partOf(pageCopy, WHOLE, THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT);

/** The part of a face's picture a small card with no words shows (SMALL_PART): SMALL_WIDTH wide, made from the copy the pages show. */
export const smallOf = (pageCopy: Pixels, crop?: string): Promise<Uint8Array> => partOf(pageCopy, smallPart(crop), SMALL_WIDTH, SMALL_HEIGHT);
