// Both Workers use the same card renderer (ADR-0043). The official example
// is the repository's Taiwan lily, at the same size as the site's page copy.
import { checkWords, CHECK_ACCOUNTS } from "../../worker/src/face-check.ts";
import { PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH } from "../../worker/src/face-list.ts";
import type { PictureFace } from "../../worker/src/pages/proof-card.ts";
import type { Shade } from "../../worker/src/face-shade.ts";
import { drawCardImage } from "../../worker/src/pages/card-image.ts";
import { readPng } from "../../worker/src/png-read.ts";
import { png } from "../../worker/src/raster.ts";
import { LILY_PNG } from "./guidelines-assets.ts";

export async function lilyExample(ink: PictureFace["ink"], shade: Shade): Promise<Uint8Array> {
  const bytes = Uint8Array.from(atob(LILY_PNG), (character) => character.charCodeAt(0));
  const picture = await readPng(bytes, PAGE_COPY_WIDTH, PAGE_COPY_HEIGHT);
  const face = { name: "lily", ink, shade, sha256: "", listed: { name: "", credit: "", creditUrl: "" } };
  return png(drawCardImage({ words: checkWords(CHECK_ACCOUNTS[0]), face, over: "none", picture }));
}
