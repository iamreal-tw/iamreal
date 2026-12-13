// The site's shared preview (#1533). Like favicon.ts, this is run by hand,
// never during a deploy. See design/screens/README.md for the two commands.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import contract from "../../design/face-contract.json" with { type: "json" };
import { LOGO, OG_IMAGE_ALT } from "../src/pages/layout.ts";
import { CARD_NAME, pictureFrame } from "../src/pages/proof-card.ts";
import { readPng } from "../src/png-read.ts";
import { FONT_STYLE_FILE, OG_IMAGE_SOURCE } from "./site-files.ts";

const design = fileURLToPath(new URL("../../design/", import.meta.url));
const { widthPx, heightPx } = contract.linkPreview;
const embed = (file: string) => readFileSync(join(design, file)).toString("base64");

// Match the detail shown beside comments on the left and the whole
// thumbnail from the end of the home page on the right.
const { card, smallCard: { cropUnits: crop } } = contract;

export function previewPage(): string {
  const first = "在 Threads 上";
  const second = "證明你是台灣人";
  const host = "iamreal.tw";
  assert.equal(OG_IMAGE_ALT, `${CARD_NAME}：${first}${second}。${host}`);
  const styles = readFileSync(new URL("../site/pages.css", import.meta.url), "utf8");
  const fontImport = `@import url("/${FONT_STYLE_FILE}");`;
  assert.ok(styles.includes(fontImport), "replace the web font import with the local typeface");
  const css = styles.replace(
    fontImport,
    `@font-face {font-family:"GenRyuMin2 TW"; font-weight:700; src:url(data:font/otf;base64,${embed("fonts/GenRyuMin2TW-B.otf")}) format("opentype")}`,
  );
  return `<!doctype html>
<html lang="zh-Hant-TW"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">
<style>
${css}
body {margin:0}
.preview {position:relative; width:${widthPx}px; height:${heightPx}px; overflow:hidden;
  font-family:var(--font-display); font-weight:700; line-height:1; white-space:nowrap}
.brand {position:absolute; top:133px; left:50%; transform:translateX(-50%); display:flex; align-items:center; font-size:54px}
.brand .logo {display:block; flex:none; width:64px; height:64px; margin-right:18px}
.host {border-left:2px solid #B9BFC4; margin-left:24px; padding:0 0 2px 24px; font-size:43px; color:var(--mute)}
.words {position:absolute; width:100%; text-align:center; top:260px; font-size:84px; line-height:1.34; letter-spacing:-.01em}
.proof-card {position:absolute; left:946px; top:152px; width:350px; rotate:-9deg}
.proof-card:first-child {left:-98px; top:259px; rotate:8deg}
.proof-card:first-child .face {
  width:${100 * card.widthUnits / crop.width}%; height:${100 * card.heightUnits / crop.height}%;
  left:-${100 * crop.x / crop.width}%; top:-${100 * crop.y / crop.height}%;
}
</style>
<body><div class="preview">
${pictureFrame("data:image/png;base64," + embed("faces/lily.png"), "dark")}
<div class="brand">${LOGO}${CARD_NAME}<span class="host">${host}</span></div>
<div class="words">${first}<br>${second}</div>
${pictureFrame("data:image/png;base64," + embed("faces/p-turtle.png"), "light")}
</div></body></html>`;
}

// Render at twice the final size to preserve the strokes of the typeface.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = mkdtempSync(join(tmpdir(), "og-image-"));
  try {
    const source = join(dir, "preview.html");
    const shot = join(dir, "preview.png");
    writeFileSync(source, previewPage());
    const chrome = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    execFileSync(chrome, [
      "--headless", "--disable-background-networking", "--disable-gpu", "--hide-scrollbars", "--no-first-run",
      `--user-data-dir=${join(dir, "profile")}`, "--virtual-time-budget=2000", "--run-all-compositor-stages-before-draw",
      `--window-size=${widthPx},${heightPx}`, "--force-device-scale-factor=2", `--screenshot=${shot}`, pathToFileURL(source).href,
    ], { timeout: 30000 });
    const png = execFileSync("magick", [shot, "-filter", "Lanczos", "-resize", `${widthPx}x`, "-strip", "-define", "png:compression-level=9", "PNG24:-"]);
    await readPng(png, widthPx, heightPx);
    writeFileSync(OG_IMAGE_SOURCE, png);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
