// The screenshots (design/screens/, test/screens.ts).

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "../cdp.ts";
import { out, check } from "./run.ts";
import { page } from "./browser.ts";

const screens = join(out, "screens");
mkdirSync(screens);
/**
 * With IAMREAL_SCREENS_PHONE=1, each screen is also taken at a phone's width, as `<name>-390.png`: to compare a
 * change's screens before and after it on a phone too (not in design/screens/, and not in CI).
 */
const ALSO_PHONE = process.env.IAMREAL_SCREENS_PHONE === "1";
/** A screen is being taken at another width (screenshotConfirm): no second one at a phone's width inside it. */
let resized = false;

/** The whole page, as tall as it is. */
export async function screenshot(name: string, p: Page = page): Promise<void> {
  // No scroll bar: the page as wide as the window (design/screens/: 1280px on a desktop). The mouse off every button.
  await p.send("Emulation.setScrollbarsHidden", { hidden: true });
  await p.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
  const file = `${name}.png`;
  writeFileSync(join(screens, file), await p.fullPagePng(file));
  if (!ALSO_PHONE || resized) return;
  resized = true;
  try {
    await p.withViewportOverrides(async (resize) => {
      await resize(390, 844);
      writeFileSync(join(screens, `${name}-390.png`), await p.fullPagePng(`${name}-390.png`));
    });
  } finally {
    resized = false;
  }
}

/**
 * Step 5 as it is, and at a phone's width: there the line of the privacy statement is above the main button, and the
 * button at most one screen down.
 */
export async function screenshotConfirm(name: string): Promise<void> {
  resized = true;
  try {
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
  } finally {
    resized = false;
  }
}
