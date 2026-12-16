import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** A failure of the witness generator, without a verdict from the circuit. */
export class ExecutorError extends Error {}

export const firstLine = (error) => String(error?.message ?? error).split("\n")[0];
