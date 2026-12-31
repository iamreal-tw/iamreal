// Fake cards go through the browser WASM, standalone verification and Worker intake.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, extname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { createGzip, gzipSync } from "node:zlib";
import { build } from "vite";
import { asciiBytes, bytesOfHex, concatBytes, limbs } from "iamreal-protocol/bytes.ts";
import { currentTime, parseChallenge } from "iamreal-protocol/challenge.ts";
import { readCount } from "iamreal-protocol/counts.ts";
import { formatDay, taiwanDay } from "iamreal-protocol/date.ts";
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
import { makeCrl } from "../fixtures/crls.ts";
import { makeWorld, mirror, testIssuerKeys } from "../fixtures/world.ts";
import { readCardProofInstance } from "../fixtures/spartan-instance.mjs";
import { Browser } from "./cdp.ts";
import { CONTENT_SECURITY_POLICY } from "./headers.ts";
import { assertFreshProofRandomness } from "./spartan-randomness.ts";
import { startNativeVerifier } from "../../../worker/test/native-verifier.ts";
import { startWorkerSite } from "./worker-site.ts";
import { serveProvingKeys } from "./proving-key-files.ts";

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

type Scenario = "good" | "repeat" | "replaced" | "no-entropy" | "cancel-witness" | "failed-subtree" | "cached-key" | "bad-key" | "short-key" | "stalled-key" | "bad-reactor";
const cases: { name: IssuerName; scenario: Scenario }[] = (issuers as IssuerName[]).flatMap(name => [
  { name, scenario: "good" }, { name, scenario: "repeat" },
]);
const testIssuer = cases[0]!.name;
for (const scenario of ["replaced", "no-entropy", "cancel-witness", "failed-subtree", "cached-key", "bad-key", "short-key", "stalled-key", "bad-reactor"] as const) cases.push({ name: testIssuer, scenario });
const worlds = new Map<IssuerName, Awaited<ReturnType<typeof makeWorld>>>();
const first = new Map<IssuerName, Submission>();
const clock = Date.now();

for (const { name, scenario } of cases) {
  const world = worlds.get(name) ?? await makeWorld({ issuer: name });
  worlds.set(name, world);
  const issuer = world.issuers.find(issuer => issuer.name === name)!;
  const circuitName = CIRCUIT_OF_BITS[issuer.bits].circuit;
  const circuit = CIRCUITS[circuitName];
  const vectorName = `${name.toLowerCase()}-leaf`;
  const vector = crlVectors.crls.find((crl: { name: string }) => crl.name === vectorName);
  const vectorIssuer = crlVectors.issuers.find((key: { issuer: string }) => key.issuer === name);
  const vectorKey = await importRsaKey(BigInt(vectorIssuer.modulus), issuer.bits);
  const keys = await usableCrl(bytesOfHex(vector.crl), vectorKey, issuer.bits);
  const serials = Array.from({ length: keys.count }, (_, i) => keyAt(keys.keys, i));
  if (scenario === "failed-subtree") {
    serials.push(...Array.from({ length: 4096 }, (_, i) => (1n << 64n) + BigInt(i)));
  }
  const crl = await mirror(world, [{ serials, crlNumber: 4242n, thisUpdate: new Date(clock) }]);
  const backend = new FakeBackend({
    files: new Map(crl.map(file => [file.path, file.bytes])), clock: () => clock,
    challenge: () => `${formatDay(taiwanDay(clock))}.000G40R40M30E209185GR38E1W`,
  });
  const fixture = JSON.stringify({
    certificates: [b64(world.encryptionCert), b64(world.signingCert)],
    cardKeyPkcs8: b64(new Uint8Array(await crypto.subtle.exportKey("pkcs8", world.card.privateKey))),
    pin: "123456",
    clock,
    issuers: world.issuers.map(issuer => ({ ...issuer, modulus: issuer.modulus.toString(16) })),
    runs: [{ threads: scenario === "replaced" ? "bob" : "alice" }],
    cancelWitness: scenario === "cancel-witness",
    treeVectors: name === testIssuer && scenario === "good",
  });
  let keyDownloads = 0;
  let keyClosed = false;
  const unmatched: string[] = [];
  const site = createServer(async (req, res) => {
    try {
      const path = new URL(req.url!, "http://localhost").pathname;
      res.setHeader("Content-Security-Policy", CONTENT_SECURITY_POLICY);
      res.setHeader("Cache-Control", "no-store");
      if (path === "/__fixture.json") return void res.writeHead(200, { "Content-Type": "application/json" }).end(fixture);
      if (scenario === "cached-key" && path === "/__prime-key") return void res.writeHead(200, { "Content-Type": "text/html" }).end("<!doctype html><title>Prime the key cache</title>");
      if (path === provingKeyPath(circuitName)) {
        keyDownloads++;
        const cacheable = scenario === "cached-key" || scenario === "bad-key" || scenario === "short-key";
        res.writeHead(200, { "Content-Type": "application/gzip", ...(cacheable && { "Cache-Control": "public, max-age=31536000, immutable" }) });
        if (scenario === "short-key") return void res.end(gzipSync(Buffer.alloc(1024)));
        if (scenario === "stalled-key") {
          res.once("close", () => { keyClosed = true; });
          res.write(gzipSync(Buffer.alloc(1024)).subarray(0, -8));
          return;
        }
        const key = join(artifacts, String(issuer.bits), "proving.key");
        // Keep the length and gzip format valid while changing the digest.
        const file = createReadStream(key);
        const corrupt = scenario === "bad-key" || (scenario === "cached-key" && keyDownloads === 1);
        const raw = corrupt ? Readable.from((async function* () {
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
        let bytes = readFileSync(file);
        if (scenario === "bad-reactor" && path === "/spartan/browser_proof.wasm") {
          // A different, valid module with an extra empty custom section.
          bytes = Buffer.concat([bytes, Buffer.from([0, 1, 0])]);
          assert.ok(WebAssembly.validate(bytes));
        }
        if (scenario === "failed-subtree" && /\/tree-worker-[^/]+\.js$/.test(path)) {
          bytes = Buffer.concat([Buffer.from(`
            self.addEventListener("message", (event) => {
              if (event.data.kind !== "part" || event.data.serial === undefined) return;
              event.stopImmediatePropagation();
              self.postMessage({ error: true });
            }, { capture: true });
          `), bytes]);
        }
        if (/\/proof-worker-[^/]+\.js$/.test(path)) {
          if (scenario === "no-entropy") {
            bytes = Buffer.concat([Buffer.from('Crypto.prototype.getRandomValues = () => { throw new Error("unavailable"); };\n'), bytes]);
          }
          if (scenario === "stalled-key") {
            bytes = Buffer.concat([Buffer.from('const timeout = AbortSignal.timeout.bind(AbortSignal); AbortSignal.timeout = () => timeout(2000);\n'), bytes]);
          }
          if (scenario === "replaced") {
            const proof = JSON.stringify(first.get(name)!.proof);
            bytes = Buffer.concat([Buffer.from(`
              const post = self.postMessage.bind(self);
              self.postMessage = (message, options) => {
                if (message.result instanceof Uint8Array) {
                  const result = Uint8Array.from(atob(${proof}), c => c.charCodeAt(0));
                  post({ result }, { transfer: [result.buffer] });
                } else post(message, options);
              };
            `), bytes]);
          }
        }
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
    // The fresh proof Workers retain their own Web Crypto. Only the test
    // page uses the fixed nonzero account salt for identical statements.
    await page.send("Page.addScriptToEvaluateOnNewDocument", { source: `
      const getRandomValues = crypto.getRandomValues.bind(crypto);
      crypto.getRandomValues = bytes => bytes.length === 16 ? bytes.fill(42) : getRandomValues(bytes);
    ` });
    if (scenario === "failed-subtree") await page.send("Page.addScriptToEvaluateOnNewDocument", { source: `
      Object.defineProperties(navigator, {
        hardwareConcurrency: { value: 6 },
        deviceMemory: { value: 8 }
      });
      window.treeWorkerEvents = [];
      window.Worker = class extends Worker {
        postMessage(message, transfer) {
          this.treeJob = message.kind;
          if (this.treeJob) window.treeWorkerEvents.push(this.treeJob);
          super.postMessage(message, transfer);
        }
        terminate() {
          if (this.treeJob) window.treeWorkerEvents.push("terminate-" + this.treeJob);
          super.terminate();
        }
      };
    ` });
    if (scenario === "cancel-witness") await page.send("Page.addScriptToEvaluateOnNewDocument", { source: `
      window.proofWorkerEvents = [];
      window.Worker = class extends Worker {
        constructor(url, options) {
          super(url, options);
          this.job = /witness-worker-/.test(url) ? "witness" : /proof-worker-/.test(url) ? "proof" : "tree";
        }
        postMessage(message, transfer) {
          window.proofWorkerEvents.push(this.job + (message.prove ? "-prove" : "-post"));
          super.postMessage(message, transfer);
          if (this.job === "witness") window.dispatchEvent(new Event("test-witness-received"));
        }
        terminate() {
          window.proofWorkerEvents.push(this.job + "-terminated");
          super.terminate();
        }
      };
    ` });
    if (scenario === "cached-key") {
      await page.send("Page.addScriptToEvaluateOnNewDocument", { source: `
        window.keyCacheModes = [];
        const post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (message, options) {
          if (message.prepare) window.keyCacheModes.push(message.prepare.cache);
          return post.call(this, message, options);
        };
      ` });
      await page.goto(origin + "/__prime-key");
      const path = JSON.stringify(provingKeyPath(circuitName));
      const size = await page.eval<number>(`fetch(${path}, { credentials: "omit", cache: "default" }).then(async (response) => (await response.arrayBuffer()).byteLength)`);
      assert.ok(size > 0);
      assert.equal(keyDownloads, 1, "the HTTP cache holds the corrupt response before the flow starts");
    }
    await page.goto(origin);
    const result = await page.waitFor<{
      error?: string;
      results: { ok: boolean; signed?: number; stop?: unknown }[];
      violations: string[];
      crossOriginIsolated: boolean;
      engine: { mode: { threads: number } } | null;
      storage: { localStorage: Record<string, string>; sessionStorage: number; indexedDB: string[]; caches: string[]; cookies: string };
    }>("window.iamrealProofReport", "browser proof report", 300_000);
    assert.equal(result.error, undefined);
    if (name === testIssuer && scenario === "good") console.log("ok tree workers: 1, 2, 4 and 8 match the shared vectors and fixed-seed trees");
    if (scenario === "bad-key" || scenario === "short-key" || scenario === "stalled-key" || scenario === "bad-reactor") {
      const path = scenario === "bad-reactor" ? "/spartan/browser_proof.wasm" : provingKeyPath(circuitName);
      const stopped = { stop: { code: "artifact", path }, signed: 0 };
      assert.deepEqual(result.results.map(({ stop, signed }) => ({ stop, signed })), [stopped]);
      assert.equal(backend.log.some(r => r.path === "/api/v1/card-state"), false);
      assert.equal(backend.submissions.length, 0);
      const expectedDownloads = scenario === "bad-reactor" ? 0 : scenario === "stalled-key" ? 1 : 2;
      assert.equal(keyDownloads, expectedDownloads);
      if (scenario === "stalled-key") assert.equal(keyClosed, true);
      console.log(`ok ${name}: ${scenario} stops the flow before the card signs`);
      continue;
    }
    if (scenario === "failed-subtree") {
      const stop = { code: "engine", operation: "tree", detail: "WASM worker failed" };
      assert.deepEqual(result.results.map(({ stop, signed }) => ({ stop, signed })), [{ stop, signed: 0 }]);
      assert.deepEqual(await page.eval<string[]>("window.treeWorkerEvents"), [
        ...Array(4).fill("part"), ...Array(4).fill("terminate-part"),
      ]);
      assert.equal(backend.log.some(r => r.path === "/api/v1/card-state"), false);
      assert.equal(backend.submissions.length, 0);
      console.log(`ok ${name}: a failed subtree stops at the CRL check and terminates every subtree worker`);
      continue;
    }
    if (scenario === "replaced" || scenario === "no-entropy") {
      const stop = result.results[0]!.stop as { code: string };
      assert.equal(stop.code, scenario === "replaced" ? "proof_check" : "engine");
      assert.equal(result.results[0]!.signed, 2);
      assert.equal(backend.log.some(r => r.path === "/api/v1/records"), false);
      assert.equal(keyDownloads, 1);
      console.log(`ok ${name}: ${scenario} stops without submitting a proof`);
      continue;
    }
    if (scenario === "cancel-witness") {
      const { ok, stop, signed } = result.results[0]!;
      assert.deepEqual({ ok, stop, signed }, { ok: false, stop: { code: "state" }, signed: 2 });
      assert.equal(backend.log.some(r => r.path === "/api/v1/records"), false);
      assert.equal(keyDownloads, 1);
      assert.deepEqual(await page.eval<string[]>("window.proofWorkerEvents.filter(e => !e.startsWith('tree-'))"),
        ["proof-post", "witness-post", "proof-terminated", "witness-terminated"]);
      console.log(`ok ${name}: cancelling while the witness worker has the inputs terminates both workers`);
      continue;
    }
    assert.deepEqual(result.results.map(r => ({ ok: r.ok, stop: r.stop, signed: r.signed })), [{ ok: true, stop: undefined, signed: 2 }]);
    assert.equal(result.crossOriginIsolated, false);
    assert.equal(result.engine?.mode.threads, 1);
    assert.deepEqual(result.violations, []);
    assert.deepEqual(unmatched, []);
    assert.equal(keyDownloads, scenario === "cached-key" ? 2 : 1);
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
    readCardProofInstance(proof);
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
    if (scenario === "cached-key") {
      assert.deepEqual(await page.eval<string[]>("window.keyCacheModes"), ["default", "reload"]);
      console.log(`ok ${name}: one cache-bypassing download recovered from a corrupt cached key`);
    }
    if (scenario === "good") first.set(name, record);
    if (scenario === "repeat") {
      const { proof: _first, ...same } = first.get(name)!;
      const { proof: _second, ...alsoSame } = record;
      assert.deepEqual(alsoSame, same);
      assertFreshProofRandomness(Buffer.from(_first, "base64"), proof);
      console.log(`ok ${name}: every witness-row commitment and IPA mask changed in a fresh browser`);
    }
  } finally {
    await browser?.close();
    await new Promise<void>(resolve => site.close(() => resolve()));
  }
}

const runtime = mkdtempSync(join(out, "record-verifier-"));
try {
  const nativeVerifier = await startNativeVerifier(runtime, { artifacts, verifier: verify });
  try {
    await checkWorkerRecords(nativeVerifier.origin);
  } finally {
    await nativeVerifier.close();
  }
} finally {
  rmSync(runtime, { recursive: true, force: true });
}

async function checkWorkerRecords(nativeVerifierUrl: string): Promise<void> {
  const issuerKeys = await testIssuerKeys();
  const testIssuers = (["G2", "G3"] as const).map(name => {
    const { bits, modulus } = issuerKeys[name];
    return { name, bits, modulus: modulus.toString(16) };
  });
  const clock = Date.now();
  const crlNumber = 4242n;
  const runs = [{ "test-example": "a-b", threads: "alice" }, { "test-example": "" }];
  let fixture: string;
  const site = await startWorkerSite({
    issuers: testIssuers,
    nativeVerifierUrl,
    async own(req, res, path) {
      if (await serveProvingKeys(req, res, path)) return true;
      if (path === "/__fixture.json") {
        res.writeHead(200, { "Content-Type": "application/json" }).end(fixture);
        return true;
      }
      const file = join(dist, path === "/" ? "index.html" : path);
      if (!file.startsWith(dist + "/") || !types[extname(file)] || !existsSync(file)) return false;
      res.writeHead(200, { "Content-Type": types[extname(file)]!, "Content-Security-Policy": CONTENT_SECURITY_POLICY }).end(readFileSync(file));
      return true;
    },
  });
  const { worker } = site;
  const devices = new Set<string>();
  try {
    await worker.setClock(new Date(clock));
    for (const name of ["G2", "G3"] as const) {
      // Large enough to use the production parallel path with the test
      // browser capacity below, while still keeping the full flow quick.
      const serials = Array.from({ length: 4096 }, (_, i) => BigInt(i + 1));
      worker.moica.serve(name, await makeCrl({ issuer: issuerKeys[name], serials, crlNumber, thisUpdate: new Date(clock) }));
    }
    const round = await worker.runSchedule();
    assert.equal(round.outcome, "ok");
    for (const name of issuers as IssuerName[]) {
      const world = await makeWorld({ issuer: name });
      fixture = JSON.stringify({
        certificates: [b64(world.encryptionCert), b64(world.signingCert)],
        cardKeyPkcs8: b64(new Uint8Array(await crypto.subtle.exportKey("pkcs8", world.card.privateKey))),
        pin: "123456", clock, issuers: testIssuers, runs,
      });
      const before = (await worker.proofLog.stored()).proofLog.count;
      const browser = await Browser.launch({ dir: out, args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"] });
      try {
        const page = await browser.newPage();
        await page.send("Page.addScriptToEvaluateOnNewDocument", { source: `
          Object.defineProperties(navigator, {
            hardwareConcurrency: { value: 6 },
            deviceMemory: { value: 8 }
          });
          window.treeJobs = [];
          window.Worker = class extends Worker {
            postMessage(message, transfer) {
              if (["tree", "part", "join"].includes(message.kind)) window.treeJobs.push(message.kind);
              super.postMessage(message, transfer);
            }
          };
        ` });
        await page.goto(site.origin);
        const report = await page.waitFor<{
          error?: string;
          results: { ok: boolean; signed: number; done: { seq: number; record: Submission; kinds: { platform: string; kind: string; username: string }[]; mismatches: unknown[] } }[];
          violations: string[];
          storage: { localStorage: Record<string, string> };
        }>("window.iamrealProofReport", "Worker proof report", 300_000);
        assert.equal(report.error, undefined);
        assert.deepEqual(await page.eval<string[]>("window.treeJobs"), runs.flatMap(() => ["part", "part", "part", "part", "join"]));
        assert.deepEqual(report.violations, []);
        assert.equal(report.storage.localStorage[STORAGE_KEY_PREFIX + name], String(crlNumber));
        const device = report.storage.localStorage[DEVICE_ID_KEY]!.split(".")[0]!;
        assert.match(device, /^[0-9a-f]{32}$/);
        devices.add(device);
        const written = (await worker.proofLog.stored()).records.filter(record => record.seq > before);
        assert.equal(written.length, runs.length, JSON.stringify(report.results));
        const connections = (await worker.connectionLog()).filter(o => o.key.startsWith("connection/") && typeof o.entry.seq === "number" && o.entry.seq > before);
        assert.equal(connections.length, runs.length);
        assert.ok(connections.every(o => o.entry.device_id === device));
        for (const [i, result] of report.results.entries()) {
          assert.ok(result.ok && result.signed === 2, JSON.stringify(result));
          const { seq, record, kinds, mismatches } = result.done;
          assert.equal(seq, before + i + 1);
          assert.equal(record.issuer, name);
          assert.equal(record.circuit, CIRCUITS[CIRCUIT_OF_BITS[world.issuerKeys[name].bits].circuit].verificationKeySha256);
          assert.equal(written[i]?.line, `${JSON.stringify({ seq, ...record })}\n`);
          assert.deepEqual(mismatches, []);
          assert.deepEqual(kinds.map(k => `${k.platform} ${k.kind} ${k.username}`), i === 0
            ? ["test-example first a-b", "threads first alice"] : ["test-example withdraw a-b", "threads refresh alice"]);
        }
        console.log(`ok ${name}: Worker wrote both records and logged their connection device ID`);
      } finally {
        await browser.close();
      }
    }
    await worker.setClock(new Date(clock + 60_000));
    await worker.ringCounts();
    const counted = (await worker.connectionLog()).filter(o => o.key.startsWith("count-events/"))
      .flatMap(o => (o.entry as { counts: Record<string, string>[] }).counts);
    for (const device of devices) {
      const own = counted.filter(c => c.device_id === device);
      const attempts = [...new Set(own.map(c => c.attempt_id))];
      assert.equal(attempts.length, runs.length);
      assert.ok(own.every(c => c.client === "web" && JSON.stringify(readCount(c)) === JSON.stringify(c)));
      for (const id of attempts) {
        const attempt = own.filter(c => c.attempt_id === id);
        const steps = attempt.filter(c => c.event === "step").map(c => c.step);
        assert.ok(["read", "certificates", "certificate", "config", "circuit", "engine", "crl", "tree", "checked", "pin", "scope_signed", "state", "chosen", "confirmed", "challenge", "code_signed", "proved", "done"].every(step => steps.includes(step)));
        assert.deepEqual(attempt.filter(c => c.event === "duration").map(c => c.step).sort(), ["crl", "proved", "tree"]);
      }
    }
  } finally {
    await site.close();
  }
}
