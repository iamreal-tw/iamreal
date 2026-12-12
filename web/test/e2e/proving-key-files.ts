import { join } from "node:path";
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import { CIRCUITS, provingKeyPath } from "../../src/prover/artifacts.ts";
import type { CircuitName } from "../../src/issuers.ts";
import type { IncomingMessage, ServerResponse } from "node:http";

/** Serves the rebuilt public test artifacts with the data domain's format. */
export async function serveProvingKeys(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
  if (req.method !== "GET") return false;
  const circuit = (Object.keys(CIRCUITS) as CircuitName[]).find(name => provingKeyPath(name) === path);
  if (!circuit) return false;
  const artifacts = process.env.IAMREAL_CIRCOM_ARTIFACTS;
  if (!artifacts) throw new Error("set IAMREAL_CIRCOM_ARTIFACTS for browser proof tests");
  res.writeHead(200, { "Content-Type": "application/gzip" });
  await pipeline(createReadStream(join(artifacts, String(CIRCUITS[circuit].bits), "proving.key")), createGzip({ level: 1 }), res);
  return true;
}
