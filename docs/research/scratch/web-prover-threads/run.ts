import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createReadStream, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { loadavg, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { Browser, CHROME } from "../../../../web/test/e2e/cdp.ts";

const here = import.meta.dirname;
const root = resolve(here, "../../../..");
const [circuitRoot, output, verifier, trials = "3", counts = "0,1,2,4,8", generations = "G2,G3"] =
  process.argv.slice(2);
assert(circuitRoot && output && verifier, "Usage: run.ts CIRCUIT_BUILD REACTOR_BUILD SPARTAN_VERIFY [trials] [counts] [generations]");
assert(Number.isSafeInteger(+trials) && +trials > 0);
const bulk = process.env.WITNESS_READ === "bulk";
const noIsolation = process.env.PROVER_NO_ISOLATION === "1";
const dip = process.env.PROVER_POLICY === "dip";
const measureCpu = process.env.PROVER_CPU === "1";
const threadsList = counts.split(",").map(Number);
assert(threadsList.every(threads => [0, 1, 2, 4, 8].includes(threads)));
if (noIsolation) assert(threadsList.every(threads => threads === 1), "Only probe one thread without isolation");
const pinned = new Map(readFileSync(join(root, "circuits/card-proof/artifacts.sha256"), "utf8")
  .trim().split("\n").map(line => line.split(/\s+/).reverse() as [string, string]));
const spec = readFileSync(join(root, "spec/proof-verification.md"), "utf8");

async function check(path: string, digest: string | undefined) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  assert.equal(hash.digest("hex"), digest, path);
}

async function prepare(issuer: string, temp: string) {
  assert(["G2", "G3"].includes(issuer));
  const bits = issuer === "G2" ? 2048 : 4096;
  const name = `card_proof_rs${bits}`;
  const row = spec.split("\n").find(line => line.startsWith(`| \`${name}\` | \`${issuer}\` |`));
  assert(row);
  const [, , , publicCountText, proofBytesText, keyDigest] = row.split("|").map(value => value.trim());
  const publicCount = Number(publicCountText);
  const proofBytes = Number(proofBytesText);
  const vkDigest = keyDigest.replaceAll("`", "");
  const build = join(circuitRoot, String(bits));
  const key = join(build, "proving.key");
  const vk = join(build, "verifying.key");
  const generated = join(build, `${name}_js`);
  const witness = join(generated, `${name}.wasm`);
  await check(key, pinned.get(`${name}.proving.key`));
  await check(witness, pinned.get(`${name}.wasm`));
  const calculatorPath = join(generated, "witness_calculator.js");
  await check(calculatorPath, "cc2d37b2cff2a589dd86f8636f1a1dc9fe4a854550b021aa0cea2e235d14e942");
  const calculator = readFileSync(calculatorPath, "utf8")
    .replace("module.exports = ", "export default ").replace("a = flatArray(input);", "const a = flatArray(input);");
  const fixture = join(temp, issuer);
  execFileSync("python3", [join(root, "circuits/card-proof/fixture.py"), `${issuer.toLowerCase()}-leaf`, fixture]);
  const expected = readFileSync(join(fixture, "expected.bin"));
  assert.equal(expected.length, publicCount * 32);
  return { bits, key, vk, vkDigest, publicCount, proofBytes, witness, calculator, expected,
    keyBytes: statSync(key).size, input: readFileSync(join(fixture, "input.json")) };
}

function treeRssKiB(pid: number) {
  const rows = execFileSync("ps", ["-ax", "-o", "pid=,ppid=,rss="], { encoding: "utf8" })
    .trim().split("\n").map(line => line.trim().split(/\s+/).map(Number));
  const queue = [pid];
  let rss = 0;
  for (const parent of queue) {
    for (const [id, ppid, resident] of rows) {
      if (id === parent) rss += resident;
      if (ppid === parent) queue.push(id);
    }
  }
  return rss;
}

type Assets = Awaited<ReturnType<typeof prepare>>;
type Outcome = { proof: Buffer; metrics: Record<string, number | string | boolean> };

const browserVersion = execFileSync(CHROME, ["--version"], { encoding: "utf8" }).trim();
async function measure(assets: Assets, threads: number, isolated: boolean, temp: string) {
  let stage = "setup";
  let peakRssKiB = 0;
  const phaseRssKiB: Record<string, number> = {};
  let browser: Browser | undefined;
  let rendererCpuBefore: number | undefined;
  async function rendererCpuTime() {
    const { processInfo } = await browser!.send("SystemInfo.getProcessInfo");
    return processInfo.filter((process: { type: string }) => process.type === "renderer")
      .reduce((sum: number, process: { cpuTime: number }) => sum + process.cpuTime, 0) as number;
  }
  const { promise, resolve: done, reject: fail } = Promise.withResolvers<Outcome>();
  const html = '<!doctype html><meta charset="utf-8"><script type="module" src="/bench-page.js"></script>';
  const resources = new Map<string, [string, string | Buffer]>([
    ["/", ["text/html", html]],
    ["/case", ["application/json", JSON.stringify({ threads, bulk, isolated, bits: assets.bits, keyBytes: assets.keyBytes, proofBytes: assets.proofBytes })]],
    ["/input", ["application/json", assets.input]],
    ["/expected", ["application/octet-stream", assets.expected]],
    ["/calculator.js", ["text/javascript", assets.calculator]],
  ]);
  const files = new Map([
    ["/witness.wasm", ["application/wasm", assets.witness]],
    ["/key", ["application/octet-stream", assets.key]],
    ["/baseline.wasm", ["application/wasm", join(output, "baseline.wasm")]],
    ["/threaded_bg.wasm", ["application/wasm", join(output, "threaded_bg.wasm")]],
    ["/threaded.js", ["text/javascript", join(output, "threaded.js")]],
    ...["bench-page", "proof-worker", "witness-worker", "rayon-worker"].map(name =>
      [`/${name}.js`, ["text/javascript", join(here, `${name}.js`)] ] as const),
  ]);

  const server = createServer(async (req, res) => {
    try {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self'");
      res.setHeader("Cross-Origin-Opener-Policy", isolated && !dip ? "same-origin" : "same-origin-allow-popups");
      if (isolated && dip) res.setHeader("Document-Isolation-Policy", "isolate-and-credentialless");
      if (isolated && !dip) res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
      const url = req.url ?? "";
      if (req.method === "GET") {
        const resource = resources.get(url);
        if (resource) return res.writeHead(200, { "Content-Type": resource[0] }).end(resource[1]);
        const file = files.get(url);
        if (file) {
          const [type, path] = file;
          res.writeHead(200, { "Content-Type": type, "Content-Length": statSync(path).size });
          await pipeline(createReadStream(path), res);
          return;
        }
      }
      if (req.method === "POST") {
        if (["/phase/setup", "/phase/key", "/phase/proof", "/phase/witness"].includes(url)) {
          stage = url.split("/").at(-1)!;
          if (measureCpu && stage === "proof") rendererCpuBefore = await rendererCpuTime();
          return res.end();
        }
        if (url === "/result" || url === "/failure") {
          const chunks = [];
          let size = 0;
          for await (const chunk of req) {
            size += chunk.length;
            assert(size <= assets.proofBytes);
            chunks.push(chunk);
          }
          const body = Buffer.concat(chunks);
          res.end();
          if (url === "/failure") return fail(new Error(`${stage}: ${body.toString()}`));
          assert.equal(body.length, assets.proofBytes);
          const metrics = JSON.parse(String(req.headers["x-bench-metrics"]));
          if (rendererCpuBefore !== undefined) metrics.rendererProofCpuSeconds = await rendererCpuTime() - rendererCpuBefore;
          return done({ proof: body, metrics });
        }
      }
      res.writeHead(404).end();
    } catch (error) {
      fail(error);
      res.destroy();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string" && address.port !== 61161);
  let sampler: ReturnType<typeof setInterval> | undefined;
  const timeout = setTimeout(() => fail(new Error(`Timed out during ${stage}`)), 180_000);
  try {
    browser = await Browser.launch({ dir: temp, args: [
      "--disable-background-networking",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    ] });
    const tab = await browser.newPage();
    browser.on((method, params) => {
      if (method === "Target.targetCrashed" && params.targetId === tab.targetId) {
        fail(new Error(`Chrome renderer crashed during ${stage}`));
      }
    });
    const { processInfo } = await browser.send("SystemInfo.getProcessInfo");
    const pid = processInfo.find((process: { type: string }) => process.type === "browser")?.id;
    assert(Number.isInteger(pid));
    sampler = setInterval(() => {
      try {
        const rss = treeRssKiB(pid);
        peakRssKiB = Math.max(peakRssKiB, rss);
        phaseRssKiB[stage] = Math.max(phaseRssKiB[stage] ?? 0, rss);
      } catch (error) {
        fail(error);
      }
    }, 100);
    await tab.send("Page.navigate", { url: `http://127.0.0.1:${address.port}/` });
    const { proof, metrics } = await promise;
    assert(peakRssKiB > 0, "No RSS samples from the browser");
    return { proof, metrics, peakRssKiB, phaseRssKiB };
  } finally {
    clearInterval(sampler);
    clearTimeout(timeout);
    try {
      await browser?.close();
    } finally {
      server.close();
      server.closeAllConnections();
    }
  }
}

const temp = mkdtempSync(join(tmpdir(), "iamreal-prover-threads-"));
try {
  const assets = new Map<string, Assets>();
  for (const issuer of generations.split(",")) assets.set(issuer, await prepare(issuer, temp));
  for (let trial = 1; trial <= +trials; trial++) {
    // Rotate the thread counts across rounds to reduce a fixed run-order effect.
    const rotation = (trial - 1) % threadsList.length;
    const counts = threadsList.slice(rotation).concat(threadsList.slice(0, rotation));
    for (const threads of counts) {
      for (const [issuer, sample] of assets) {
        const loadBefore = loadavg();
        const isolated = !!threads && !noIsolation;
        const policy = !isolated ? "none" : dip ? "dip" : "coop-coep";
        const label = { issuer, threads, isolated, policy, bulk, trial, browserVersion, loadBefore };
        try {
          const { proof, metrics, peakRssKiB, phaseRssKiB } = await measure(sample, threads, isolated, temp);
          const loadAfter = loadavg();
          const frame = Buffer.alloc(8);
          frame.writeUInt32BE(proof.length);
          frame.writeUInt32BE(sample.publicCount, 4);
          const result = execFileSync(verifier, [sample.vk, sample.vkDigest,
            String(sample.proofBytes), String(sample.publicCount)],
          { input: Buffer.concat([frame, proof, sample.expected]), encoding: "utf8" });
          assert.equal(result, "ready\nvalid\n");
          console.log(JSON.stringify({ ...label, loadAfter, ...metrics, peakRssKiB, phaseRssKiB, verified: true }));
        } catch (error) {
          console.log(JSON.stringify({ ...label, verified: false, error: String(error) }));
          process.exitCode = 1;
        }
      }
    }
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
