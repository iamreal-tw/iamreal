// Published levels keep their opacities and their stored codes.
import contract from "../../design/face-contract.json" with { type: "json" };

export const { levels: SHADE_LEVELS, shape: SHADE_SHAPE } = contract.shade;
export type Shade = keyof typeof SHADE_LEVELS;
const { defaultLevel } = contract.shade;
if (!isShade(defaultLevel)) throw new Error(`Unknown default shade: ${defaultLevel}`);
export const DEFAULT_SHADE = defaultLevel;
export const SHADE_ORDER = (Object.keys(SHADE_LEVELS) as Shade[]).sort((a, b) => SHADE_LEVELS[a].displayOrder - SHADE_LEVELS[b].displayOrder);
const byStoredCode = new Map(SHADE_ORDER.map((level) => [SHADE_LEVELS[level].storedCode, level]));

export function isShade(value: unknown): value is Shade {
  return typeof value === "string" && Object.hasOwn(SHADE_LEVELS, value);
}

export const storedShade = (code: number): Shade | undefined => byStoredCode.get(code);

/** Normalize form and Studio inputs before validation. Snapshots always use level names. */
export function readShade(value: unknown): Shade | undefined {
  if (typeof value === "boolean") {
    const level = contract.shade.legacyBoolean[value ? "true" : "false"];
    return isShade(level) ? level : undefined;
  }
  return isShade(value) ? value : undefined;
}
