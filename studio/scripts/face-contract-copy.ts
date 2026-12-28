import contract from "../../design/face-contract.json" with { type: "json" };
import { SHADE_LEVELS, SHADE_ORDER } from "../../worker/src/face-shade.ts";

const { submission, sourceImage, card } = contract;

/** Values authored as {{name}} in the guideline source. */
const values = new Map<string, number | string>([
  ["submissionWidthPx", submission.widthPx],
  ["submissionHeightPx", submission.heightPx],
  ["sourceFormats", Object.keys(sourceImage.formats).map((format) => format === "webp" ? "WebP" : format.toUpperCase()).join("、")],
  ["sourceMinWidthPx", sourceImage.minWidthPx],
  ["sourceMinHeightPx", sourceImage.minHeightPx],
  ["sourceMaxMiB", sourceImage.maxBytes / (1024 * 1024)],
  ["sourceMaxSidePx", sourceImage.maxSidePx],
  ["sourceMaxPixels", sourceImage.maxPixels.toLocaleString("zh-TW")],
  ["contrastMinimumRatio", contract.contrastMinimumRatio],
  ["cardWidthMm", card.widthUnits / 10],
  ["cardHeightMm", card.heightUnits / 10],
  ["cardCornerPercent", card.cornerRadiusWidthPercent],
  ["shadeFigures", SHADE_ORDER.map((level) => `![白色字・${SHADE_LEVELS[level].label}](/guidelines/${level}.png)`).join("\n")],
  ["shadeOptions", SHADE_ORDER.filter((level) => level !== "none").map((level) => SHADE_LEVELS[level].label).join("、")],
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
