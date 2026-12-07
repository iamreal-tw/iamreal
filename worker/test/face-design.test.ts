import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import contract from "../../design/face-contract.json" with { type: "json" };

const design = readFileSync(new URL("../../design/DESIGN.md", import.meta.url), "utf8");

function captures(pattern: RegExp): string[] {
  const match = pattern.exec(design);
  assert.ok(match, `Missing card design values: ${pattern}`);
  return match.slice(1);
}

test("the numbers written in DESIGN.md agree with the face contract", () => {
  assert.doesNotMatch(design, /\{\{/);
  const { card, shade, smallCard, linkPreview, contrastMinimumRatio } = contract;
  const ratio = [card.widthUnits / 10, card.heightUnits / 10];
  assert.deepEqual(captures(/真的卡的比例（([\d.]+) × ([\d.]+)）/).map(Number), ratio);
  assert.deepEqual(captures(/比例和自然人憑證相同\*\*（([\d.]+) × ([\d.]+)，`--card-ratio`）。圓角是卡寬的 ([\d.]+)%/).map(Number),
    [...ratio, card.cornerRadiusWidthPercent]);

  const [colour, radiusX, radiusY, middle, end, top] = captures(
    /顏色是 `(#[\dA-Fa-f]{6})`。左下為 `radial-gradient\(([\d.]+)% ([\d.]+)% at 0% 100%, …, … ([\d.]+)%, transparent ([\d.]+)%\)`，上方為 `linear-gradient\(180deg, …, transparent ([\d.]+)%\)`/,
  );
  assert.equal(colour, shade.shape.colour);
  assert.deepEqual([radiusX, radiusY, middle, end, top].map((value) => Number(value) / 100),
    [shade.shape.radiusX, shade.shape.radiusY, shade.shape.midStop, shade.shape.endStop, shade.shape.topEnds]);

  const levels = Object.entries(shade.levels).sort(([, a], [, b]) => a.displayOrder - b.displayOrder);
  const rows = [...design.matchAll(/^ +\| (\S+)（`([a-z]+)`） \| (—|[\d.]+)\s*(?:／([\d.]+) )?\| (—|[\d.]+) \|$/gm)];
  assert.deepEqual(rows.map(([, label, level, first, second, upper]) => [label, level, first === "—" ? [] : [first, second, upper].map(Number)]),
    levels.map(([level, value]) => [value.label, level, "low" in value ? [value.low.first, value.low.middle, value.top] : []]));

  const { x, y, width, height } = smallCard.cropUnits;
  assert.deepEqual(captures(/卡寬當 (\d+)、高當 (\d+)，它從 \((\d+), (\d+)\) 起，寬 (\d+)、高 (\d+)/).map(Number),
    [card.widthUnits, card.heightUnits, x, y, width, height]);
  assert.deepEqual(captures(/連結預覽圖\*\*：(\d+) × (\d+) 的白底，只有卡，在中間，上下留 (\d+) 像素/).map(Number),
    [linkPreview.widthPx, linkPreview.heightPx, linkPreview.verticalInsetPx]);
  assert.deepEqual(captures(/島民證明卡上的字是例外：字和它後面的圖，對比至少 ([\d.]+):1/).map(Number), [contrastMinimumRatio]);
});
