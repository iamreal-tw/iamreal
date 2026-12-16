import type { Buffer } from "node:buffer";

export const POINT_BYTES: number;
export function readCardProofInstance(proof: Buffer): { rows: Buffer; offset: number };
