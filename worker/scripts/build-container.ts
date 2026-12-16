// Build before giving any command deployment credentials. The image contains
// only the verifier and its two checked public keys.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, createReadStream, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CIRCUITS } from "iamreal-protocol/circuits.ts";
import { deployEnvironment } from "./deploy-environment.ts";

const LOCAL_IMAGE = "iamreal-proof-verifier:local";
const root = fileURLToPath(new URL("../../", import.meta.url));

export async function prepareContainerKeys(keys: string): Promise<void> {
  const destination = join(root, "worker", "generated", "container-vk");
  mkdirSync(destination, { recursive: true });
  for (const { verificationKeySha256 } of Object.values(CIRCUITS)) {
    const name = `${verificationKeySha256}.vk`;
    const verified = join(destination, name);
    copyFileSync(join(keys, name), verified);
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(verified)) hash.update(chunk);
    if (hash.digest("hex") !== verificationKeySha256) throw new Error(`Wrong verification key SHA-256: ${name}`);
  }
}

export async function buildContainerImage(keys: string, tag: string): Promise<void> {
  await prepareContainerKeys(keys);
  const result = spawnSync("docker", [
    "build", "--platform", "linux/amd64", "--tag", tag, "--file", "worker/container.Dockerfile", ".",
  ], { cwd: root, stdio: "inherit", env: deployEnvironment() });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error("Docker failed to build the proof verifier");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [keys, tag = LOCAL_IMAGE] = process.argv.slice(2);
  if (!keys) throw new Error("usage: build-container.ts REBUILT_VK_DIRECTORY [IMAGE_TAG]");
  await buildContainerImage(keys, tag);
}
