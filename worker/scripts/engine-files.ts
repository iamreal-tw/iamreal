// Prepare the CRL mirror's Poseidon2 WASM module for bundling.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const WORKER_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Where the files are written. */
export const GENERATED_DIR = join(WORKER_DIR, "generated");

/** The module's file name in `generated/`. */
export const WASM_FILE = "barretenberg.wasm";

/** SHA-256 of the unpacked module of bb.js 6.0.0: 18,278,515 bytes (#16). */
export const WASM_SHA256 = "88c435ec45998ad74b51b25659b37e59b4beea256073138415547f8153f9ead9";

/** bb.js as installed for this directory. */
export function defaultSource(): string {
  return join(WORKER_DIR, "node_modules", "@aztec-foundation", "bb.js",
    "dest", "browser", "barretenberg_wasm", "fetch_code", "browser", "barretenberg.js");
}

const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/** `bytes`, if their SHA-256 is `expected`; throws otherwise, naming `what` they are. */
function requireSha256(what: string, bytes: Uint8Array, expected: string): Uint8Array {
  const got = sha256(bytes);
  if (got !== expected) throw new Error(`${what} has SHA-256 ${got}, not ${expected}: the build stops`);
  return bytes;
}

/** The module inside bb.js's file, unpacked. Throws if the file is not written the way 6.0.0 writes it. */
function unpackWasmFrom(file: string): Uint8Array {
  const m = /^const barretenberg = "data:application\/gzip;base64,([A-Za-z0-9+/=]+)";\s*export default barretenberg;\s*$/.exec(readFileSync(file, "utf8"));
  if (!m) throw new Error(`${file} is not bb.js 6.0.0's file with the module in it`);
  return gunzipSync(Buffer.from(m[1]!, "base64"));
}

/** Writes `bytes` to `path` unless that is what the file already holds; never leaves half a file. */
function writeIfDifferent(path: string, bytes: Uint8Array): void {
  try {
    if (Buffer.compare(readFileSync(path), bytes) === 0) return;
  } catch {
    // Not there yet.
  }
  const partial = `${path}.${process.pid}.partial`;
  writeFileSync(partial, bytes);
  renameSync(partial, path);
}

/** Writes the mirror's WASM module after checking its SHA-256. */
export function prepareEngineFiles(source: string = defaultSource(), outDir: string = GENERATED_DIR): void {
  const wasm = requireSha256(`the module in ${source}`, unpackWasmFrom(source), WASM_SHA256);
  mkdirSync(outDir, { recursive: true });
  writeIfDifferent(join(outDir, WASM_FILE), wasm);
}
