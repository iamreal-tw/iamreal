import contract from "../../design/face-contract.json" with { type: "json" };

const { widthUnits, heightUnits, cornerRadiusWidthPercent } = contract.card;
export const CARD_RATIO_CSS = `${widthUnits / 10} / ${heightUnits / 10}`;
export const CARD_RADIUS_CSS = `${cornerRadiusWidthPercent}% / ${Number((cornerRadiusWidthPercent * widthUnits / heightUnits).toFixed(2))}%`;
