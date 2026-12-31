import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { CIRCUITS as PROOF_FORMATS } from "iamreal-protocol/circuits.ts";
import { build } from "vite";
import { CIRCUITS } from "../../src/prover/artifacts.ts";
import { Browser } from "../e2e/cdp.ts";
import { serveProvingKeys } from "../e2e/proving-key-files.ts";
import { assertFreshProofRandomness } from "../e2e/spartan-randomness.ts";

const web = resolve(import.meta.dirname, "../..");
const root = resolve(web, "..");
const artifacts = process.env.IAMREAL_CIRCOM_ARTIFACTS;
const verifier = process.env.IAMREAL_SPARTAN_VERIFY ?? join(root, "verifier/spartan-verify/target/release/spartan-verify");
assert.ok(artifacts && existsSync(verifier), "set IAMREAL_CIRCOM_ARTIFACTS and IAMREAL_SPARTAN_VERIFY");
assert.ok(existsSync(join(web, "spartan/browser_proof.wasm")), "build the release browser WASM first");

const tmp = mkdtempSync(join(tmpdir(), "iamreal-worker-randomness-"));
const dist = join(tmp, "dist");
const types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".wasm": "application/wasm" };
const site = createServer(async (req, res) => {
  try {
    const path = new URL(req.url!, "http://127.0.0.1").pathname;
    res.setHeader("Content-Security-Policy",
      "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'");
    res.setHeader("Cache-Control", "no-store");
    if (await serveProvingKeys(req, res, path)) return;
    const file = join(dist, path === "/" ? "index.html" : path);
    const type = types[extname(file)];
    if (file.startsWith(dist + "/") && type && existsSync(file)) {
      res.writeHead(200, { "Content-Type": type }).end(readFileSync(file));
    } else {
      res.writeHead(404).end();
    }
  } catch (error) {
    res.destroy(error as Error);
  }
});

const started = performance.now();
function withDeadline<T>(operation: Promise<T>, ms: number, description: string): Promise<T> {
  const controller = new AbortController();
  const deadline = delay(ms, undefined, { ref: false, signal: controller.signal }).then(() => {
    throw new Error(`Timed out waiting for ${description}`);
  });
  return Promise.race([operation, deadline]).finally(() => controller.abort());
}

let browser: Browser | undefined;
try {
  await build({
    root: import.meta.dirname, configFile: join(web, "vite.config.ts"), mode: "engine", logLevel: "warn",
    build: { outDir: dist, emptyOutDir: true },
  });
  site.listen(0, "127.0.0.1");
  await once(site, "listening");
  const address = site.address();
  assert.ok(address && typeof address !== "string");
  browser = await Browser.launch({ dir: tmp, args: [
    "--disable-background-networking",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
  ] });
  const page = await withDeadline(browser.newPage(), 15_000, "a Chrome page");
  await withDeadline(page.goto(`http://127.0.0.1:${address.port}/`), 30_000, "the browser to load the page");
  await page.waitFor("typeof window.proveFakeCardWitnessTwice === 'function'", "the worker randomness test page");
  for (const name of ["card_proof_rs2048_v2", "card_proof_rs4096_v2"] as const) {
    const { issuer, proofLength, publicInputCount, verificationKeySha256 } = PROOF_FORMATS[name];
    const { bits } = CIRCUITS[name];
    const start = performance.now();
    const fixture = join(tmp, issuer);
    execFileSync("python3", [join(root, "circuits/card-proof/fixture.py"), `${issuer.toLowerCase()}-leaf`, fixture]);
    const input = readFileSync(join(fixture, "input.json"), "utf8");
    const expected = readFileSync(join(fixture, "expected.bin"));
    assert.equal(expected.length, publicInputCount * 32, `${issuer}: expected public input count`);
    const fields = Array.from({ length: publicInputCount }, (_, i) => expected.toString("hex", i * 32, (i + 1) * 32));
    const [a, b] = await withDeadline(
      page.eval<[number[], number[]]>(
        `window.proveFakeCardWitnessTwice(${JSON.stringify(name)}, ${input}, ${JSON.stringify(fields)})`,
      ),
      190_000, `${issuer} proof workers`,
    );
    const first = Buffer.from(a);
    const second = Buffer.from(b);
    assertFreshProofRandomness(first, second);
    assert.throws(() => assertFreshProofRandomness(first, first), /randomized proof field 0 repeated/, `${issuer}: reused proof`);

    const header = Buffer.alloc(8);
    header.writeUInt32BE(proofLength);
    header.writeUInt32BE(publicInputCount, 4);
    const result: string = execFileSync(verifier, [
      join(artifacts, String(bits), "verifying.key"), verificationKeySha256, String(proofLength), String(publicInputCount),
    ], { input: Buffer.concat([header, first, expected, header, second, expected]), encoding: "utf8", timeout: 120_000 });
    assert.equal(result, "ready\nvalid\nvalid\n", `${issuer}: both worker proofs must verify`);
    console.log(`ok ${issuer}: randomized fields changed, replay rejected, both proofs valid (${((performance.now() - start) / 1000).toFixed(1)}s)`);
  }
  console.log(`Worker randomness test finished in ${((performance.now() - started) / 1000).toFixed(1)}s`);
} finally {
  try {
    await browser?.close();
  } finally {
    site.close();
    site.closeAllConnections();
    rmSync(tmp, { recursive: true, force: true });
  }
}
