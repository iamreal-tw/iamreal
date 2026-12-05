// The screenshots (design/screens/, test/screens.ts).

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Page } from "../cdp.ts";
import { out, check } from "./run.ts";
import { page } from "./browser.ts";

const screens = join(out, "screens");
mkdirSync(screens);
/** The whole page, as tall as it is. */
export async function screenshot(name: string, p: Page = page): Promise<void> {
  // No scroll bar: the page as wide as the window (design/screens/: 1280px on a desktop). The mouse off every button.
  await p.send("Emulation.setScrollbarsHidden", { hidden: true });
  await p.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
  const m = await p.send("Page.getLayoutMetrics");
  const h = Math.ceil(m.cssContentSize?.height ?? m.contentSize.height);
  const w = Math.ceil(m.cssLayoutViewport?.clientWidth ?? 1100);
  const { data } = await p.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: w, height: h, scale: 1 } });
  writeFileSync(join(screens, `${name}.png`), Buffer.from(data, "base64"));
}

/**
 * Step 5 as it is, and at a phone's width: there the line of the privacy statement is above the main button, and the
 * button at most one screen down.
 */
export async function screenshotConfirm(name: string): Promise<void> {
  await screenshot(name);
  const height = 844;
  await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height, deviceScaleFactor: 1, mobile: true });
  try {
    const at = await page.eval<{ line: number; top: number; bottom: number }>(`(() => {
      const line = document.querySelector("[data-agree]").getBoundingClientRect();
      const main = [...document.querySelectorAll('[data-step="confirm"] .actions button')].pop().getBoundingClientRect();
      return { line: line.bottom + scrollY, top: main.top + scrollY, bottom: main.bottom + scrollY };
    })()`);
    check(at.line <= at.top && at.bottom <= 2 * height, `${name}, on a phone: the line of the privacy statement, then the main button, at most one screen down ${JSON.stringify(at)}`);
    await screenshot(`${name}-phone`);
  } finally {
    await page.send("Emulation.clearDeviceMetricsOverride");
  }
}
