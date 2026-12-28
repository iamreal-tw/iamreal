import { type BlockContrast, CONTRAST_LEAST, completeCheck, contrastShown } from "../../worker/src/face-check.ts";
import type { WordBlock } from "../../worker/src/pages/card-image.ts";

export const BLOCKS: Readonly<Record<WordBlock, string>> = { mark: "左上角 logo 裡的台灣島", name: "左上角的「島民證明」", ordinal: "右上角的「第 N 張」", signed: "右上角的日期", say: "帳號名稱上方的那一句話", account: "帳號名稱" };

export function contrastSummary(results: readonly BlockContrast[] | undefined): string {
  if (!completeCheck(results)) return "尚無結果";
  const minimum = Math.min(...results.map(({ contrast }) => contrast));
  return `最低對比 ${contrastShown(minimum)}:1 · ${minimum >= CONTRAST_LEAST ? "通過" : "未通過"}`;
}
