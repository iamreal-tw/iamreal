// Run from the repository root with node --experimental-strip-types.
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const { Browser } = await import(pathToFileURL(resolve("web/test/e2e/cdp.ts")).href);
const policies = {
  baseline: { "Cross-Origin-Opener-Policy": "same-origin-allow-popups" },
  embedderOnly: {
    "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
    "Cross-Origin-Embedder-Policy": "require-corp",
  },
  requireCorp: {
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Embedder-Policy": "require-corp",
  },
  credentialless: {
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Embedder-Policy": "credentialless",
  },
  documentIsolation: {
    "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
    "Document-Isolation-Policy": "isolate-and-credentialless",
  },
};

async function serve(handler) {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

const thirdParty = await serve((req, res) => {
  if (req.url === "/popup") {
    res.writeHead(200, { "Content-Type": "text/html" }).end(
      `<script>if (opener) opener.postMessage("component-ready", "*")</script>`,
    );
    return;
  }
  if (req.url === "/cors") {
    res.writeHead(200, { "Access-Control-Allow-Origin": "*" }).end("crl");
    return;
  }
  const headers = { "Content-Type": "application/javascript" };
  if (req.url === "/corp.js") headers["Cross-Origin-Resource-Policy"] = "cross-origin";
  res.writeHead(200, headers).end(`globalThis.resourceCookie = ${JSON.stringify(req.headers.cookie ?? null)}`);
});

const pageHost = await serve((req, res) => {
  const [, name, file] = req.url.split("/");
  const headers = policies[name] ?? {};
  if (file === "worker.js") {
    res.writeHead(200, { ...headers, "Content-Type": "text/javascript" }).end(
      `onmessage = ({data}) => {
        if (typeof SharedArrayBuffer === "function" && data instanceof SharedArrayBuffer) Atomics.store(new Int32Array(data), 0, 1);
        postMessage({isolated: crossOriginIsolated, sab: typeof SharedArrayBuffer});
      }`,
    );
    return;
  }
  res.writeHead(200, {
    ...headers,
    "Content-Type": "text/html",
    "Set-Cookie": "lab=1; SameSite=Lax",
  }).end(`<!doctype html><button>Open component</button><script>
    const crossOrigin = ${JSON.stringify(thirdParty.origin)};
    let popup;
    let popupMessage = false;
    addEventListener("message", (e) => {
      if (e.origin === crossOrigin && e.source === popup && e.data === "component-ready") popupMessage = true;
    });
    document.querySelector("button").onclick = () => { popup = open(crossOrigin + "/popup"); };
    async function loadScript(path) {
      return new Promise(resolve => {
        const script = document.createElement("script");
        script.src = crossOrigin + path;
        script.onload = () => resolve({loaded: true, cookie: resourceCookie});
        script.onerror = () => resolve({loaded: false});
        document.head.append(script);
      });
    }
    async function report() {
      const worker = new Worker("./worker.js", { type: "module" });
      const sab = typeof SharedArrayBuffer === "function" ? new SharedArrayBuffer(4) : undefined;
      const workerResult = await new Promise(resolve => {
        worker.onmessage = e => resolve(e.data);
        worker.onerror = () => resolve({error: true});
        worker.postMessage(sab ?? null);
      });
      worker.terminate();
      const cors = await fetch(crossOrigin + "/cors", {mode: "cors", credentials: "omit"}).then(r => r.text()).catch(() => null);
      const noCors = await loadScript("/bare.js");
      const corp = await loadScript("/corp.js");
      const result = {isolated: crossOriginIsolated, sab: typeof SharedArrayBuffer, worker: workerResult,
        shared: sab ? Atomics.load(new Int32Array(sab), 0) : null, cors, noCors, corp,
        popupMessage, popupClosed: popup?.closed ?? null};
      popup?.close();
      return result;
    }
    </script>`);
});

const browser = await Browser.launch({
  dir: tmpdir(),
  args: [
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    "--disable-background-networking",
    "--no-proxy-server",
  ],
});
try {
  console.log(JSON.stringify(await browser.send("Browser.getVersion")));
  for (const name of Object.keys(policies)) {
    const page = await browser.newPage();
    await page.goto(`${pageHost.origin}/${name}/`);
    await page.click("button");
    await page.waitFor("popupMessage || popup?.closed", "the synthetic component to open");
    console.log(JSON.stringify({name, ...(await page.eval("report()"))}));
    await browser.send("Target.closeTarget", {targetId: page.targetId});
  }
} finally {
  await browser.close();
  pageHost.server.close();
  thirdParty.server.close();
}
