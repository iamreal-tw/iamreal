// The circuit files checked against the pinned digests in
// circuits/card-proof/artifacts.sha256 and spec/proof-verification.md.
import { type Fetch, getBytes } from "../api.ts";
import { BASE } from "../base.ts";
import { sha256Hex } from "iamreal-protocol/bytes.ts";
import type { CircuitName } from "../issuers.ts";

interface CircuitFiles {
  bits: 2048 | 4096;
  path: string;
  sha256: string;
  keyBytes: number;
  keySha256: string;
  vkSha256: string;
  publicInputs: number;
  proofBytes: number;
}

export const CIRCUITS: Readonly<Record<CircuitName, Readonly<CircuitFiles>>> = Object.freeze({
  card_proof_rs2048: Object.freeze({
    bits: 2048,
    path: `${BASE}spartan/card_proof_rs2048.wasm`,
    sha256: "ab98de02e6ed3cd536ff23c009ea48ed3e8e35b0350aedde7fc55d361f985a95",
    keyBytes: 507_637_274,
    keySha256: "bee591ddab9fd9090989aa7daf8928f92bea5d39d69d45d961f5a7f425c48f12",
    vkSha256: "0831e66d3a9f7dc9f553648a8659349a8caaf9a019bbb5a0fbb54fc650d4a9b1",
    publicInputs: 23,
    proofBytes: 112_459,
  }),
  card_proof_rs4096: Object.freeze({
    bits: 4096,
    path: `${BASE}spartan/card_proof_rs4096.wasm`,
    sha256: "ded345d7532a4a2d010d7ee498c8e7598c4c3055eef4ad2388473c893d3713a3",
    keyBytes: 618_502_234,
    keySha256: "3217b764d89861d100ba4d68430f4f2a2defb7b8a710ca7583500bf2192cf1d8",
    vkSha256: "fa82b2729940f12b6a59c5029260243e41bf76dc381a89f1be6c84da0a07fd35",
    publicInputs: 40,
    proofBytes: 113_003,
  }),
});

export const WITNESS_CALCULATOR_PATH = `${BASE}spartan/witness-calculator.js`;

export function provingKeyPath(name: CircuitName): string {
  return `/proving-keys/${CIRCUITS[name].keySha256}.key.gz`;
}

export class ArtifactError extends Error {
  readonly path: string;
  constructor(path: string, detail: string) {
    super(`${path}: ${detail}`);
    this.path = path;
  }
}

/** Fetches a file and checks its SHA-256. */
export async function fetchChecked(fetchFn: Fetch, path: string, sha256: string): Promise<Uint8Array> {
  let bytes: Uint8Array;
  try {
    bytes = await getBytes(fetchFn, path);
  } catch {
    throw new ArtifactError(path, "could not be fetched");
  }
  if ((await sha256Hex(bytes)) !== sha256) throw new ArtifactError(path, "SHA-256 is not the expected one");
  return bytes;
}
