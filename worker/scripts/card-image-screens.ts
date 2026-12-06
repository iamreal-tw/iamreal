// Writes the two examples of the link preview's image of a card into
// design/screens/ (design/copy/proof-page.md, section 7, 預覽圖), drawn by
// src/pages/card-image.ts with the copy's example values: @alice, last
// checked 2026-11-06, the 128th card, with the face 台灣百合 of the list
// (proof-og-image.png), which the two apps carry too, in the picture of their
// home screen; and the same card last checked 2026-08-01, more than three
// months before, with the face the server draws itself
// (proof-og-image-over.png). Run it by hand after the drawing changes:
//
//   node --experimental-strip-types scripts/card-image-screens.ts
//
// test/card-image.test.ts checks that their pixels are the drawing's.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseDay } from "iamreal-protocol/date.ts";
import { type CardImage, cardImagePng } from "../src/pages/card-image.ts";
import { ISLAND_FACE, type PictureFace } from "../src/pages/proof-card.ts";
import { readPng } from "../src/png-read.ts";

const SCREENS = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "design", "screens");

/** 台灣百合 as the list has it; its picture is design/faces/lily.png, the copy 1200 pixels wide the site sends (src/face-copies.ts). */
const LILY: PictureFace = {
  name: "lily",
  ink: "dark",
  sha256: "e363f69c222c65d8c0b20a799ff4cf97695f36a3a86ac274050a034b8245d5ba",
  shade: "none",
  listed: { name: "台灣百合", credit: "島民證明提供", designer: "official" },
};
const LILY_PICTURE = await readPng(new Uint8Array(readFileSync(join(SCREENS, "..", "faces", "lily.png"))), 1200, 757);

/** Each example's file in design/screens/, and what it draws. */
export const CARD_IMAGE_SCREENS: Readonly<Record<string, CardImage>> = {
  "proof-og-image.png": { words: { account: "alice", checkedOn: parseDay("2026-11-06")!, ordinal: 128 }, face: LILY, over: "none", picture: LILY_PICTURE },
  "proof-og-image-over.png": { words: { account: "alice", checkedOn: parseDay("2026-08-01")!, ordinal: 128 }, face: ISLAND_FACE, over: "three-months" },
};
export const screenPath = (file: string): string => join(SCREENS, file);

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const [file, image] of Object.entries(CARD_IMAGE_SCREENS)) writeFileSync(screenPath(file), await cardImagePng(image));
}
