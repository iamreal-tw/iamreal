import { vectors } from "./vectors.ts";

export const recordVectors = vectors("record-circom.json");

const tokens = Object.entries(recordVectors.tokens as Record<string, { block: string; repeat: number; suffix: string }>)
  .map(([token, { block, repeat, suffix }]) => [token, block.repeat(repeat) + suffix] as const);

/** Expands the placeholder proofs in a circom record vector. */
export function filled(text: string): string {
  for (const [token, value] of tokens) text = text.replaceAll(token, () => value);
  return text;
}
