/** Reports a temporary skip before a flow starts its test servers. */
export function skipFlow(reason: string): void {
  console.log(`SKIP ${reason}`);
  process.exit(0);
}
