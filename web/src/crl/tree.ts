export const TREE_DEPTH = 128;
// Matches the WASI reactor's subtree result (device-core/checks/src/tree.rs).
export const TREE_PART_BYTES = (TREE_DEPTH + 4) * 32;

export interface AbsenceProof {
  root: bigint;
  /** From the root down, zero after the end of the path; 128 entries. */
  siblings: bigint[];
  isOld0: boolean;
  oldKey: bigint;
  oldValue: bigint;
}

export type TreeResult = { inTree: false; proof: AbsenceProof } | { inTree: true; root: bigint };
