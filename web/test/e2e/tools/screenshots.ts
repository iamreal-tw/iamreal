// The screenshots (design/screens/, test/screens.ts).

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "../cdp.ts";
import { out, check } from "./run.ts";
import { page } from "./browser.ts";

const screens = join(out, "screens");
mkdirSync(screens);
/** The whole page, as tall as it is. */
export async function screenshot(name: string, p: Page = page): Promise<void> {
  // No scroll bar: the page as wide as the window (design/screens/: 1280px on a desktop). The mouse off every button.
  const pngStart13 = performance.timeOrigin + performance.now();
  await p.send("Emulation.setScrollbarsHidden", { hidden: true });
  await p.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
  const file = `${name}.png`;
  writeFileSync(join(screens, file), await p.fullPagePng(file));
  console.log("SCREEN_MS", "web", file, pngStart13, performance.timeOrigin + performance.now());
}

/**
 * Step 5 as it is, and at a phone's width: there the line of the privacy statement is above the main button, and the
 * button at most one screen down.
 */
export async function screenshotConfirm(name: string): Promise<void> {
  await page.withViewportOverrides(async resize => {
    await screenshot(name);
    const height = 844;
    await resize(390, height);
    const at = await page.eval<{ line: number; top: number; bottom: number }>(`(() => {
      const line = document.querySelector("[data-agree]").getBoundingClientRect();
      const main = [...document.querySelectorAll('[data-step="confirm"] .actions button')].pop().getBoundingClientRect();
      return { line: line.bottom + scrollY, top: main.top + scrollY, bottom: main.bottom + scrollY };
    })()`);
    check(at.line <= at.top && at.bottom <= 2 * height, `${name}, on a phone: the line of the privacy statement, then the main button, at most one screen down ${JSON.stringify(at)}`);
    await screenshot(`${name}-phone`);
  });
}
