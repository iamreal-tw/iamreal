/** Remove the pause once both the web prover and the Worker Container are ready. */
export const CARD_PROOF_FLOW_PAUSE: string | null = "card proof flow awaits the web prover and Worker Container (#1323, #1324, #1325)";

/** Reports a temporary skip before a flow starts its test servers. */
export function skipFlow(reason: string): void {
  console.log(`SKIP ${reason}`);
  process.exit(0);
}
