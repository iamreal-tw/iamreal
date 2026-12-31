import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createReadStream, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { loadavg, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { clearInterval, clearTimeout, setInterval, setTimeout } from "node:timers";
import { setTimeout as delay } from "node:timers/promises";
import { Browser, CHROME } from "../e2e/cdp.ts";
import { launchSafari, SafariSessionError, watchSafariRss } from "./safari.ts";

const here = import.meta.dirname;
const root = resolve(here, "../../..");
const [buildDir, proverPath, verifier, choice = "both", repetitions = "3"] = process.argv.slice(2);
const trials = Number(repetitions);
if (!buildDir || !proverPath || !verifier || !["chrome", "firefox", "safari", "both"].includes(choice)
    || !Number.isSafeInteger(trials) || trials < 1) {
  throw new Error("Usage: run.ts CIRCUIT_BUILD PROVER_WASM SPARTAN_VERIFY [chrome|firefox|safari|both] [trials]");
}
const engines = choice === "both" ? ["chrome", "firefox"] : [choice];
const circuitRoot = resolve(buildDir);
const prover = resolve(proverPath);
const verify = resolve(verifier);
if (engines.includes("chrome") && !CHROME.includes("Google Chrome for Testing.app/")) {
  throw new Error("Set CHROME to the executable in a separate Google Chrome for Testing.app");
}
const firefox = process.env.FIREFOX ?? "/Applications/Firefox.app/Contents/MacOS/firefox";
const maxLoad = Number(process.env.BROWSER_PROOF_MAX_LOAD ?? Infinity);
if (!(maxLoad > 0)) throw new Error("BROWSER_PROOF_MAX_LOAD must be positive");

async function waitForLoad() {
  let load = loadavg();
  if (load[0]! >= maxLoad) {
    console.error(`Waiting for one-minute load below ${maxLoad}, now ${load[0]}`);
    do {
      await delay(10_000);
      load = loadavg();
    } while (load[0]! >= maxLoad);
  }
  return load;
}

const html = '<!doctype html><meta charset="utf-8"><script defer src="/calculator"></script>'
  + '<script defer src="/page.js"></script>';
const page = readFileSync(join(here, "page.js"));
const artifacts = readFileSync(join(root, "circuits/card-proof/artifacts.sha256"), "utf8");
const spec = readFileSync(join(root, "spec/proof-verification.md"), "utf8");

async function checkDigest(path: string, expected: string | undefined) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  if (hash.digest("hex") !== expected) throw new Error(`Wrong artifact digest: ${path}`);
}

async function prepare(bits: number, issuer: string, temp: string) {
  const name = `card_proof_rs${bits}`;
  // Rows are appended: the last row of this issuer is the one these sources build, whatever its name in the table.
  const row = [...spec.matchAll(new RegExp(`^\\| \`card_proof_\\w+\` \\| \`${issuer}\` \\| (\\d+) \\| (\\d+) \\| \`([a-f0-9]{64})\` \\| \`[a-f0-9]{40}\` \\|$`, "gm"))].at(-1);
  if (!row?.[3]) throw new Error(`Missing proof specification for ${name}`);
  const publicCount = Number(row[1]);
  const proofBytes = Number(row[2]);
  const vkDigest = row[3];
  const build = join(circuitRoot, String(bits));
  const key = join(build, "proving.key");
  const vk = join(build, "verifying.key");
  const witness = join(build, `${name}_js`, `${name}.wasm`);
  for (const [file, path] of [[`${name}.proving.key`, key], [`${name}.wasm`, witness]] as const) {
    const digest = artifacts.split("\n").find(line => line.endsWith(`  ${file}`))?.split(" ")[0];
    await checkDigest(path, digest);
  }
  const fixture = join(temp, issuer);
  execFileSync("python3", [join(root, "circuits/card-proof/fixture.py"), `${issuer.toLowerCase()}-leaf`, fixture]);
  const expected = readFileSync(join(fixture, "expected.bin"));
  if (expected.length !== publicCount * 32) throw new Error("Wrong public input count");
  const calculator = readFileSync(join(dirname(witness), "witness_calculator.js"), "utf8");
  return { witness, key, vk, vkDigest, proofBytes, publicCount, expected,
    calculatorScript: `const module = { exports: {} };\n${calculator}`,
    input: readFileSync(join(fixture, "input.json")),
    metadata: JSON.stringify({ bits, proofBytes, keyBytes: statSync(key).size }),
  };
}

async function requestBody(request: IncomingMessage, limit: number) {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > limit) throw new Error("Oversized benchmark result");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, length);
}

// RSS from a single process-table snapshot. A shared physical page may
// contribute to the RSS of more than one process.
function treeRssKiB(pid: number): number {
  const rows = execFileSync("ps", ["-ax", "-o", "pid=,ppid=,rss="], { encoding: "utf8" })
    .trim().split("\n").map(line => line.trim().split(/\s+/).map(Number));
  const pending = [pid];
  let rss = 0;
  while (pending.length) {
    const parent = pending.pop();
    for (const [id, ppid, resident] of rows) {
      if (id === parent) rss += resident ?? 0;
      if (ppid === parent && id !== undefined) pending.push(id);
    }
  }
  return rss;
}

type Assets = Awaited<ReturnType<typeof prepare>>;
type Result = { proof: Buffer; metrics: Record<string, number> } | Error;

async function measure(engine: string, temp: string, assets: Assets, trialMetrics: {
  peakRssKiB?: number;
  browserVersion?: string;
}) {
  let stage = "loading modules and fixture";
  let pageRequested = false;
  let finish!: (result: Result) => void;
  const result = new Promise<Result>(resolve => { finish = resolve; });
  const resources = new Map([
    ["/", ["text/html", html] as const],
    ["/page.js", ["text/javascript", page] as const],
    ["/calculator", ["text/javascript", assets.calculatorScript] as const],
    ["/case", ["application/json", assets.metadata] as const],
    ["/input", ["application/json", assets.input] as const],
    ["/expected", ["application/octet-stream", assets.expected] as const],
  ]);
  const files = new Map([
    ["/prover", ["application/wasm", prover] as const],
    ["/witness", ["application/wasm", assets.witness] as const],
    ["/key", ["application/octet-stream", assets.key] as const],
  ]);
  const phases = new Map([
    ["/phase/witness", "calculating witness"],
    ["/phase/key", "loading the proving key and copying the witness"],
    ["/phase/proof", "proving"],
  ]);

  const server = createServer(async (request, response) => {
    try {
      const url = request.url ?? "";
      response.setHeader("Cache-Control", "no-store");
      response.setHeader("Content-Security-Policy",
        "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'");
      if (request.method === "GET") {
        if (url === "/" && engine === "safari") {
          if (pageRequested) {
            finish(new Error(`Safari reloaded the benchmark page while ${stage}`));
            response.writeHead(409).end();
            return;
          }
          pageRequested = true;
        }
        const resource = resources.get(url);
        if (resource) {
          response.setHeader("Content-Type", resource[0]);
          response.end(resource[1]);
          return;
        }
        const file = files.get(url);
        if (file) {
          response.setHeader("Content-Type", file[0]);
          response.setHeader("Content-Length", statSync(file[1]).size);
          await pipeline(createReadStream(file[1]), response);
          return;
        }
      }
      if (request.method === "POST") {
        const phase = phases.get(url);
        if (phase) {
          stage = phase;
        } else if (url === "/result") {
          const proof = await requestBody(request, assets.proofBytes);
          if (proof.length !== assets.proofBytes) throw new Error("Wrong proof length");
          const metrics = JSON.parse(String(request.headers["x-bench-metrics"]));
          finish({ proof, metrics });
        } else if (url === "/failure") {
          finish(new Error(`${stage}: ${(await requestBody(request, 4096)).toString()}`));
        } else {
          response.statusCode = 404;
        }
        response.end();
        return;
      }
      response.writeHead(404).end();
    } catch (error) {
      finish(new Error(`${stage}: ${String(error)}`));
      response.destroy();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing loopback port");
  const url = `http://127.0.0.1:${address.port}/`;

  let chrome: Browser | undefined;
  let fox: ReturnType<typeof spawn> | undefined;
  let safari: Awaited<ReturnType<typeof launchSafari>> | undefined;
  let stopSafariRss: ReturnType<typeof watchSafariRss> | undefined;
  let sampler: NodeJS.Timeout | undefined;
  const recordRss = (rss: number) => {
    if (rss) trialMetrics.peakRssKiB = Math.max(trialMetrics.peakRssKiB ?? 0, rss);
  };
  const sample = (readRss: () => number) => {
    try {
      recordRss(readRss());
    } catch (error) {
      finish(new Error(`RSS sampling failed: ${String(error)}`));
    }
  };
  const timeout = setTimeout(() => finish(new Error(`Timed out while ${stage}`)), 5 * 60_000);
  try {
    if (engine === "chrome") {
      chrome = await Browser.launch({ dir: temp, args: [
        "--disable-background-networking",
        "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
      ] });
      const tab = await chrome.newPage();
      chrome.on((method, params) => {
        if (method === "Target.targetCrashed" && params.targetId === tab.targetId) {
          finish(new Error(`Chrome renderer crashed while ${stage}: ${params.status} (${params.errorCode})`));
        }
      });
      const { processInfo } = await chrome.send("SystemInfo.getProcessInfo");
      const pid: unknown = processInfo.find((process: { type: string }) => process.type === "browser")?.id;
      if (typeof pid !== "number" || !Number.isInteger(pid)) {
        throw new Error("Chrome did not report its browser PID");
      }
      const readRss = () => treeRssKiB(pid);
      sample(readRss);
      sampler = setInterval(sample, 100, readRss);
      void tab.send("Page.navigate", { url }).catch(error => finish(error));
    } else if (engine === "firefox") {
      const profile = mkdtempSync(join(temp, "firefox-"));
      writeFileSync(join(profile, "user.js"), [
        'user_pref("network.proxy.type", 1);',
        'user_pref("network.proxy.http", "127.0.0.1");',
        'user_pref("network.proxy.http_port", 1);',
        'user_pref("network.proxy.ssl", "127.0.0.1");',
        'user_pref("network.proxy.ssl_port", 1);',
        'user_pref("network.proxy.no_proxies_on", "127.0.0.1");',
      ].join("\n"));
      fox = spawn(firefox, ["--headless", "--no-remote", "--profile", profile, url], { stdio: "ignore" });
      fox.once("error", error => finish(error));
      fox.once("exit", (status, signal) => finish(new Error(`Firefox exited while ${stage}: ${signal ?? status}`)));
      const pid = fox.pid;
      if (pid !== undefined) sampler = setInterval(sample, 100, () => treeRssKiB(pid));
    } else {
      safari = await launchSafari();
      trialMetrics.browserVersion = safari.version;
      stopSafariRss = watchSafariRss(recordRss, finish);
      void safari.navigate(url).catch(error => finish(new Error(`${stage}: ${String(error)}`)));
    }
    const outcome = await result;
    if (outcome instanceof Error) throw outcome;
    if (!trialMetrics.peakRssKiB) throw new Error("No RSS samples from the browser");
    return outcome;
  } finally {
    clearTimeout(timeout);
    clearInterval(sampler);
    if (fox?.pid !== undefined && fox.exitCode === null && fox.signalCode === null) {
      const closed = once(fox, "exit");
      fox.kill();
      if (!(await Promise.race([closed.then(() => true), delay(2000, false, { ref: false })]))) {
        fox.kill("SIGKILL");
        await closed;
      }
    }
    try {
      await chrome?.close();
      try {
        await stopSafariRss?.();
      } finally {
        await safari?.close();
      }
    } finally {
      server.close();
      server.closeAllConnections();
    }
  }
}

const temp = mkdtempSync(join(tmpdir(), "iamreal-browser-proof-"));
let failed = false;
try {
  cases: for (const [bits, issuer] of [[2048, "G2"], [4096, "G3"]] as const) {
    const assets = await prepare(bits, issuer, temp);
    for (const engine of engines) {
      for (let trial = 1; trial <= trials; trial++) {
        const loadBefore = await waitForLoad();
        const started = performance.now();
        const trialMetrics = {};
        try {
          const { proof, metrics } = await measure(engine, temp, assets, trialMetrics);
          const loadAfter = loadavg();
          const header = Buffer.alloc(8);
          header.writeUInt32BE(proof.length);
          header.writeUInt32BE(assets.publicCount, 4);
          const output = execFileSync(verify, [
            assets.vk, assets.vkDigest, String(assets.proofBytes), String(assets.publicCount),
          ], { input: Buffer.concat([header, proof, assets.expected]), encoding: "utf8" });
          if (output !== "ready\nvalid\n") throw new Error("Native verifier rejected browser proof");
          console.log(JSON.stringify({ engine, issuer, trial, ...metrics, ...trialMetrics,
            loadBefore, loadAfter, verified: true }));
        } catch (error) {
          failed = true;
          console.log(JSON.stringify({ engine, issuer, trial, ...trialMetrics,
            elapsedMs: performance.now() - started, loadBefore, loadAfter: loadavg(),
            verified: false, error: String(error) }));
          if (error instanceof SafariSessionError) break cases;
        }
      }
    }
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
if (failed) process.exitCode = 1;
