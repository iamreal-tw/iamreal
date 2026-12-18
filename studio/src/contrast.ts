import { type BlockContrast, CONTRAST_LEAST, completeCheck, contrastShown, leastOf, tooFaint } from "../../worker/src/face-check.ts";
import type { WordBlock } from "../../worker/src/pages/card-image.ts";
import { APPEARANCES, type Appearance, type AppearanceContrasts, firstAppearance } from "./work.ts";

export const BLOCKS: Readonly<Record<WordBlock, string>> = { mark: "左上角 logo 裡的台灣島", name: "左上角的「島民證明」", ordinal: "右上角的「第 N 張」", signed: "右上角的日期", say: "帳號名稱上方的那一句話", account: "帳號名稱" };

export function contrastSummary(results: readonly BlockContrast[] | undefined): string {
  if (!completeCheck(results)) return "尚無結果";
  const minimum = Math.min(...results.map(({ contrast }) => contrast));
  return `最低對比 ${contrastShown(minimum)}:1 · ${minimum >= CONTRAST_LEAST ? "通過" : "未通過"}`;
}

export function trialResults(measurements: AppearanceContrasts) {
  const choice = (results: readonly BlockContrast[]) => ({
    summary: contrastSummary(results),
    faint: tooFaint(leastOf(results)).map(({ block }) => BLOCKS[block]),
    cells: results.map(({ account, block, contrast }) => ({
      account, block, ratio: `${contrastShown(contrast)}:1`, failed: contrast < CONTRAST_LEAST,
    })),
  });
  const choices = Object.fromEntries(APPEARANCES.map(key => [key, choice(measurements[key])])) as Record<Appearance, ReturnType<typeof choice>>;
  return { first: firstAppearance(measurements), choices };
}
