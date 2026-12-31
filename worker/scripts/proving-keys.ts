import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, createReadStream, createWriteStream, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { fileURLToPath } from "node:url";
import { CIRCUITS, type CurrentCircuitName, ISSUER_KEY_BITS, PROVING_KEYS, PROVING_KEY_ORIGINS, provingKeyPath } from "iamreal-protocol/circuits.ts";
import type { ProofLog as ProofLogKind } from "iamreal-protocol/scope.ts";
import { SITE_HOSTS } from "../src/site-hosts.ts";
import { PROVING_KEY_BUCKETS } from "./proving-key-buckets.ts";

type ProvingKey = { readonly keyBytes: number; readonly keySha256: string };
export type PackedProvingKey = ProvingKey & { readonly gzipSha256: string };

const KEYS = Object.values(PROVING_KEYS);
const GZIP_TYPE = "application/gzip";
const CACHE_CONTROL = "public, max-age=31536000, immutable";
const MANIFEST = new URL("../../circuits/card-proof/artifacts.sha256", import.meta.url);
const GZIP_MANIFEST = "gzip.sha256";
const R2_GZIP_MANIFEST = "r2-gzip.sha256";
const CHECK_GZIP = fileURLToPath(new URL("./check-proving-key-gzip.py", import.meta.url));

function keyFile(key: { keySha256: string }): string {
  return basename(provingKeyPath(key));
}

/** Check the pins after a strict single-member decode and return the gzip digest. */
function verifyUncompressedKey(file: string, key: ProvingKey): string {
  const result = spawnSync("python3", ["-I", CHECK_GZIP, file, String(key.keyBytes), key.keySha256], {
    encoding: "utf8", env: { PATH: process.env.PATH },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim());
  return result.stdout.trim();
}

async function gzipSha256(source: Readable): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of source) hash.update(chunk);
  return hash.digest("hex");
}

async function verifyPackedKey(source: Readable, key: PackedProvingKey): Promise<void> {
  if (await gzipSha256(source) !== key.gzipSha256) throw new Error(`gzip SHA-256 does not match for ${keyFile(key)}`);
}

/** Pack the outputs of this deployment's rebuild, under the names the browser requests. */
export async function packProvingKeys(build: string, out: string): Promise<void> {
  const pins = new Map(readFileSync(MANIFEST, "utf8").trim().split("\n").map((line) => {
    const [digest, name] = line.split(/\s+/);
    return [name, digest];
  }));
  mkdirSync(out);
  const entries: string[] = [];
  for (const [name, key] of Object.entries(PROVING_KEYS)) {
    // The rebuild names its files by the issuer's key size, whatever the row is called.
    const bits = String(ISSUER_KEY_BITS[CIRCUITS[name as CurrentCircuitName].issuer]);
    if (pins.get(`card_proof_rs${bits}.proving.key`) !== key.keySha256) throw new Error(`Browser and rebuild SHA-256 differ for ${name}`);
    const packed = join(out, keyFile(key));
    const file = openSync(packed, "wx");
    try {
      const gzip = spawnSync("gzip", ["-n", "-c", join(build, bits, "proving.key")], {
        stdio: ["ignore", file, "inherit"], env: { PATH: process.env.PATH },
      });
      if (gzip.status !== 0) throw new Error(`gzip failed for ${name}`, { cause: gzip.error });
    } finally {
      closeSync(file);
    }
    entries.push(`${verifyUncompressedKey(packed, key)}  ${keyFile(key)}`);
  }
  writeFileSync(join(out, GZIP_MANIFEST), `${entries.join("\n")}\n`, { flag: "wx" });
}

function readGzipManifest(dir: string, manifest: string): PackedProvingKey[] {
  const lines = readFileSync(join(dir, manifest), "utf8").trimEnd().split("\n");
  if (lines.length !== KEYS.length) throw new Error(`${manifest} must list both proving keys`);
  return KEYS.map((key, index) => {
    const entry = /^([a-f0-9]{64})  (\S+)$/.exec(lines[index]!);
    if (!entry || entry[2] !== keyFile(key)) throw new Error(`${manifest} has no digest for ${keyFile(key)} at line ${index + 1}`);
    return { ...key, gzipSha256: entry[1]! };
  });
}

/** Digests observed by the signed R2 GETs, which may differ from the build. */
export function readPublishedProvingKeys(dir: string): PackedProvingKey[] {
  return readGzipManifest(dir, R2_GZIP_MANIFEST);
}

type ObjectRequest = (path: string, output: string, upload?: string) => {
  status: string;
  contentType: string;
  contentEncoding: string;
  cacheControl: string;
};

/** Publish once, including when two deployments try to create the same object. */
export function publishProvingKey(key: ProvingKey, packed: string, downloaded: string, request: ObjectRequest): string {
  const path = provingKeyPath(key);
  const checkStored = (): string | null => {
    const result = request(path, downloaded);
    if (result.status === "404") return null;
    if (result.status !== "200") throw new Error(`R2 GET returned HTTP ${result.status}`);
    if (result.contentType !== GZIP_TYPE || result.contentEncoding !== "") throw new Error("Stored gzip has incorrect HTTP metadata");
    if (result.cacheControl !== CACHE_CONTROL) throw new Error("Stored gzip has incorrect Cache-Control");
    return verifyUncompressedKey(downloaded, key);
  };

  const existing = checkStored();
  if (existing !== null) {
    console.log(`Already present and verified: ${path}`);
    return existing;
  }
  const { status } = request(path, downloaded, packed);
  if (status !== "200" && status !== "412") throw new Error(`R2 conditional PUT returned HTTP ${status}`);
  const stored = checkStored();
  if (stored === null) throw new Error(`R2 object missing after conditional PUT returned HTTP ${status}`);
  console.log(`${status === "200" ? "Uploaded and verified" : "Concurrently uploaded and verified"}: ${path}`);
  return stored;
}

type R2Credentials = { accountId: string; accessKeyId: string; secretAccessKey: string };

export async function provingKeyBucket(env: ProofLogKind): Promise<string> {
  const bucket = PROVING_KEY_BUCKETS[env];
  // Read all Wrangler environments only to reject collisions with DATA.
  const { experimental_readRawConfig } = await import("wrangler");
  const config = fileURLToPath(new URL("../wrangler.jsonc", import.meta.url));
  const { rawConfig } = experimental_readRawConfig({ config });
  const configs: { r2_buckets?: { binding: string; bucket_name?: string }[] }[] = [rawConfig, ...Object.values(rawConfig.env ?? {})];
  if (configs.some(({ r2_buckets }) => r2_buckets?.some((r2) => r2.binding === "DATA" && r2.bucket_name === bucket))) {
    throw new Error(`The ${env} proving key bucket must be separate from DATA`);
  }
  return bucket;
}

export async function uploadProvingKeys(dir: string, env: ProofLogKind, credentials: R2Credentials): Promise<void> {
  const bucket = await provingKeyBucket(env);
  const { accountId, accessKeyId, secretAccessKey } = credentials;
  if (!/^[a-f0-9]{32}$/.test(accountId)) throw new Error("Invalid Cloudflare account ID");
  if (!/^[a-z0-9][a-z0-9-]+$/.test(bucket)) throw new Error("Invalid R2 bucket name");
  if (!/^[a-f0-9]{32}$/.test(accessKeyId) || !/^[a-f0-9]{64}$/.test(secretAccessKey)) {
    throw new Error("Set the R2 access key ID and secret access key for this deployment");
  }
  const request: ObjectRequest = (path, output, upload) => {
    const put = upload === undefined ? [] : [
      "--upload-file", upload,
      "--header", `Content-Type: ${GZIP_TYPE}`,
      "--header", `Cache-Control: ${CACHE_CONTROL}`,
      "--header", "If-None-Match: *",
      // R2 accepts unsigned S3 payloads over HTTPS. This also supports curl versions before 8.16.
      "--header", "x-amz-content-sha256: UNSIGNED-PAYLOAD",
    ];
    // -q disables curlrc. Pass credentials only on stdin and never follow redirects.
    const response = spawnSync("curl", [
      "-q", "--silent", "--show-error", "--proto", "=https", "--max-time", "300",
      "--config", "-", "--aws-sigv4", "aws:amz:auto:s3",
      "--output", output, "--write-out", "%{http_code}\n%{content_type}\n%header{content-encoding}\n%header{cache-control}",
      ...put, `https://${accountId}.r2.cloudflarestorage.com/${bucket}${path}`,
    ], { input: `user = "${accessKeyId}:${secretAccessKey}"\n`, encoding: "utf8", env: { PATH: process.env.PATH } });
    if (response.status !== 0) throw new Error(`curl failed (exit ${response.status}): ${response.stderr?.trim() ?? ""}`, { cause: response.error });
    const [status = "", contentType = "", contentEncoding = "", cacheControl = ""] = response.stdout.split("\n");
    return { status, contentType, contentEncoding, cacheControl };
  };

  const publishedManifest = join(dir, R2_GZIP_MANIFEST);
  rmSync(publishedManifest, { force: true });
  const keys = readGzipManifest(dir, GZIP_MANIFEST);
  for (const key of keys) {
    const packed = join(dir, keyFile(key));
    await verifyPackedKey(createReadStream(packed), key);
    verifyUncompressedKey(packed, key);
  }
  const work = mkdtempSync(join(tmpdir(), "iamreal-proving-keys-"));
  try {
    const entries: string[] = [];
    for (const key of keys) {
      try {
        const digest = publishProvingKey(key, join(dir, keyFile(key)), join(work, "r2-response"), request);
        entries.push(`${digest}  ${keyFile(key)}`);
      } catch (error) {
        throw new Error(`${provingKeyPath(key)}: ${(error as Error).message}`, { cause: error });
      }
    }
    const manifest = `${entries.join("\n")}\n`;
    writeFileSync(publishedManifest, manifest, { flag: "wx" });
    console.log(`${R2_GZIP_MANIFEST}:\n${manifest.trimEnd()}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

export type KeyReader = (path: string, headers: Readonly<Record<string, string>>) => Promise<Response>;

/** Check the file through the public path and with the same Origin as the browser. */
export async function checkProvingKey(read: KeyReader, siteOrigin: string, key: PackedProvingKey): Promise<void> {
  const path = provingKeyPath(key);
  const res = await read(path, { Origin: siteOrigin });
  try {
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
    const allowed = res.headers.get("Access-Control-Allow-Origin");
    if (allowed !== siteOrigin) throw new Error(`Access-Control-Allow-Origin is ${JSON.stringify(allowed)} for ${siteOrigin}`);
    if (res.headers.get("Content-Type") !== GZIP_TYPE || res.headers.has("Content-Encoding")) throw new Error("Incorrect gzip HTTP metadata");
    if (res.headers.get("Cache-Control") !== CACHE_CONTROL) throw new Error("Incorrect Cache-Control");
    if (res.body === null) throw new Error("Missing response body");
  } catch (error) {
    await res.body?.cancel();
    throw error;
  }
  const work = mkdtempSync(join(tmpdir(), "iamreal-public-proving-key-"));
  try {
    const file = join(work, "response.gz");
    await pipeline(Readable.fromWeb(res.body as NodeReadableStream<Uint8Array>), createWriteStream(file));
    if (verifyUncompressedKey(file, key) !== key.gzipSha256) throw new Error("public gzip SHA-256 differs from R2");
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  const otherOrigins = [...Object.values(SITE_HOSTS).map((host) => `https://${host}`), "https://example.com"];
  for (const origin of otherOrigins.filter((origin) => origin !== siteOrigin)) {
    const foreign = await read(path, { Origin: origin });
    await foreign.body?.cancel();
    if (foreign.headers.has("Access-Control-Allow-Origin")) throw new Error(`Access-Control-Allow-Origin is set for ${origin}`);
  }
}

export async function runProvingKeyChecks(siteOrigin: string, keyOrigin: string, keys: readonly PackedProvingKey[]): Promise<number> {
  const options = { redirect: "manual", credentials: "omit", cache: "no-store" } as const;
  let failures = 0;
  for (const key of keys) {
    const path = provingKeyPath(key);
    try {
      await checkProvingKey((path, headers) => fetch(new URL(path, keyOrigin), {
        ...options, headers, signal: AbortSignal.timeout(300_000),
      }), siteOrigin, key);
      console.log(`ok    GET ${path}`);
    } catch (error) {
      console.error(`FAIL  GET ${path}: ${(error as Error).message}`);
      failures++;
    }
  }
  return failures;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, arg, dir] = process.argv.slice(2);
  const environment = arg === "test" || arg === "production" ? arg : undefined;
  if (command === "pack" && arg && dir) {
    await packProvingKeys(arg, dir);
  } else if (command === "upload" && environment && dir) {
    await uploadProvingKeys(dir, environment, {
      accountId: process.env.CLOUDFLARE_ACCOUNT_ID ?? "",
      accessKeyId: process.env.R2_PROVING_KEYS_ACCESS_KEY_ID ?? "",
      secretAccessKey: process.env.R2_PROVING_KEYS_SECRET_ACCESS_KEY ?? "",
    });
  } else if (command === "check" && environment && dir) {
    const failures = await runProvingKeyChecks(`https://${SITE_HOSTS[environment]}`, PROVING_KEY_ORIGINS[environment], readPublishedProvingKeys(dir));
    process.exitCode = failures === 0 ? 0 : 1;
  } else {
    throw new Error("usage: proving-keys.ts pack <rebuild> <outdir> | upload <test|production> <dir> | check <test|production> <dir>");
  }
}
