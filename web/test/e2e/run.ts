// A fake card goes through the real browser flow and WASM. The standalone
// verifier checks the submission while the Worker still uses the old
// verifier and publishes old CRL roots (#1324, #1325).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, extname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { createGzip } from "node:zlib";
import { build } from "vite";
import { asciiBytes, bytesOfHex, concatBytes, limbs } from "iamreal-protocol/bytes.ts";
import { currentTime, parseChallenge } from "iamreal-protocol/challenge.ts";
import { declarationCode } from "iamreal-protocol/declaration-code.ts";
import { fieldBytes, pack31 } from "iamreal-protocol/field.ts";
import { parseScopedId } from "iamreal-protocol/scoped-id.ts";
import type { Submission } from "../../src/api.ts";
import { keyAt, usableCrl } from "../../src/crl/crl.ts";
import { DEVICE_ID_KEY } from "../../src/counts.ts";
import { CIRCUIT_OF_BITS, importRsaKey, type IssuerName } from "../../src/issuers.ts";
import { CIRCUITS, provingKeyPath } from "../../src/prover/artifacts.ts";
import { STORAGE_KEY_PREFIX } from "../../src/storage.ts";
import { FakeBackend } from "../fixtures/backend.ts";
import { makeWorld, mirror } from "../fixtures/world.ts";
import { Browser } from "./cdp.ts";
import { CONTENT_SECURITY_POLICY } from "./headers.ts";

const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, "..", "..");
const out = join(web, "test-output");
const artifacts = process.env.IAMREAL_CIRCOM_ARTIFACTS;
const verify = process.env.IAMREAL_SPARTAN_VERIFY ?? join(web, "..", "verifier", "spartan-verify", "target", "release", "spartan-verify");
if (!artifacts || !existsSync(verify)) throw new Error("set IAMREAL_CIRCOM_ARTIFACTS and IAMREAL_SPARTAN_VERIFY (web/docs/run-and-test.md)");
const issuers = process.argv.length > 2 ? process.argv.slice(2) : ["G2", "G3"];
assert.ok(issuers.every(issuer => issuer === "G2" || issuer === "G3"), "expected G2 or G3");
mkdirSync(out, { recursive: true });
const dist = join(out, "dist");
await build({ root: here, configFile: join(web, "vite.config.ts"), mode: "engine", logLevel: "warn", build: { outDir: dist, emptyOutDir: true } });

const types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".wasm": "application/wasm" };
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

const crlVectors = JSON.parse(readFileSync(new URL("../../../spec/vectors/revocation-tree.json", import.meta.url), "utf8"));
const rootVectors: { name: string; root: string }[] = JSON.parse(
  readFileSync(new URL("../../../spec/vectors/revocation-tree-poseidon7.json", import.meta.url), "utf8"),
).crls;

const cases = (issuers as IssuerName[]).map(name => ({ name, badKey: false }));
cases.push({ name: cases[0]!.name, badKey: true });

for (const { name, badKey } of cases) {
  const world = await makeWorld({ issuer: name });
  const issuer = world.issuers.find(issuer => issuer.name === name)!;
  const circuitName = CIRCUIT_OF_BITS[issuer.bits].circuit;
  const circuit = CIRCUITS[circuitName];
  const clock = Date.now();
  const vectorName = `${name.toLowerCase()}-leaf`;
  const vector = crlVectors.crls.find((crl: { name: string }) => crl.name === vectorName);
  const vectorIssuer = crlVectors.issuers.find((key: { issuer: string }) => key.issuer === name);
  const vectorKey = await importRsaKey(BigInt(vectorIssuer.modulus), issuer.bits);
  const keys = await usableCrl(bytesOfHex(vector.crl), vectorKey, issuer.bits);
  const serials = Array.from({ length: keys.count }, (_, i) => keyAt(keys.keys, i));
  const crl = await mirror(world, [{ serials, crlNumber: 4242n, thisUpdate: new Date(clock) }]);
  const backend = new FakeBackend({ files: new Map(crl.map(file => [file.path, file.bytes])), clock: () => clock });
  const fixture = JSON.stringify({
    certificates: [b64(world.encryptionCert), b64(world.signingCert)],
    cardKeyPkcs8: b64(new Uint8Array(await crypto.subtle.exportKey("pkcs8", world.card.privateKey))),
    pin: "123456",
    clock,
    issuers: world.issuers.map(issuer => ({ ...issuer, modulus: issuer.modulus.toString(16) })),
    runs: [{ threads: "alice" }],
  });
  let keyDownloads = 0;
  const unmatched: string[] = [];
  const site = createServer(async (req, res) => {
    try {
      const path = new URL(req.url!, "http://localhost").pathname;
      res.setHeader("Content-Security-Policy", CONTENT_SECURITY_POLICY);
      res.setHeader("Cache-Control", "no-store");
      if (path === "/__fixture.json") return void res.writeHead(200, { "Content-Type": "application/json" }).end(fixture);
      if (path === provingKeyPath(circuitName)) {
        keyDownloads++;
        res.writeHead(200, { "Content-Type": "application/gzip" });
        const key = join(artifacts, String(issuer.bits), "proving.key");
        // Keep the length and gzip format valid while changing the digest.
        const file = createReadStream(key);
        const raw = badKey ? Readable.from((async function* () {
          let first = true;
          for await (const chunk of file) {
            if (first) chunk[0] ^= 1;
            first = false;
            yield chunk;
          }
        })()) : file;
        await pipeline(raw, createGzip({ level: 1 }), res);
        return;
      }
      if (path === "/api/v1/counts") return void res.writeHead(204).end();
      if (path.startsWith("/api/") || path.startsWith("/crl/")) {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk);
        const answer = await backend.handle(req.method!, path, Buffer.concat(chunks).toString());
        return void res.writeHead(answer.status, { "Content-Type": answer.type }).end(answer.bytes);
      }
      if (path === "/favicon.ico") return void res.writeHead(204).end();
      const file = join(dist, path === "/" ? "index.html" : path);
      if (file.startsWith(dist + "/") && types[extname(file)]) {
        const bytes = readFileSync(file);
        return void res.writeHead(200, { "Content-Type": types[extname(file)]! }).end(bytes);
      }
      throw new Error("unmatched route");
    } catch {
      unmatched.push(req.url ?? "");
      if (res.headersSent) res.destroy();
      else res.writeHead(404).end();
    }
  });
  await new Promise<void>(resolve => site.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
  let browser: Browser | undefined;
  try {
    browser = await Browser.launch({ dir: out, args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"] });
    const page = await browser.newPage();
    await page.goto(origin);
    const result = await page.waitFor<{
      error?: string;
      results: { ok: boolean; signed?: number; stop?: unknown }[];
      violations: string[];
      crossOriginIsolated: boolean;
      engine: { mode: { threads: number } };
      storage: { localStorage: Record<string, string>; sessionStorage: number; indexedDB: string[]; caches: string[]; cookies: string };
    }>("window.iamrealProofReport", "browser proof report", 300_000);
    assert.equal(result.error, undefined);
    if (badKey) {
      assert.deepEqual(result.results.map(r => r.stop), [{ code: "artifact", path: provingKeyPath(circuitName) }]);
      assert.equal(result.results[0]!.signed, 0);
      assert.equal(backend.log.some(r => r.path === "/api/v1/card-state"), false);
      assert.equal(backend.submissions.length, 0);
      assert.equal(keyDownloads, 1);
      console.log(`ok ${name}: a key with the wrong SHA-256 stops the flow before the card signs`);
      continue;
    }
    assert.deepEqual(result.results.map(r => ({ ok: r.ok, stop: r.stop, signed: r.signed })), [{ ok: true, stop: undefined, signed: 2 }]);
    assert.equal(result.crossOriginIsolated, false);
    assert.equal(result.engine.mode.threads, 1);
    assert.deepEqual(result.violations, []);
    assert.deepEqual(unmatched, []);
    assert.equal(keyDownloads, 1);
    const { localStorage, ...storage } = result.storage;
    assert.match(localStorage[DEVICE_ID_KEY]!, /^[0-9a-f]{32}\.\d{4}-\d{2}-\d{2}$/);
    assert.equal(localStorage[STORAGE_KEY_PREFIX + name], "4242");
    assert.equal(Object.keys(localStorage).length, 2);
    assert.deepEqual(storage, { sessionStorage: 0, indexedDB: [], caches: [], cookies: "" });
    assert.equal(backend.submissions.length, 1);
    const record = backend.submissions[0] as unknown as Submission;
    assert.equal(record.issuer, name);
    assert.equal(record.circuit, circuit.verificationKeySha256);
    assert.equal(`0x${record.smt_root}`, rootVectors.find(root => root.name === vectorName)!.root);
    assert.deepEqual(record.accounts.map(({ platform, username }) => ({ platform, username })), [{ platform: "threads", username: "alice" }]);
    const code = await declarationCode(record.scope_string, record.accounts, record.challenge);
    const publicInputs = [
      ...limbs(issuer.modulus, 120, CIRCUIT_OF_BITS[issuer.bits].limbs),
      BigInt("0x" + record.smt_root),
      currentTime(parseChallenge(record.challenge)!),
      parseScopedId(record.scoped_id)!,
      pack31(asciiBytes(record.scope_string)),
      pack31(code),
    ];
    const proof = Buffer.from(record.proof, "base64");
    assert.equal(proof.length, circuit.proofLength);
    assert.equal(publicInputs.length, circuit.publicInputCount);
    const header = Buffer.alloc(8);
    header.writeUInt32BE(proof.length);
    header.writeUInt32BE(publicInputs.length, 4);
    const frame = (values: bigint[]) => concatBytes(header, proof, ...values.map(fieldBytes));
    const badInputs = [...publicInputs.slice(0, -1), publicInputs.at(-1)! ^ 1n];
    const verdicts: string = execFileSync(verify, [
      join(artifacts, String(issuer.bits), "verifying.key"),
      circuit.verificationKeySha256, String(circuit.proofLength), String(circuit.publicInputCount),
    ], { input: concatBytes(frame(publicInputs), frame(badInputs)), encoding: "utf8", timeout: 120_000 });
    assert.equal(verdicts, "ready\nvalid\ninvalid\n");
    console.log(`ok ${name}: spartan-verify accepted the browser proof and rejected a changed declaration code`);
  } finally {
    await browser?.close();
    await new Promise<void>(resolve => site.close(() => resolve()));
  }
}

console.log("SKIP Worker verification and proof-log writes (#1324, #1325)");
