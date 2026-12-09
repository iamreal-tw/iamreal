/** Remove the pause once the web prover is ready. */
export const CARD_PROOF_FLOW_PAUSE: string | null = "card proof flow awaits the web prover (#1323)";

/** Reports a temporary skip before a flow starts its test servers. */
export function skipFlow(reason: string): void {
  console.log(`SKIP ${reason}`);
  process.exit(0);
}
