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
