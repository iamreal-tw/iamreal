import contract from "../../design/face-contract.json" with { type: "json" };
import { DEFAULT_SHADE, SHADE_LEVELS, SHADE_ORDER, SHADE_SHAPE } from "../../worker/src/face-shade.ts";

const { submission, card, smallCard, linkPreview } = contract;
const percent = (fraction: number): number => Number((fraction * 100).toFixed(8));

/** Values authored as {{name}} in the card design documents. */
const values = new Map<string, number | string>([
  ["submissionWidthPx", submission.widthPx],
  ["submissionHeightPx", submission.heightPx],
  ["submissionMaxMiB", submission.maxBytes / (1024 * 1024)],
  ["pngBitDepth", submission.png.bitDepth],
  ["contrastMinimumRatio", contract.contrastMinimumRatio],
  ["cardWidthMm", card.widthUnits / 10],
  ["cardHeightMm", card.heightUnits / 10],
  ["cardWidthUnits", card.widthUnits],
  ["cardHeightUnits", card.heightUnits],
  ["cardCornerPercent", card.cornerRadiusWidthPercent],
  ["shadeDefaultLabel", SHADE_LEVELS[DEFAULT_SHADE].label],
  ["shadeFigures", SHADE_ORDER.map((level) => `![${SHADE_LEVELS[level].label}](/guidelines/${level}.png)`).join("\n")],
  ["shadeOptions", SHADE_ORDER.map((level) => SHADE_LEVELS[level].label).join("、")],
  ["shadeLevelCount", new Intl.NumberFormat("zh-TW-u-nu-hanidec").format(SHADE_ORDER.length)],
  ["shadeColour", SHADE_SHAPE.colour],
  ["shadeRadiusXPercent", percent(SHADE_SHAPE.radiusX)],
  ["shadeRadiusYPercent", percent(SHADE_SHAPE.radiusY)],
  ["shadeMidStopPercent", percent(SHADE_SHAPE.midStop)],
  ["shadeEndStopPercent", percent(SHADE_SHAPE.endStop)],
  ["shadeTopEndsPercent", percent(SHADE_SHAPE.topEnds)],
  ["smallCropX", smallCard.cropUnits.x],
  ["smallCropY", smallCard.cropUnits.y],
  ["smallCropWidth", smallCard.cropUnits.width],
  ["smallCropHeight", smallCard.cropUnits.height],
  ["previewWidthPx", linkPreview.widthPx],
  ["previewHeightPx", linkPreview.heightPx],
  ["previewInsetPx", linkPreview.verticalInsetPx],
]);
const opacity = (value: number): string => value.toFixed(2).replace(/^0(?=\.)/, "");
for (const level of SHADE_ORDER) {
  const shade = SHADE_LEVELS[level];
  if (!("low" in shade)) continue;
  values.set(`shade.${level}.low`, `${opacity(shade.low.first)}／${opacity(shade.low.middle)}`);
  values.set(`shade.${level}.top`, opacity(shade.top));
}

export function substituteFaceContract(copy: string): string {
  const resolved = copy.replace(/\{\{([^{}]*)\}\}/g, (_, name: string) => {
    const value = values.get(name);
    if (value === undefined) throw new Error(`Unknown face contract placeholder: ${name}`);
    return String(value);
  });
  if (/\{\{|\}\}/.test(resolved)) throw new Error("Invalid face contract placeholder");
  return resolved;
}
