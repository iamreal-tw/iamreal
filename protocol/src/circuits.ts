// The circuit table of spec/proof-verification.md. The record format
// recognizes these proof lengths, and verification selects a row by digest.
export const CIRCUITS = {
  card_proof_rs2048: {
    issuer: "G2",
    publicInputCount: 23,
    proofLength: 112459,
    verificationKeySha256: "0831e66d3a9f7dc9f553648a8659349a8caaf9a019bbb5a0fbb54fc650d4a9b1",
  },
  card_proof_rs4096: {
    issuer: "G3",
    publicInputCount: 40,
    proofLength: 113003,
    verificationKeySha256: "fa82b2729940f12b6a59c5029260243e41bf76dc381a89f1be6c84da0a07fd35",
  },
} as const;

export type CircuitName = keyof typeof CIRCUITS;
export const CIRCUIT_NAMES = Object.keys(CIRCUITS) as CircuitName[];

// The browser and deployment checks use the same uncompressed lengths and digests.
export const PROVING_KEYS = {
  card_proof_rs2048: {
    keyBytes: 507_637_274,
    keySha256: "bee591ddab9fd9090989aa7daf8928f92bea5d39d69d45d961f5a7f425c48f12",
  },
  card_proof_rs4096: {
    keyBytes: 618_502_234,
    keySha256: "3217b764d89861d100ba4d68430f4f2a2defb7b8a710ca7583500bf2192cf1d8",
  },
} as const;

export function provingKeyPath(key: { keySha256: string }): string {
  return `/proving-keys/${key.keySha256}.key.gz`;
}

export const PRODUCTION_PROVING_KEY_ORIGIN = "https://keys.iamreal.tw";
export const TEST_PROVING_KEY_ORIGIN = "https://test-keys.iamreal.tw";

/** Dedicated R2 buckets and their public domains. The browser bundles only its target's origin. */
export const PROVING_KEY_STORAGE = {
  production: { bucket: "iamreal-keys", origin: PRODUCTION_PROVING_KEY_ORIGIN },
  test: { bucket: "iamreal-test-keys", origin: TEST_PROVING_KEY_ORIGIN },
} as const;
