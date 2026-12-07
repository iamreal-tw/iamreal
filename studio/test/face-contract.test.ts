import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import contract from "../../design/face-contract.json" with { type: "json" };
import { encodePng } from "../../worker/test/face-pictures.ts";
import { readPng } from "../../worker/test/png.ts";
import { startWithBackEnd } from "./harness.ts";

test("listing, Studio guidelines, and the downloadable template agree with the face contract", async (t) => {
  const { studio, backEnd } = await startWithBackEnd();
  t.after(() => studio.close());
  assert.equal(await backEnd.faces.setCategory("animals", "動物", 1, []), "done");

  const { submission, contrastMinimumRatio, smallCard, thumbnailWidthPx } = contract;
  const { widthPx, heightPx, maxBytes, png } = submission;
  const svg = readFileSync(new URL("../../design/face-template/face-template.svg", import.meta.url), "utf8");
  assert.match(svg, new RegExp(`<svg [^>]*width="${widthPx}" height="${heightPx}"`));
  const guidelines = await studio.fetch("/guidelines");
  assert.equal(guidelines.status, 200);
  const page = await guidelines.text();
  assert.ok(page.includes(`寬 ${widthPx}、高 ${heightPx} 像素`));
  assert.ok(page.includes(`檔案最大 ${maxBytes / (1024 * 1024)} MB`));
  assert.ok(page.includes(`對比至少要 ${contrastMinimumRatio}:1`));

  const rgba = Uint8Array.from({ length: widthPx * 4 }, (_, i) => i % 4 === 3 ? png.opaqueAlpha : 24);
  const rows = Array.from({ length: heightPx }, () => rgba);
  const fields = { code: "face-test", name: "測試卡面", credit: "島民證明提供", creditUrl: "", designer: "official", series: null, ink: "light", shade: false, licence: "repository" };
  const picture = { width: widthPx, height: heightPx, colourType: png.colourTypes.RGBA, depth: png.bitDepth, interlace: png.interlaceMethod, rows };
  const list = (bytes: Uint8Array) => backEnd.faces.list(fields, ["animals"], bytes);

  assert.deepEqual(await list(new Uint8Array(maxBytes + 1)), { listed: false, why: "too_large" });
  assert.deepEqual(await list(encodePng({ ...picture, height: heightPx - 1, rows: rows.slice(1) })), { listed: false, why: "size" });
  assert.deepEqual(await list(encodePng({ ...picture, interlace: 1 })), { listed: false, why: "format" });
  assert.deepEqual(await list(encodePng({ ...picture, depth: 16 })), { listed: false, why: "format" });
  rgba[3] = png.opaqueAlpha - 1;
  assert.deepEqual(await list(encodePng(picture)), { listed: false, why: "transparent" });
  rgba[3] = png.opaqueAlpha;
  const listed = await list(encodePng(picture));
  assert.equal(listed.listed, true);
  if (!listed.listed) return;

  for (const [suffix, width, height] of [
    [String(thumbnailWidthPx), thumbnailWidthPx, Math.round(thumbnailWidthPx * heightPx / widthPx)],
    ["small", smallCard.widthPx, Math.round(smallCard.widthPx * smallCard.cropUnits.height / smallCard.cropUnits.width)],
  ] as const) {
    const image = await backEnd.fetch(`/face-img/${listed.face.sha256}.${suffix}.png`);
    assert.equal(image.status, 200);
    const pixels = readPng(new Uint8Array(await image.arrayBuffer()));
    assert.deepEqual([pixels.width, pixels.height], [width, height]);
  }
});
