// Run from the repository root with Node 22 and a locally installed Chrome.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Browser, Page, sleep } from "../../../../web/test/e2e/cdp.ts";
import { FakeComponent } from "../../../../web/test/e2e/fake-component.ts";
import { DATA_ORIGINS, EVERY_RESPONSE, proofPageHeaders } from "../../../../worker/src/headers.ts";

const coop = "Cross-Origin-Opener-Policy";
const coep = "Cross-Origin-Embedder-Policy";
const dip = "Document-Isolation-Policy";
const policies = {
  baseline: { [coop]: "same-origin-allow-popups" },
  allowPopupsRequireCorp: { [coop]: "same-origin-allow-popups", [coep]: "require-corp" },
  allowPopupsCredentialless: { [coop]: "same-origin-allow-popups", [coep]: "credentialless" },
  sameOriginRequireCorp: { [coop]: "same-origin", [coep]: "require-corp" },
  sameOriginCredentialless: { [coop]: "same-origin", [coep]: "credentialless" },
  documentIsolation: { [coop]: "same-origin-allow-popups", [dip]: "isolate-and-credentialless" },
};
const firefox = process.env.FIREFOX;
const firefoxModes = ["baseline", "sameOriginRequireCorp", "sameOriginCredentialless", "documentIsolation"];
const firefoxReports = [];
let finishFirefox;
const firefoxDone = new Promise(resolve => { finishFirefox = resolve; });

async function serve(handler) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  assert.notEqual(port, 61161);
  return { server, origin: `http://127.0.0.1:${port}` };
}

const body = {
  "/crl/index.jsonl": "crl index",
  "/crl/fixture.crl": "crl bytes",
  "/proving-keys/fixture.key.gz": "proving key bytes",
};
const observations = new Map();
const data = await serve((req, res) => {
  const path = req.url;
  observations.set(path, { cookie: req.headers.cookie ?? null, referer: req.headers.referer ?? null });
  if (path in body) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.end(body[path]);
  }
  if (path === "/corp") res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  res.end("resource without CORS");
});

const component = new FakeComponent();
const componentOrigin = await component.start();
assert.notEqual(new URL(componentOrigin).port, "61161");
const keys = await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
  false,
  ["sign", "verify"],
);
const certificate = new Uint8Array([0x30, 0x00]);
component.card = {
  certificates: [certificate],
  signingCertificate: certificate,
  signingKey: keys.privateKey,
  pin: "012345",
  tries: 3,
};

const font = readFileSync("design/fonts/web/GenRyuMin2TW-B.000.woff2");
const productionBridge = Object.fromEntries(["card", "hipki"].map((name) => [
  `${name}.ts`,
  stripTypeScriptTypes(readFileSync(`web/src/card/${name}.ts`, "utf8"), { mode: "strip" }),
]));

const fetchOptions = {
  method: "GET",
  mode: "cors",
  credentials: "omit",
  cache: "no-store",
  redirect: "error",
  referrerPolicy: "no-referrer",
};
const dataGet = `async (path) => fetch(${JSON.stringify(data.origin)} + path, ${JSON.stringify(fetchOptions)}).then(r => r.text()).catch(() => null)`;
const current = proofPageHeaders("production");

// This reproduces the production bridge, worker resource classes and CSP,
// substituting one loopback origin for the data domain.
const app = await serve((req, res) => {
  const [, mode, file] = req.url.split("?")[0].split("/");
  if (!Object.hasOwn(policies, mode)) return res.writeHead(404).end();
  const headers = {
    ...EVERY_RESPONSE,
    ...current,
    ...policies[mode],
    "Content-Security-Policy": current["Content-Security-Policy"].replace(DATA_ORIGINS.production, data.origin),
    "Cache-Control": "no-store",
  };
  if (firefox && file === "result" && req.method === "POST") {
    const chunks = [];
    req.on("data", chunk => chunks.push(chunk));
    req.on("end", () => {
      const assets = JSON.parse(Buffer.concat(chunks));
      const noCorsCookies = ["/bare", "/corp"].map(path => observations.get(path)?.cookie ?? null);
      firefoxReports.push({ name: mode, ...assets, noCorsCookies });
      observations.clear();
      const next = firefoxModes[firefoxModes.indexOf(mode) + 1];
      res.end(next ? `/${next}/?probe` : "");
      if (!next) finishFirefox(firefoxReports);
    });
    return;
  }
  if (Object.hasOwn(productionBridge, file)) {
    return res.writeHead(200, { ...headers, "Content-Type": "text/javascript" }).end(productionBridge[file]);
  }
  if (file === "fixture.woff2") return res.writeHead(200, { ...headers, "Content-Type": "font/woff2" }).end(font);
  if (file === "style.css") {
    return res.writeHead(200, { ...headers, "Content-Type": "text/css" })
      .end('@font-face { font-family: Probe; src: url(fixture.woff2) format("woff2"); }');
  }
  if (file === "worker.js") {
    return res.writeHead(200, { ...headers, "Content-Type": "text/javascript" }).end(`
      const get = ${dataGet};
      onmessage = async ({data: memory}) => {
        if (memory) Atomics.store(new Int32Array(memory.buffer), 0, 17);
        postMessage({ isolated: crossOriginIsolated, key: await get("/proving-keys/fixture.key.gz") });
      };
    `);
  }
  if (file === "app.js") {
    return res.writeHead(200, { ...headers, "Content-Type": "text/javascript" }).end(`
      import { HipkiCard } from "./hipki.ts";
      const card = new HipkiCard(${JSON.stringify(componentOrigin)});
      const get = ${dataGet};
      for (const command of ["read", "sign"]) {
        document.getElementById(command).onclick = async () => {
          try {
            if (!card.open()) throw new Error("popup blocked");
            const result = command === "read"
              ? (await card.readCertificates(() => { globalThis.ready = true; })).map(c => Array.from(c))
              : Array.from((await card.sign(new TextEncoder().encode("A".repeat(31)), () => "012345", new AbortController().signal)).signature);
            await card.release();
            globalThis[command + "Result"] = {result};
          } catch (error) {
            globalThis[command + "Result"] = {error: error.code ?? error.message};
          }
        };
      }
      const noCors = (path) => fetch(${JSON.stringify(data.origin)} + path, {
        mode: "no-cors", credentials: "include", cache: "no-store",
      }).then(r => r.type).catch(() => null);
      globalThis.assetResults = (async () => {
        const worker = new Worker("./worker.js", { type: "module" });
        const memory = crossOriginIsolated ? new WebAssembly.Memory({initial: 1, maximum: 1, shared: true}) : null;
        const workerDone = new Promise((resolve, reject) => {
          worker.onmessage = e => resolve(e.data);
          worker.onerror = reject;
        });
        worker.postMessage(memory);
        const [fromWorker, index, crl, noCorsBare, noCorsCorp, noCorsGet, font] = await Promise.all([
          workerDone, get("/crl/index.jsonl"), get("/crl/fixture.crl"),
          noCors("/bare"), noCors("/corp"), get("/no-acao"), document.fonts.load("16px Probe"),
        ]);
        worker.terminate();
        return {
          windowIsolated: crossOriginIsolated, workerIsolated: fromWorker.isolated,
          sharedWasmMemoryValue: memory ? Atomics.load(new Int32Array(memory.buffer), 0) : null,
          index, crl, key: fromWorker.key, font: font[0]?.status, noCorsBare, noCorsCorp, noCorsGet,
        };
      })();
      if (location.search === "?probe") {
        assetResults.catch(error => ({error: String(error)})).then(async result => {
          const next = await fetch("./result", {method: "POST", body: JSON.stringify(result)}).then(r => r.text());
          if (next) location.assign(next);
        });
      }
    `);
  }
  if (file) return res.writeHead(404).end();
  res.writeHead(200, {
    ...headers,
    "Content-Type": "text/html; charset=utf-8",
    "Set-Cookie": "lab=1; SameSite=Lax; Path=/",
  }).end(`<!doctype html><title>Proof policy test</title><link rel="stylesheet" href="./style.css">
    <button id="read">Read</button><button id="sign">Sign</button><script type="module" src="./app.js"></script>`);
});

async function probeFirefox() {
  const profile = mkdtempSync(join(tmpdir(), "iamreal-isolation-"));
  // Route non-loopback background requests to an unused local proxy port.
  writeFileSync(join(profile, "user.js"), `
    user_pref("network.proxy.type", 1);
    user_pref("network.proxy.http", "127.0.0.1");
    user_pref("network.proxy.http_port", 1);
    user_pref("network.proxy.ssl", "127.0.0.1");
    user_pref("network.proxy.ssl_port", 1);
    user_pref("network.proxy.no_proxies_on", "localhost, 127.0.0.1");
    user_pref("network.dns.disablePrefetch", true);
    user_pref("network.prefetch-next", false);
  `);
  console.log(execFileSync(firefox, ["--version"], { encoding: "utf8" }).trim());
  const child = spawn(firefox, [
    "--headless", "--no-remote", "--profile", profile, app.origin + "/baseline/?probe",
  ], { stdio: "ignore" });
  const closed = new Promise(resolve => child.once("exit", resolve));
  const gone = closed.then(code => { throw new Error(`Firefox exited (${code})`); });
  const timeout = delay(45_000, undefined, { ref: false }).then(() => { throw new Error("Firefox report timed out"); });
  try {
    const reports = await Promise.race([firefoxDone, gone, timeout]);
    assert.deepEqual(reports.map(report => report.name), firefoxModes);
    for (const report of reports) {
      assert.equal(report.font, "loaded", JSON.stringify(report));
      assert.equal(report.index, body["/crl/index.jsonl"]);
      assert.equal(report.key, body["/proving-keys/fixture.key.gz"]);
      console.log(JSON.stringify(report));
    }
  } finally {
    child.kill();
    await closed;
    rmSync(profile, { recursive: true, force: true });
  }
}

let browser;

async function openedFrom(page, url) {
  const deadline = Date.now() + 10_000;
  await page.send("Page.bringToFront");
  await page.click("#go");
  while (Date.now() < deadline) {
    for (const [sessionId, session] of browser.sessions) {
      if (session.type === "page" && session.url === url) return new Page(browser, sessionId, session.targetId);
    }
    await sleep(50);
  }
  throw new Error(`opener did not create a tab: ${await page.eval("typeof w")} ${JSON.stringify([...browser.sessions.values()])}`);
}

try {
  if (firefox) {
    await probeFirefox();
  } else {
    browser = await Browser.launch({
      dir: tmpdir(),
      args: [
        "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1",
        "--disable-background-networking",
        "--no-proxy-server",
      ],
    });
    console.log(JSON.stringify(await browser.send("Browser.getVersion")));
    for (const [name, policy] of Object.entries(policies)) {
      observations.clear();
      component.requests.length = 0;
      const appUrl = `${app.origin}/${name}/`;
      const attackerHits = [];
      component.pages = (path) => {
        if (path === "/foreign-opener") {
          return `<!doctype html><button id="go" onclick="window.w = window.open('${appUrl}', '_blank')">Open</button><button id="named">Try named lookup</button>`;
        }
        attackerHits.push(path);
        return "<!doctype html><title>other site</title>";
      };

      const opener = await browser.newPage();
      await opener.goto(componentOrigin + "/foreign-opener");
      const page = await openedFrom(opener, appUrl);
      await page.waitFor("location.href === " + JSON.stringify(appUrl) + " && globalThis.assetResults !== undefined", "the test page");
      const openerCut = await opener.waitFor("w.closed", "the foreign opener to lose its handle");
      assert.equal(await page.eval("opener === null"), true);
      await opener.eval(`try { w.location = "${componentOrigin}/replace"; } catch {} true`);
      assert.equal(await page.eval("location.href"), appUrl);
      assert.equal(attackerHits.includes("/replace"), false);

      const assets = await page.eval("assetResults");
      const noCorsCookies = ["/bare", "/corp"].map(path => observations.get(path)?.cookie ?? null);
      for (const path of Object.keys(body)) assert.deepEqual(observations.get(path), { cookie: null, referer: null });

      let release;
      component.hold = new Promise(resolve => { release = resolve; });
      const previousSessions = new Set(browser.sessions.keys());
      await page.send("Page.bringToFront");
      await page.click("#read");
      let namedLookupLeftPopup = null;
      if (policy[coop] === "same-origin-allow-popups") {
        try {
          await page.waitFor("globalThis.ready", "fake HiPKI ready");
          const target = [...browser.sessions].find(([id, session]) => (
            !previousSessions.has(id) && session.url.startsWith(componentOrigin + "/popupForm")
          ));
          assert.ok(target, "the fake component popup is live");
          const [sessionId, session] = target;
          const popup = new Page(browser, sessionId, session.targetId);
          const popupName = await popup.eval("window.name");
          assert.match(popupName, /^iamreal-[a-f0-9]{32}$/);
          await opener.eval(`document.querySelector("#named").onclick = () => open("${componentOrigin}/named", "${popupName}"); true`);
          await opener.send("Page.bringToFront");
          await opener.click("#named");
          for (let i = 0; i < 100 && !attackerHits.includes("/named"); i++) await sleep(50);
          assert.ok(attackerHits.includes("/named"), "the other site opened its named tab");
          namedLookupLeftPopup = (await popup.eval("location.href")).startsWith(componentOrigin + "/popupForm");
          assert.equal(namedLookupLeftPopup, true);
          await page.send("Page.bringToFront");
        } finally {
          release();
          component.hold = null;
        }
      } else {
        release();
        component.hold = null;
      }
      const read = await page.waitFor("globalThis.readResult", "the result of reading from fake HiPKI");
      let signatureVerified = null;
      if (read.result) {
        assert.deepEqual(read.result, [[0x30, 0]]);
        await page.click("#sign");
        const signature = await page.waitFor("globalThis.signResult", "the result of signing with fake HiPKI");
        assert.ok(signature.result, JSON.stringify(signature));
        signatureVerified = await crypto.subtle.verify(
          "RSASSA-PKCS1-v1_5", keys.publicKey, new Uint8Array(signature.result), new TextEncoder().encode("A".repeat(31)),
        );
        assert.equal(signatureVerified, true);
      }

      const requests = component.requests.map(request => request.func);
      const isolated = policy[coop] === "same-origin" || Boolean(policy[dip]);
      assert.equal(assets.windowIsolated, isolated);
      assert.equal(assets.workerIsolated, isolated);
      assert.equal(assets.sharedWasmMemoryValue, isolated ? 17 : null);
      assert.equal(assets.font, "loaded");
      assert.equal(assets.index, body["/crl/index.jsonl"]);
      assert.equal(assets.crl, body["/crl/fixture.crl"]);
      assert.equal(assets.key, body["/proving-keys/fixture.key.gz"]);
      assert.equal(assets.noCorsGet, null);
      assert.equal(assets.noCorsBare, policy[coep] === "require-corp" ? null : "opaque");
      assert.equal(assets.noCorsCorp, "opaque");
      assert.deepEqual(noCorsCookies, policy[coep] === "credentialless" || policy[dip] ? [null, null] : ["lab=1", "lab=1"]);
      if (policy[coop] === "same-origin") {
        assert.equal(read.error, "component_unreachable");
        assert.deepEqual(requests, []);
      } else {
        assert.deepEqual(requests, ["GetUserCert", "MakeSignature"]);
      }
      console.log(JSON.stringify({
        name, ...assets, noCorsCookies, read: read.error ?? "ok", signatureVerified, requests,
        openerCut, foreignNavigationBlocked: true, namedLookupLeftPopup,
      }));
      for (const session of browser.sessions.values()) {
        if (session.type === "page" && [app.origin, componentOrigin].some(origin => session.url.startsWith(origin + "/"))) {
          await browser.send("Target.closeTarget", { targetId: session.targetId }).catch(() => undefined);
        }
      }
    }

    const labOrigins = [app.origin, data.origin, componentOrigin];
    for (const request of browser.requests) {
      const url = new URL(request.url);
      if (url.protocol !== "http:" && url.protocol !== "https:") continue;
      assert.ok(labOrigins.includes(url.origin), `unexpected network request: ${request.url}`);
      assert.notEqual(url.port, "61161");
    }
  }
} finally {
  await browser?.close();
  await component.stop();
  app.server.close();
  data.server.close();
}
