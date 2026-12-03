// The big card while the server has not drawn it yet (#880;
// design/copy/card-proof.md, the section on your island proof and the
// faces): the face's thumbnail, which has no words on it, at the place the
// card has on the server's image, so that nothing moves when that image
// comes. The words are the server's only: the page lays out none.

/** The server's image of a card, in pixels (docs/api/card-proof.md, `face-preview`). */
export const IMAGE = { width: 1200, height: 630 } as const;

/** Where the card is on it, and the radius of its corners (the same section). The web shows a card right after its card proof: one with no line under it. */
export const CARD = { x: 158, y: 36, width: 884, height: 558, radius: 37 } as const;

/** Draws `thumbnail` as the card of an image that is not here yet. */
export function drawInterimCard(ctx: CanvasRenderingContext2D, thumbnail: CanvasImageSource): void {
  ctx.clearRect(0, 0, IMAGE.width, IMAGE.height);
  ctx.save();
  // The image is a card on white.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, IMAGE.width, IMAGE.height);
  ctx.beginPath();
  ctx.roundRect(CARD.x, CARD.y, CARD.width, CARD.height, CARD.radius);
  ctx.clip();
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(thumbnail, CARD.x, CARD.y, CARD.width, CARD.height);
  ctx.restore();
}
