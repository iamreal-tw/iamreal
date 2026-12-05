// The opacity of the two lower stops and the upper stop of the shade
// (design/DESIGN.md, 字後面的漸層). Published levels keep these values.
export const SHADE = {
  light: { low: [0.52, 0.37], top: 0.33 },
  standard: { low: [0.86, 0.62], top: 0.55 },
  deep: { low: [0.94, 0.78], top: 0.70 },
} as const;

export type Shade = "none" | keyof typeof SHADE;

/** The colour and shape are the same at every level (design/tokens.json, --card-shade and its variants). */
export const SHADE_SHAPE = { colour: "#0C0A1C", radiusX: 1.3, radiusY: 1.05, stops: [0.4, 0.74], topEnds: 0.3 } as const;

export function isShade(value: unknown): value is Shade {
  return value === "none" || (typeof value === "string" && Object.hasOwn(SHADE, value));
}

/** Read the current and legacy forms in the listing file and from the studio. */
export function readShade(value: unknown): Shade | undefined {
  if (value === true) return "standard";
  if (value === false) return "none";
  return isShade(value) ? value : undefined;
}
