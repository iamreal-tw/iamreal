// The native spartan-verify and iamreal-crl-root behind an HTTP server on this
// computer (native-verifier.py), which the test build can ask in place of the
// Worker's own objects (`nativeVerifierUrl`).
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { CIRCUITS } from "iamreal-protocol/circuits.ts";
import { WORKER_DIR } from "./build.ts";
import { CRL_ROOT_COMMAND } from "./harness.ts";

export async function startNativeVerifier(out: string, inputs: {
  artifacts?: string;
  verifier?: string;
  verdictTimeoutSeconds?: number;
  verifierThreads?: number;
  requestTiming?: boolean;
} = {}) {
  const artifacts = inputs.artifacts ?? process.env.IAMREAL_CARD_PROOF_BUILD;
  const command = inputs.verifier ?? process.env.IAMREAL_SPARTAN_VERIFY;
  if (!artifacts || !command) throw new Error("Set IAMREAL_CARD_PROOF_BUILD and IAMREAL_SPARTAN_VERIFY");
  const verifier = resolve(command);
  const keys = join(out, "vk");
  mkdirSync(keys);
  const keyOf = (digest: string): string => join(keys, `${digest}.vk`);
  // The keys of an older app's circuits, rebuilt from its commit (.github/old-apps/): still taken while both are.
  const older = process.env.IAMREAL_OLD_CARD_PROOF_BUILD;
  if (older) {
    for (const bits of ["2048", "4096"]) {
      const key = resolve(older, bits, "verifying.key");
      symlinkSync(key, keyOf(createHash("sha256").update(readFileSync(key)).digest("hex")));
    }
  }
  for (const row of Object.values(CIRCUITS)) {
    if (existsSync(keyOf(row.verificationKeySha256))) continue;
    symlinkSync(resolve(artifacts, row.issuer === "G2" ? "2048" : "4096", "verifying.key"), keyOf(row.verificationKeySha256));
  }

  const args = ["-I", join(WORKER_DIR, "test", "native-verifier.py"), "--verifier", verifier,
    ...Object.values(CIRCUITS).flatMap((row) => ["--circuit", `${row.verificationKeySha256}:${row.proofLength}:${row.publicInputCount}`]),
    "--keys", keys, "--tree-builder", CRL_ROOT_COMMAND,
  ];
  if (inputs.verdictTimeoutSeconds !== undefined) args.push("--verdict-timeout", String(inputs.verdictTimeoutSeconds));
  if (inputs.verifierThreads !== undefined) args.push("--verifier-threads", String(inputs.verifierThreads));
  if (inputs.requestTiming) args.push("--report-request-timing");
  const child = spawn("python3", args, { stdio: ["ignore", "pipe", "inherit"] });
  const ended = new Promise<void>((resolve) => child.once("close", () => resolve()));
  const close = async (): Promise<void> => {
    child.kill();
    await ended;
  };
  const stdout = createInterface({ input: child.stdout });
  const port = await new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("The native verifier server did not start")), 30_000);
    stdout.once("line", (line) => resolve(Number(line)));
    child.once("error", reject);
    void ended.then(() => reject(new Error("The native verifier server exited")));
    void ended.then(() => clearTimeout(timer));
    stdout.once("line", () => clearTimeout(timer));
  }).catch(async (error: unknown) => {
    await close();
    throw error;
  });
  if (!Number.isInteger(port) || port < 1 || port > 65535 || port === 61161) {
    await close();
    throw new Error("The native verifier server returned an invalid port");
  }
  return { origin: `http://127.0.0.1:${port}`, verifier, keys, close };
}
