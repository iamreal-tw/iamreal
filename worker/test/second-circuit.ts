// A second circuit of the G3 issuer key, for the tests of several circuits of
// one issuer. It is made up: no key has this digest.
import { CIRCUITS, CIRCUIT_NAMES, type CircuitName } from "iamreal-protocol/circuits.ts";

/** After the table's rows, as a new circuit is added. */
export const G3_SECOND = {
  issuer: "G3",
  publicInputCount: CIRCUITS.card_proof_rs4096.publicInputCount,
  proofLength: CIRCUITS.card_proof_rs4096.proofLength,
  verificationKeySha256: "2".repeat(64),
} as const;
export const G3_SECOND_NAME = "card_proof_rs4096_second";

/** Runs `work` with the circuit in this process's table. A module that reads the table as it starts sees it if imported in `work`. */
export async function withG3Second(work: (name: CircuitName, row: typeof G3_SECOND) => Promise<void>): Promise<void> {
  const table = CIRCUITS as unknown as Record<string, typeof G3_SECOND>;
  const names = CIRCUIT_NAMES as string[];
  table[G3_SECOND_NAME] = G3_SECOND;
  names.push(G3_SECOND_NAME);
  try {
    await work(G3_SECOND_NAME as CircuitName, G3_SECOND);
  } finally {
    delete table[G3_SECOND_NAME];
    names.splice(names.indexOf(G3_SECOND_NAME), 1);
  }
}
