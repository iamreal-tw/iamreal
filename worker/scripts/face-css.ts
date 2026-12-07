import contract from "../../design/face-contract.json" with { type: "json" };
import { SHADE_LEVELS, SHADE_ORDER, SHADE_SHAPE } from "../src/face-shade.ts";

/** The card custom properties shared by the site and the Studio preview. */
export function faceCss(): string {
  const { widthUnits, heightUnits, cornerRadiusWidthPercent } = contract.card;
  const percent = (fraction: number): string => `${Number((fraction * 100).toFixed(8))}%`;
  const { colour, radiusX, radiusY, midStop, endStop, topEnds } = SHADE_SHAPE;
  const channels = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16)).join(" ");
  const rgb = (opacity: number): string => `rgb(${channels} / ${opacity})`;
  const clear = rgb(0);

  return [
    `  --card-ratio: ${widthUnits / 10} / ${heightUnits / 10};`,
    `  --radius-card: ${cornerRadiusWidthPercent}% / ${Number((cornerRadiusWidthPercent * widthUnits / heightUnits).toFixed(2))}%;`,
    ...SHADE_ORDER.flatMap((level) => {
      const shade = SHADE_LEVELS[level];
      if (!("low" in shade)) return [];
      const token = level === "standard" ? "--card-shade" : `--card-shade-${level}`;
      return [`  ${token}: radial-gradient(${percent(radiusX)} ${percent(radiusY)} at 0% 100%, ${rgb(shade.low.first)}, ${rgb(shade.low.middle)} ${percent(midStop)}, ${clear} ${percent(endStop)}), linear-gradient(180deg, ${rgb(shade.top)}, ${clear} ${percent(topEnds)});`];
    }),
  ].join("\n");
}
