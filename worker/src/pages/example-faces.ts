// The faces of the example cards on the home page and /why
// (design/copy/home.md, 示意圖的卡面; #850): faces of the list
// (src/face-list.ts), a different one in each place, so that a visitor sees
// at once that a card can look many ways. What is here is which face goes
// where, by its code; the pictures are the list's.
//
// A face named here that is not listed now (not yet, or no longer) is drawn
// as the default face, and the page is there all the same: with no list at
// all every card has the face this site draws itself.
import type { FacesNow } from "../face-list.ts";
import { type CardFace, ISLAND_FACE, pictureFaceOf } from "./proof-card.ts";

/** The three cards of 現在有幾張: far apart in colour (blue, beige, black), and the one in front is not the default face's lily. */
export const FAN_FACES = { left: "lily-night", front: "bear-walk", right: "island-gold" } as const;

/** The deck of 現在有幾張 from the top card down: its first three are the fan's (front, right, left), and no two that follow each other are alike in colour. */
export const DECK_FACES = [FAN_FACES.front, FAN_FACES.right, FAN_FACES.left, "island-line", "magpie-pale", "temple", "deer-sand"] as const;

/**
 * The row at the end of the home page, from left to right: one face of a
 * subject (one bear, one magpie, one deer), and no two neighbours alike in
 * colour. The default face is at its middle, where the row begins.
 */
export const ROW_FACES = ["nightmarket", "glass-white", "banquet", "deer-sand", "station", "lily-night", "macaque", "breakfast", "island-gold", "magpie-pale", "lily", "bear-walk", "temple", "fruit", "wetmarket", "island-dark", "salmon", "leopard-cat", "arcade"] as const;

/** The small cards beside comments, in turn from the first: the faces whose subject can be told at 60 pixels wide, and is of Taiwan at a glance. The same on the home page and /why. */
export const COMMENT_FACES = ["island-dark", "bear-sit", "deer-sand"] as const;

/** The faces of the example cards, each ready to be drawn. */
export interface ExampleFaces {
  /** The default face: the first screen's card. */
  readonly defaultFace: CardFace;
  readonly fan: Readonly<Record<keyof typeof FAN_FACES, CardFace>>;
  /** The deck's cards from the top down (`DECK_FACES`). */
  readonly deck: readonly CardFace[];
  /** The small card beside a comment, by a number of the caller's that stays the comment's own (its place among those with a card, or in its thread): 3 has the face of 0 again. */
  comment(turn: number): CardFace;
  /** The row at the end of the home page: the faces of `ROW_FACES` that are listed, or with none of them `count` cards of the default face. Not the list's own `row`, which is the app's. */
  endRow(count: number): CardFace[];
}

/**
 * The faces of the example cards, by the list as it is now; null for a list
 * that could not be read, which is as an empty one.
 *
 * The row takes one face of each category in turn, then the next of each:
 * the faces of a category look alike, and in this order they are apart as
 * long as another category has any left.
 * The order of the categories and of the faces in each is the maintainer's
 * (src/faces.ts). Past the last face it begins again. The row is wider than
 * a screen and in its middle, so the card in the middle is the first of the
 * order, the next ones are right of it, and the last ones left of it.
 */
export function exampleFaces(now: FacesNow | null): ExampleFaces {
  const listed = new Map((now?.faces ?? []).filter((f) => f.unlistedAt === null).map((f) => [f.code, pictureFaceOf(f)]));
  const defaultFace = listed.get(now?.defaultFace ?? "") ?? ISLAND_FACE;
  const of = (code: string): CardFace => listed.get(code) ?? defaultFace;
  const categories = (now?.categories ?? []).map((c) => c.faces.filter((code) => listed.has(code)));
  const turns = Math.max(0, ...categories.map((faces) => faces.length));
  // A face in two categories has its first turn only. Every face is in one (src/faces.ts).
  const order = [...new Set(Array.from({ length: turns }, (_, i) => categories.flatMap((faces) => faces.slice(i, i + 1))).flat())];
  return {
    defaultFace,
    fan: { left: of(FAN_FACES.left), front: of(FAN_FACES.front), right: of(FAN_FACES.right) },
    deck: DECK_FACES.map(of),
    comment: (turn) => of(COMMENT_FACES[turn % COMMENT_FACES.length]!),
    endRow: (count) => {
      const row = ROW_FACES.filter((code) => listed.has(code)).map(of);
      return row.length === 0 ? Array.from({ length: count }, () => defaultFace) : row;
    },
  };
}
