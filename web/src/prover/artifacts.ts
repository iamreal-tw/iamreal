// The circuit files checked against the pinned digests in
// circuits/card-proof/artifacts.sha256 and spec/proof-verification.md.
import { type Fetch, getBytes } from "../api.ts";
import { BASE } from "../base.ts";
import { CIRCUITS as FORMATS, PROVING_KEYS, provingKeyPath as pathOfKey } from "iamreal-protocol/circuits.ts";
import { sha256Hex } from "iamreal-protocol/bytes.ts";
import type { CircuitName } from "../issuers.ts";

interface CircuitFiles {
  bits: 2048 | 4096;
  path: string;
  sha256: string;
  keyBytes: number;
  keySha256: string;
  verificationKeySha256: string;
  publicInputCount: number;
  proofLength: number;
}

// The rebuild names a circuit's file by its issuer's key size, whatever the row is called.
export const CIRCUITS: Readonly<Record<CircuitName, Readonly<CircuitFiles>>> = Object.freeze({
  card_proof_rs2048_v2: Object.freeze({
    ...FORMATS.card_proof_rs2048_v2,
    bits: 2048,
    path: `${BASE}spartan/card_proof_rs2048.wasm`,
    sha256: "e50727a50642a6890b551e8afe2d825b073cb650ac2f247dd839054ade576b0d",
    ...PROVING_KEYS.card_proof_rs2048_v2,
  }),
  card_proof_rs4096_v2: Object.freeze({
    ...FORMATS.card_proof_rs4096_v2,
    bits: 4096,
    path: `${BASE}spartan/card_proof_rs4096.wasm`,
    sha256: "8e86707d9a0a41e794cd453ae5d9d0d794435c21ef34c5a53b3ed4b5c5b5c5ed",
    ...PROVING_KEYS.card_proof_rs4096_v2,
  }),
});

export function provingKeyPath(name: CircuitName): string {
  return pathOfKey(CIRCUITS[name]);
}

export class ArtifactError extends Error {
  readonly path: string;
  readonly integrity: boolean;
  constructor(path: string, detail: string, integrity = false) {
    super(`${path}: ${detail}`);
    this.path = path;
    this.integrity = integrity;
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
