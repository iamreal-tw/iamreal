import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, createReadStream, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { fileURLToPath } from "node:url";
import { createGunzip } from "node:zlib";
import { PROVING_KEYS, PROVING_KEY_STORAGE, provingKeyPath } from "iamreal-protocol/circuits.ts";
import { SITE_HOSTS, type ProofLogKind } from "../src/settings.ts";

export type ProvingKey = { readonly keyBytes: number; readonly keySha256: string };

const KEYS = Object.values(PROVING_KEYS);
const GZIP_TYPE = "application/gzip";
const CACHE_CONTROL = "public, max-age=31536000, immutable";
const MANIFEST = new URL("../../circuits/card-proof/artifacts.sha256", import.meta.url);

function keyFile(key: ProvingKey): string {
  return basename(provingKeyPath(key));
}

async function verifyGzip(source: Readable, key: ProvingKey): Promise<void> {
  const hash = createHash("sha256");
  let bytes = 0;
  await pipeline(source, createGunzip(), async (chunks: AsyncIterable<Buffer>) => {
    for await (const chunk of chunks) {
      bytes += chunk.length;
      if (bytes > key.keyBytes) throw new Error(`uncompressed length exceeds ${key.keyBytes} bytes`);
      hash.update(chunk);
    }
  });
  if (bytes !== key.keyBytes) throw new Error(`uncompressed length is ${bytes}, expected ${key.keyBytes} bytes`);
  if (hash.digest("hex") !== key.keySha256) throw new Error("uncompressed SHA-256 does not match");
}

/** Pack the outputs of this deployment's rebuild, under the names the browser requests. */
export async function packProvingKeys(build: string, out: string): Promise<void> {
  const pins = new Map(readFileSync(MANIFEST, "utf8").trim().split("\n").map((line) => {
    const [digest, name] = line.split(/\s+/);
    return [name, digest];
  }));
  mkdirSync(out);
  for (const [name, key] of Object.entries(PROVING_KEYS)) {
    if (pins.get(`${name}.proving.key`) !== key.keySha256) throw new Error(`Browser and rebuild SHA-256 differ for ${name}`);
    const bits = name.slice("card_proof_rs".length);
    const packed = join(out, keyFile(key));
    const file = openSync(packed, "wx");
    try {
      const gzip = spawnSync("gzip", ["-n", "-c", join(build, bits, "proving.key")], { stdio: ["ignore", file, "inherit"] });
      if (gzip.status !== 0) throw new Error(`gzip failed for ${name}`, { cause: gzip.error });
    } finally {
      closeSync(file);
    }
    await verifyGzip(createReadStream(packed), key);
  }
}

type ObjectRequest = (path: string, output: string, upload?: string) => {
  status: string;
  contentType: string;
  contentEncoding: string;
  cacheControl: string;
};

/** Publish once, including when two deployments try to create the same object. */
export async function publishProvingKey(key: ProvingKey, packed: string, downloaded: string, request: ObjectRequest): Promise<void> {
  const path = provingKeyPath(key);
  const checkStored = async (): Promise<boolean> => {
    const result = request(path, downloaded);
    if (result.status === "404") return false;
    if (result.status !== "200") throw new Error(`R2 GET returned HTTP ${result.status}`);
    if (result.contentType !== GZIP_TYPE || result.contentEncoding !== "") throw new Error("Stored gzip has incorrect HTTP metadata");
    if (result.cacheControl !== CACHE_CONTROL) throw new Error("Stored gzip has incorrect Cache-Control");
    await verifyGzip(createReadStream(downloaded), key);
    return true;
  };

  if (await checkStored()) {
    console.log(`Already present and verified: ${path}`);
    return;
  }
  const { status } = request(path, downloaded, packed);
  if (status === "200") {
    console.log(`Uploaded: ${path}`);
    return;
  }
  if (status === "412" && await checkStored()) {
    console.log(`Concurrently uploaded and verified: ${path}`);
    return;
  }
  throw new Error(`R2 conditional PUT returned HTTP ${status}`);
}

type R2Credentials = { accountId: string; accessKeyId: string; secretAccessKey: string };

export async function provingKeyBucket(env: ProofLogKind): Promise<string> {
  const { bucket } = PROVING_KEY_STORAGE[env];
  // Read all Wrangler environments only to reject collisions with DATA.
  const { experimental_readRawConfig } = await import("wrangler");
  const config = fileURLToPath(new URL("../wrangler.jsonc", import.meta.url));
  const { rawConfig } = experimental_readRawConfig({ config });
  const configs: { r2_buckets?: { binding: string; bucket_name: string }[] }[] = [rawConfig, ...Object.values(rawConfig.env ?? {})];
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

  for (const key of KEYS) await verifyGzip(createReadStream(join(dir, keyFile(key))), key);
  const work = mkdtempSync(join(tmpdir(), "iamreal-proving-keys-"));
  try {
    for (const key of KEYS) {
      try {
        await publishProvingKey(key, join(dir, keyFile(key)), join(work, "r2-response"), request);
      } catch (error) {
        throw new Error(`${provingKeyPath(key)}: ${(error as Error).message}`, { cause: error });
      }
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

export type KeyReader = (path: string, headers: Readonly<Record<string, string>>) => Promise<Response>;

/** Check the file through the public path and with the same Origin as the browser. */
export async function checkProvingKey(read: KeyReader, siteOrigin: string, key: ProvingKey): Promise<void> {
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
  await verifyGzip(Readable.fromWeb(res.body as NodeReadableStream<Uint8Array>), key);
  const otherOrigins = [...Object.values(SITE_HOSTS).map((host) => `https://${host}`), "https://example.com"];
  for (const origin of otherOrigins.filter((origin) => origin !== siteOrigin)) {
    const foreign = await read(path, { Origin: origin });
    await foreign.body?.cancel();
    if (foreign.headers.has("Access-Control-Allow-Origin")) throw new Error(`Access-Control-Allow-Origin is set for ${origin}`);
  }
}

export async function runProvingKeyChecks(siteOrigin: string, keyOrigin: string): Promise<number> {
  let failures = 0;
  for (const key of KEYS) {
    const path = provingKeyPath(key);
    try {
      await checkProvingKey((path, headers) => fetch(new URL(path, keyOrigin), {
        headers, redirect: "manual", signal: AbortSignal.timeout(300_000),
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
  } else if (command === "check" && environment && dir === undefined) {
    process.exitCode = (await runProvingKeyChecks(`https://${SITE_HOSTS[environment]}`, PROVING_KEY_STORAGE[environment].origin)) === 0 ? 0 : 1;
  } else {
    throw new Error("usage: proving-keys.ts pack <rebuild> <outdir> | upload <test|production> <dir> | check <test|production>");
  }
}
