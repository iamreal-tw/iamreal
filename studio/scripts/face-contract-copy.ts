import contract from "../../design/face-contract.json" with { type: "json" };
import { DEFAULT_SHADE, SHADE_LEVELS, SHADE_ORDER } from "../../worker/src/face-shade.ts";

const { submission, sourceImage, card } = contract;

/** Values authored as {{name}} in the guideline source. */
const values = new Map<string, number | string>([
  ["submissionWidthPx", submission.widthPx],
  ["submissionHeightPx", submission.heightPx],
  ["submissionMaxMiB", submission.maxBytes / (1024 * 1024)],
  ["sourceFormats", Object.keys(sourceImage.formats).map((format) => format === "webp" ? "WebP" : format.toUpperCase()).join("、")],
  ["sourceMinWidthPx", sourceImage.minWidthPx],
  ["sourceMinHeightPx", sourceImage.minHeightPx],
  ["sourceMaxMiB", sourceImage.maxBytes / (1024 * 1024)],
  ["sourceMaxPixels", sourceImage.maxPixels.toLocaleString("zh-TW")],
  ["sourceMaxSidePx", sourceImage.maxSidePx],
  ["doubleWidthPx", submission.widthPx * 2],
  ["doubleHeightPx", submission.heightPx * 2],
  ["pngBitDepth", submission.png.bitDepth],
  ["contrastMinimumRatio", contract.contrastMinimumRatio],
  ["cardWidthMm", card.widthUnits / 10],
  ["cardHeightMm", card.heightUnits / 10],
  ["cardCornerPercent", card.cornerRadiusWidthPercent],
  ["shadeDefaultLabel", SHADE_LEVELS[DEFAULT_SHADE].label],
  ["shadeFigures", SHADE_ORDER.map((level) => `![${SHADE_LEVELS[level].label}](/guidelines/${level}.png)`).join("\n")],
  ["shadeOptions", new Intl.ListFormat("zh-TW", { type: "disjunction" }).format(SHADE_ORDER.map((level) => SHADE_LEVELS[level].label))],
]);

export function substituteFaceContract(copy: string): string {
  const resolved = copy.replace(/\{\{([^{}]*)\}\}/g, (_, name: string) => {
    const value = values.get(name);
    if (value === undefined) throw new Error(`Unknown face contract placeholder: ${name}`);
    return String(value);
  });
  if (/\{\{|\}\}/.test(resolved)) throw new Error("Invalid face contract placeholder");
  return resolved;
}
