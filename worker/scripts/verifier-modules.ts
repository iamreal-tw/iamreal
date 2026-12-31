// `node --experimental-strip-types scripts/verifier-modules.ts REBUILT_VK_DIRECTORY`:
// makes generated/verifier/, the files src/verifier-modules.ts imports. The
// keys are the directory's (verifier/spartan-verify/rebuild-keys.sh), in the
// compact form of verifier/spartan-verify-stream, whose build-keys.sh checks
// that each gives back the published key. The wasm that builds the CRLs'
// trees is with them (device-core/checks/build-wasm.sh).
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { CIRCUITS, type CircuitName } from "iamreal-protocol/circuits.ts";
import { deployEnvironment } from "./deploy-environment.ts";

const PACKAGE = fileURLToPath(new URL("../../verifier/spartan-verify-stream", import.meta.url));
const CHECKS = fileURLToPath(new URL("../../device-core/checks", import.meta.url));
const VECTORS = fileURLToPath(new URL("../../spec/vectors/spartan-verify", import.meta.url));
const GENERATED = fileURLToPath(new URL("../generated", import.meta.url));

export const VERIFIER_WASM = "spartan_verify_stream.wasm";
export const TREE_WASM = "crl_tree_step.wasm";
export const compactKeyName = (circuit: string): string => `${circuit}.irvk.gz.bin`;
/** The name of each proof and its public inputs, and the vector it is a copy of. The two circuits of an issuer have the same public inputs. */
export const VERIFIER_VECTORS = {
  "g2-valid.proof.bin": "valid.proof",
  "g2-public-inputs.bin": "public-inputs.bin",
  "g3-valid.proof.bin": "g3-valid.proof",
  "g3-public-inputs.bin": "g3-public-inputs.bin",
  "g2v2-valid.proof.bin": "v2-valid.proof",
  "g2v2-public-inputs.bin": "public-inputs.bin",
  "g3v2-valid.proof.bin": "g3-v2-valid.proof",
  "g3v2-public-inputs.bin": "g3-public-inputs.bin",
} as const;
/** The proof of each circuit among them, by how its two names begin. */
export const VECTOR_OF_CIRCUIT: Readonly<Record<CircuitName, string>> = {
  card_proof_rs2048: "g2",
  card_proof_rs4096: "g3",
  card_proof_rs2048_v2: "g2v2",
  card_proof_rs4096_v2: "g3v2",
};

function run(command: string, ...args: string[]): void {
  runIn(PACKAGE, command, ...args);
}

function runIn(directory: string, command: string, ...args: string[]): void {
  const result = spawnSync(join(directory, command), args, { stdio: "inherit", env: deployEnvironment() });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed`);
}

/**
 * Spartan2 as the package's build uses it, made if it is not there. Every time compared with a fresh copy of the
 * pinned commit and the patch: a directory left from before is built as it is, whatever is in it. Throws if they differ.
 */
export function checkedSpartan2(directory = PACKAGE): void {
  if (!existsSync(join(directory, "spartan2-patched"))) runIn(directory, "patched-spartan2.sh");
  runIn(directory, "patched-spartan2.sh", "--check");
}

/** `testEntries` adds the module with the entries for tests. */
export function buildVerifierModules(keys: string, testEntries = false): void {
  checkedSpartan2();
  mkdirSync(GENERATED, { recursive: true });
  const out = mkdtempSync(join(GENERATED, "verifier-"));
  try {
    run("build-wasm.sh", out);
    runIn(CHECKS, "build-wasm.sh", out);
    if (testEntries) run("build-wasm.sh", "--test-entries", out);
    const compact = join(out, "keys");
    run("build-keys.sh", resolve(keys), compact);
    for (const { verificationKeySha256 } of Object.values(CIRCUITS)) {
      writeFileSync(join(out, compactKeyName(verificationKeySha256)), gzipSync(readFileSync(join(compact, `${verificationKeySha256}.irvk`)), { level: 9 }));
    }
    rmSync(compact, { recursive: true });
    for (const [name, vector] of Object.entries(VERIFIER_VECTORS)) copyFileSync(join(VECTORS, vector), join(out, name));
    rmSync(join(GENERATED, "verifier"), { recursive: true, force: true });
    renameSync(out, join(GENERATED, "verifier"));
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const testEntries = args[0] === "--test-entries";
  const [keys, ...extra] = testEntries ? args.slice(1) : args;
  if (!keys || extra.length > 0) throw new Error("usage: verifier-modules.ts [--test-entries] REBUILT_VK_DIRECTORY");
  buildVerifierModules(keys, testEntries);
}
