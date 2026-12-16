import assert from "node:assert/strict";
import { CHECK_ACCOUNTS, CONTRAST_LEAST, WORD_BLOCKS, contrastShown } from "../../worker/src/face-check.ts";
import { FACE_HEIGHT, FACE_WIDTH } from "../../worker/src/face-list.ts";
import { png } from "../../worker/src/raster.ts";
import { takePicture } from "../src/picture.ts";
import { APPEARANCES, firstAppearance } from "../src/work.ts";

/** A bright top behind the date and a black bottom behind the account. */
export function splitPicture(top: number): Promise<Uint8Array> {
  const rgb = new Uint8Array(FACE_WIDTH * FACE_HEIGHT * 3);
  rgb.fill(top, 0, rgb.length / 2);
  return png({ width: FACE_WIDTH, height: FACE_HEIGHT, rgb });
}

/** Expected cells in display order, from the upload path, outside the browser. */
export async function submissionCheck(bytes: Uint8Array) {
  const picture = await takePicture(bytes);
  assert.ok(typeof picture === "object");
  const { contrasts } = picture;
  return {
    first: firstAppearance(contrasts),
    appearances: APPEARANCES.map(value => ({
      value,
      minimum: Math.min(...contrasts[value].map(c => c.contrast)),
      cells: WORD_BLOCKS.flatMap(block => CHECK_ACCOUNTS.map(account => {
        const { contrast } = contrasts[value].find(c => c.block === block && c.account === account)!;
        return [contrastShown(contrast) + ":1", contrast < CONTRAST_LEAST];
      })),
    })),
  };
}
