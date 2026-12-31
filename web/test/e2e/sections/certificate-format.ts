import assert from "node:assert/strict";
import copy from "../../../src/certificate-format.json" with { type: "json" };
import { buildTbs, certificate, KEY_USAGE_ENCRYPTION } from "../../fixtures/certs.ts";
import { makeKey } from "../../fixtures/der-build.ts";
import type { Browser } from "../cdp.ts";
import { TEST_SITE_CONTENT_SECURITY_POLICY } from "../headers.ts";

const pagePath = "/proof?certificate-format";

export function allowedRequest(origin: string, url: string): boolean {
  if (url === origin + pagePath || url === origin + "/favicon.ico") return true;
  const assets = origin + "/proof/assets/";
  return url.startsWith(assets) && /^[A-Za-z0-9_.-]+\.(js|css|woff2)$/.test(url.slice(assets.length));
}

export async function checkCertificateFormat(browser: Browser, origin: string) {
  const key = await makeKey(2048);
  const signing = await certificate(buildTbs({ spki: key.spki }), key);
  const encryption = await certificate(buildTbs({ spki: key.spki, leadingExtensions: [KEY_USAGE_ENCRYPTION] }), key);
  const certs = [signing, encryption].map((der) => ({ certb64: Buffer.from(der).toString("base64") }));
  const reply = JSON.stringify({ ret_code: 0, slots: [{ token: { certs } }] });
  const tab = await browser.newPage();
  const unexpected: string[] = [];
  const off = browser.on((method, params) => {
    if (method !== "Network.requestWillBeSent") return;
    const { url, method: verb, hasPostData } = params.request;
    if (url.startsWith("chrome-extension:")) return;
    if (verb !== "GET" || hasPostData || !allowedRequest(origin, url)) unexpected.push(new URL(url).pathname);
  });
  try {
    // Intercept the popup before navigation. No connection to a local
    // component is possible, even when a reader is attached.
    await tab.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `(() => {
        const origin = "http://localhost:61161";
        const send = data => window.dispatchEvent(new MessageEvent("message", { origin, data }));
        window.open = url => {
          window.popupOrigin = new URL(url).origin;
          setTimeout(() => send(JSON.stringify({ func: "getTbs" })), 0);
          return {
            closed: false,
            close() { this.closed = true; },
            postMessage(body, target) {
              window.request = [body, target];
              setTimeout(() => send(${JSON.stringify(reply)}), 0);
            }
          };
        };
        Object.defineProperty(navigator, "clipboard", { value: { writeText: async text => { window.copied = text; } } });
      })()`,
    });
    await tab.goto(origin + pagePath);
    await tab.waitFor("!!document.querySelector('button')", "the format page", 10000);
    const document = browser.responses.find((r) => r.url === origin + pagePath);
    assert.equal(document?.headers["content-security-policy"], TEST_SITE_CONTENT_SECURITY_POLICY);
    const intro = await tab.text("main");
    for (const line of [copy.title, copy.intro, copy.local, copy.included, copy.hidden, copy.choice]) assert.ok(intro.includes(line));
    assert.equal(await tab.eval("window.popupOrigin"), undefined);
    await tab.clickButton(copy.read);
    const report = await tab.waitFor<string>("document.querySelector('pre')?.textContent", "both certificates", 10000);
    assert.equal(await tab.eval("window.popupOrigin"), "http://localhost:61161");
    assert.deepEqual(await tab.eval("window.request"), ['{"func":"GetUserCert"}', "http://localhost:61161"]);
    assert.equal(report.split("\n\n").length, 2);
    assert.match(report, /unknown_issuer issuer/);
    assert.match(report, /unsupported_format structure/);
    assert.match(report, /XX/);
    await tab.clickButton(copy.copy);
    await tab.waitFor("window.copied", "copied report", 10000);
    assert.equal(await tab.eval("window.copied"), report);
    assert.deepEqual(unexpected, []);
  } finally {
    off();
    await browser.send("Target.closeTarget", { targetId: tab.targetId });
  }
}
