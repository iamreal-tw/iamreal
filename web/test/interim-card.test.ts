// The big card while the server has not drawn it yet (src/ui/interim-card.ts,
// #880): where it is, as docs/api/card-proof/face-preview.md says the card is on the
// server's image. That it is drawn at the press is test/e2e/ui.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CARD, IMAGE } from "../src/ui/interim-card.ts";

test("the thumbnail is laid where the card is on the server's image", () => {
  const doc = readFileSync(new URL("../../docs/api/card-proof/face-preview.md", import.meta.url), "utf8").replace(/\s+/g, " ");
  assert.ok(doc.includes(`${IMAGE.width} by ${IMAGE.height} pixels. The card is at ${CARD.x}, ${CARD.y}, ${CARD.width} by ${CARD.height} pixels, its corners rounded by ${CARD.radius}, on white.`));
});
