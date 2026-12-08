// Circuit identities and serialization lengths from spec/proof-verification.md.
// These values are candidates from the circuit build and must be checked
// against the completed build before this integration branch is merged.
export const CIRCOM_CIRCUITS = {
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

export type CircomCircuitName = keyof typeof CIRCOM_CIRCUITS;

export const CIRCOM_CIRCUIT_NAMES = Object.keys(CIRCOM_CIRCUITS) as CircomCircuitName[];
