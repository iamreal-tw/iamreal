import assert from "node:assert/strict";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { STUDIO_DESKTOP_WIDTHS, expectedScreens } from "../../../../web/test/screen-list.ts";

export const out = process.env.TRIAL;
export const screens = join(out, "screens");
export const { ORIGIN, files, baseline, executablePath } = JSON.parse(readFileSync(join(out, "../fixture.json"), "utf8"));
export async function launch() {
  const { Browser, CHROME } = await import(join(baseline, "e2e/cdp.ts"));
  assert.equal(CHROME, executablePath);
  return Browser.launch({ dir: out, args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });
}

// The measured interaction starts after both tools have loaded the same six rows.
export function startTiming() {
  const start = performance.now();
  return () => writeFileSync(join(out, "interaction-ms"), String(Math.round(performance.now() - start)));
}

export const widths = STUDIO_DESKTOP_WIDTHS;
assert.deepEqual(widths, [1024, 1440, 1920]);
export const file = w => "studio-upload-selection-" + w + ".png";
export const confirm = ".upload-queue > li:nth-child(2) [data-confirm-conversion]";
export const checked = ".upload-queue > li:nth-child(2) input:checked";
export const ready = () => JSON.stringify([...document.querySelectorAll(".upload-queue > li")].map(row => row.dataset.phase))
  === '["ready","conversion","invalid","invalid","invalid","conversion"]';
export const images = () => [...document.images].every(img => !img.getClientRects().length || img.naturalWidth > 0);
export const layout = `document.documentElement.scrollWidth === document.documentElement.clientWidth &&
  [...document.querySelectorAll(".upload-queue > li")].every(row => row.scrollWidth <= row.clientWidth)`;
export const ring = `(() => {
  const s = getComputedStyle(document.activeElement);
  return s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0 && s.outlineColor !== "rgba(0, 0, 0, 0)";
})()`;
export const dimensions = `({ width: innerWidth, height: innerHeight, x: scrollX, y: scrollY,
  full: Math.max(innerHeight, document.documentElement.scrollHeight),
  font: getComputedStyle(document.body).font, fonts: [...document.fonts].filter(f => f.status === "loaded").map(f => f.family).sort() })`;

export function verifyPng(w, before, after) {
  assert.equal(before.width, w);
  assert.equal(before.height, 900);
  assert.deepEqual(after, before);
  const bytes = readFileSync(join(screens, file(w)));
  assert.equal(bytes.toString("hex", 0, 8), "89504e470d0a1a0a");
  assert.equal(bytes.toString("ascii", bytes.length - 8, bytes.length - 4), "IEND");
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [w, before.full]);
  writeFileSync(join(out, w + ".json"), JSON.stringify(before));
}

export function inventory() {
  const expected = expectedScreens("studio").filter(f => f.startsWith("studio-upload-selection-")).sort();
  assert.deepEqual(expected, widths.map(file).sort());
  assert.deepEqual(readdirSync(screens).sort(), expected);
}
