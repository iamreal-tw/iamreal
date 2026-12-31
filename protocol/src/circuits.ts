// The circuit table of spec/proof-verification.md, row for row. The record
// format recognizes these proof lengths, and verification selects a row by
// digest. Rows are appended: the last row of an issuer is the one the current
// sources build and a device proves with.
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
  card_proof_rs2048_v2: {
    issuer: "G2",
    publicInputCount: 23,
    proofLength: 112459,
    verificationKeySha256: "c2327a0a2c7f809a0a9bbb86b9b85a85562f402e9f2daa21d285ea7d5bbcdc46",
  },
  card_proof_rs4096_v2: {
    issuer: "G3",
    publicInputCount: 40,
    proofLength: 113003,
    verificationKeySha256: "dd276c343353ae942b78e34f468cf2cc2a037991d15f71476109e53e8a61306a",
  },
} as const;

export type CircuitName = keyof typeof CIRCUITS;
export const CIRCUIT_NAMES = Object.keys(CIRCUITS) as CircuitName[];

/**
 * The RSA key size of each issuer (spec/issuers.md). The rebuild names its
 * files by it whatever the row is called: `card_proof_rs2048.wasm`,
 * `2048/proving.key`.
 */
export const ISSUER_KEY_BITS = { G2: 2048, G3: 4096 } as const;

/** The last row of an issuer. */
export function currentCircuit(issuer: keyof typeof ISSUER_KEY_BITS): CircuitName {
  return CIRCUIT_NAMES.filter((name) => CIRCUITS[name].issuer === issuer).at(-1)!;
}

// The proving key of the last row of each issuer: no proving key of an earlier
// row is kept. The browser and deployment checks use the same uncompressed
// lengths and digests.
export const PROVING_KEYS = {
  card_proof_rs2048_v2: {
    keyBytes: 508_418_434,
    keySha256: "abf298435351642c48b35ff563f99a384ebddfba86ee2af6a1f979bbb1375811",
  },
  card_proof_rs4096_v2: {
    keyBytes: 619_283_394,
    keySha256: "cee2f58fd65b8ef097e660543680a14dfb8575e4f6b643037620378df5b4cfe5",
  },
} as const;

/** The circuits a device proves with. */
export type CurrentCircuitName = keyof typeof PROVING_KEYS;

export function provingKeyPath(key: { keySha256: string }): string {
  return `/proving-keys/${key.keySha256}.key.gz`;
}

export const PRODUCTION_PROVING_KEY_ORIGIN = "https://keys.iamreal.tw";
export const TEST_PROVING_KEY_ORIGIN = "https://test-keys.iamreal.tw";

export const PROVING_KEY_ORIGINS = {
  production: PRODUCTION_PROVING_KEY_ORIGIN,
  test: TEST_PROVING_KEY_ORIGIN,
} as const;
