import { createHash } from "node:crypto";
import { bytesOfBigint } from "iamreal-protocol/bytes.ts";

export const sha256Hex = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
export const bytes32 = (x: bigint): Uint8Array => bytesOfBigint(x, 32);
