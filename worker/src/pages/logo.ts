// The mark drawn here is the project's mark: Apache License 2.0 section 6 grants no permission to use it as a trademark (README.md, the licence section).
// The mark (web/src/ui/logo.tsx) as the visitors' pages draw it: the bar of
// every page (site-frame.tsx), the island proof card (proof-card.ts) and the
// link preview of a card (card-image.ts).
import { Html } from "./html.ts";

/**
 * The island of the mark (web/src/ui/logo.tsx), in its own coordinates: about
 * 29 wide and 58 high. The island proof card's default face draws the same
 * outline in dots (proof-card.ts).
 */
export const ISLAND_PATH =
  "M14.84 45.97 L13.85 48.00 L13.07 50.14 L12.75 52.17 L12.77 54.25 L12.55 56.14 L12.16 58.00 L10.62 57.46 L9.79 56.13 L9.59 53.94 L8.48 51.29 L8.06 50.54 L6.45 49.06 L4.99 48.32 L3.86 47.23 L4.01 47.32 L3.18 45.85 L2.54 44.28 L1.23 39.83 L0.78 38.76 L0.17 37.78 L0.00 36.81 L0.21 35.73 L0.77 34.12 L1.12 32.49 L0.84 30.29 L0.95 28.10 L1.37 27.13 L8.83 13.81 L10.85 10.98 L12.10 9.59 L13.14 8.02 L14.13 6.04 L15.34 4.22 L16.21 3.67 L20.49 2.04 L21.82 0.48 L22.89 0.00 L24.10 0.03 L24.89 0.77 L25.58 1.65 L26.31 2.12 L28.21 2.98 L29.04 3.81 L29.42 5.25 L28.26 6.60 L27.69 7.83 L27.58 9.18 L27.79 11.01 L27.82 12.85 L26.37 17.16 L24.83 19.84 L24.41 21.18 L23.94 24.50 L23.03 27.84 L22.26 32.06 L20.99 36.41 L20.28 38.23 L19.38 39.98 L17.25 43.27 Z";

/**
 * The mark's drawing, in its 64 by 64 box: the card, turned about a point,
 * with its chip; and the island (ISLAND_PATH), moved and scaled, with a line
 * around it in the colour of what is under the mark. LOGO, and the link
 * preview of a card (card-image.ts), draw these numbers.
 */
export const LOGO_DRAWING = {
  view: 64,
  turn: { degrees: -9, x: 27, y: 39 },
  card: { x: 3, y: 24, width: 46, height: 30, radius: 5.5 },
  chip: { x: 9.5, y: 31, width: 10, height: 8, radius: 2 },
  island: { x: 31.5, y: 3, scale: 0.97, stroke: 2.6 },
} as const;

/** The mark, as web/src/ui/logo.tsx draws it; its colours are classes of the style sheet. The island proof card draws it before its name (proof-card.ts). */
export const LOGO = (() => {
  const { view, turn, card, chip, island } = LOGO_DRAWING;
  const rect = (r: { x: number; y: number; width: number; height: number; radius: number }, name: string): string => `<rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" rx="${r.radius}" class="${name}"></rect>`;
  return new Html(
    `<svg class="logo" viewBox="0 0 ${view} ${view}" aria-hidden="true" focusable="false"><g class="logo-card"><g transform="rotate(${turn.degrees} ${turn.x} ${turn.y})">${rect(card, "logo-card-body")}${rect(chip, "logo-chip")}</g></g><g class="logo-island"><path d="${ISLAND_PATH}" transform="translate(${island.x} ${island.y}) scale(${island.scale})" class="logo-island-body" stroke-width="${island.stroke}" stroke-linejoin="round" paint-order="stroke"></path></g></svg>`,
  );
})();
