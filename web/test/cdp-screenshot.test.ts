// Exercise the same command and diagnostic deadlines as the Chrome tests,
// with the transport withholding replies instead of waiting for a busy CI host.
import assert from "node:assert/strict";
import test from "node:test";
import { Browser, Page, bounded } from "./e2e/cdp.ts";

test("confirmation measurements and the next click wait for the new viewport and its paint", async () => {
  // Each emulation reply arrives one layout check before its effect.
  type Size = [number, number];
  const desktop: Size = [1280, 813];
  const paints: Size[] = [];
  let target = desktop;
  let pending = false;
  class Transport extends Browser {
    override async send(method: string, params: Record<string, unknown> = {}) {
      if (method === "Emulation.setDeviceMetricsOverride" || method === "Emulation.clearDeviceMetricsOverride") {
        target = method === "Emulation.setDeviceMetricsOverride" ? [Number(params.width), Number(params.height)] : desktop;
        pending = true;
        return {};
      }
      assert.equal(method, "Runtime.evaluate");
      const expression = String(params.expression);
      if (expression === "[innerWidth, innerHeight]") return { result: { value: desktop } };
      if (expression.includes("requestAnimationFrame")) {
        assert.equal(pending, false);
        paints.push(target);
        return { result: { value: true } };
      }
      const wasPending = pending;
      pending = false;
      const [w, h] = target;
      return { result: { value: !wasPending && expression.includes(`innerWidth === ${w} && innerHeight === ${h}`) } };
    }
  }
  const page = new Page(new Transport(), "tab", "target");
  await page.withViewportOverrides(async resize => {
    await resize(390, 844);
    assert.deepEqual(paints, [[390, 844]]);
  });
  assert.deepEqual(paints, [[390, 844], desktop]);
});

function fixture(missing: number, visible = true, result?: Error | string) {
  const commands: string[] = [];
  const limits: (number | undefined)[] = [];
  // A single white pixel.
  const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGP4DwABAQEAsTj2FAAAAABJRU5ErkJggg==", "base64");
  let scriptsDisabled = false;
  class Transport extends Browser {
    override async send(method: string, params: Record<string, unknown> = {}, _session?: string, ms?: number) {
      commands.push(method);
      if (method === "Page.getLayoutMetrics") return { cssContentSize: { height: 900 } };
      if (method === "Runtime.evaluate") {
        const expression = String(params.expression);
        if (expression.includes("scrollX")) return { result: { value: { width: 1440, height: 900, x: 0, y: 0 } } };
        if (expression.includes("activeElement")) return { result: { value: { ready: "complete" } } };
        assert.match(expression, /document\.visibilityState === "visible"/);
        assert.match(expression, /getBoundingClientRect\(\)\.width > 0/);
        assert.equal(expression.match(/requestAnimationFrame/g)?.length ?? 0, scriptsDisabled ? 0 : 2);
        assert.equal(ms, 2000);
        return { result: { value: visible } };
      }
      if (method === "Emulation.setScriptExecutionDisabled") {
        scriptsDisabled = Boolean(params.value);
        return {};
      }
      if (method === "Page.bringToFront") return {};
      assert.equal(method, "Page.captureScreenshot");
      limits.push(ms);
      if (missing-- > 0) return bounded<never>(new Promise(() => {}), method, 1);
      if (result instanceof Error) throw result;
      return { data: result ?? bytes.toString("base64") };
    }
  }
  return { page: new Page(new Transport(), "tab", "target"), commands, limits, bytes };
}

test("a lost screenshot reply gets one fresh capture after activating and checking the page", async t => {
  const warn = t.mock.method(console, "warn", () => {});
  const { page, commands, limits, bytes } = fixture(1);
  assert.deepEqual(await page.fullPagePng("contrast.png"), bytes);
  assert.deepEqual(limits, [3000, 3000]);
  assert.deepEqual(commands.slice(-3), ["Page.bringToFront", "Runtime.evaluate", "Page.captureScreenshot"]);
  assert.match(warn.mock.calls[0]!.arguments.join(" "), /contrast\.png/);
});

test("a second lost reply fails the screenshot and an unrecovered page gets no retry", async t => {
  t.mock.method(console, "warn", () => {});
  const lost = fixture(2);
  await assert.rejects(lost.page.fullPagePng("contrast.png"), /Page.captureScreenshot/);
  assert.deepEqual(lost.limits, [3000, 3000]);
  const hidden = fixture(1, false);
  await assert.rejects(hidden.page.fullPagePng("contrast.png"), /contrast\.png/);
  assert.deepEqual(hidden.limits, [3000]);
});

test("a protocol error or an empty screenshot fails immediately", async () => {
  const refused = fixture(0, true, new Error("capture refused"));
  await assert.rejects(refused.page.fullPagePng("contrast.png"), /capture refused/);
  assert.deepEqual(refused.limits, [3000]);
  const empty = fixture(0, true, "");
  await assert.rejects(empty.page.fullPagePng("contrast.png"), /invalid screenshot/);
  assert.deepEqual(empty.limits, [3000]);
});

test("retrying a no-script screenshot checks layout without waiting for script callbacks", async t => {
  t.mock.method(console, "warn", () => {});
  const { page, limits, bytes } = fixture(1);
  await page.send("Emulation.setScriptExecutionDisabled", { value: true });
  assert.deepEqual(await page.fullPagePng("noscript.png"), bytes);
  assert.deepEqual(limits, [3000, 3000]);
});
