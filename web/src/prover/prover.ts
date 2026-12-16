import type { CircuitName } from "../issuers.ts";

/** The desktop browser prover uses one thread. */
export interface ThreadMode {
  threads: 1;
}

export interface ProofResult {
  proof: Uint8Array;
  publicInputs: bigint[];
}

export interface KeyDownloadProgress {
  received: number;
  total: number | null;
}

export interface Prover {
  ready(): Promise<ThreadMode>;
  /** Checks the witness calculator's SHA-256 before the card signs. */
  preloadCircuit(name: CircuitName): Promise<void>;
  /** Downloads and authenticates the proving key before the card signs. */
  loadKey(name: CircuitName, signal: AbortSignal, onDownload?: (progress: KeyDownloadProgress) => void): Promise<void>;
  /** Makes at most one proof, after checking the witness's public inputs. */
  prove(name: CircuitName, inputs: Record<string, unknown>, expected: bigint[], signal: AbortSignal, onWitnessReady?: () => void): Promise<ProofResult>;
}
