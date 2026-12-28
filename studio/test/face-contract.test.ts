import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import contract from "../../design/face-contract.json" with { type: "json" };
import { REVIEW_TERMS_SHA256 } from "../../worker/src/studio-listing.ts";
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
  assert.ok(page.includes(`<td>${widthPx} × ${heightPx} 像素</td>`));
  assert.ok(page.includes(`<td>${contrastMinimumRatio}:1</td>`));
  const { maxSidePx, maxPixels } = contract.sourceImage;
  assert.ok(page.includes(`<td>任一邊最多 ${maxSidePx} 像素，總像素最多 ${maxPixels.toLocaleString("zh-TW")} 像素</td>`));

  const solid = (rgb: readonly number[]) => Uint8Array.from({ length: widthPx * 4 }, (_, i) => i % 4 === 3 ? png.opaqueAlpha : rgb[i % 4]!);
  const dark = solid([24, 24, 24]);
  const { x, y, width, height } = smallCard.cropUnits;
  const cropped = dark.slice();
  for (let px = Math.round(x * widthPx / contract.card.widthUnits); px < Math.round((x + width) * widthPx / contract.card.widthUnits); px++) {
    cropped.set([60, 15, 15], px * 4);
  }
  const top = Math.round(y * heightPx / contract.card.heightUnits);
  const bottom = Math.round((y + height) * heightPx / contract.card.heightUnits);
  const rows = Array.from({ length: heightPx }, (_, py) => py >= top && py < bottom ? cropped : dark);
  const fields = { code: "face-test", name: "測試卡面", credit: "島民證明", creditUrl: "", designer: "official", ink: "light", shade: false, licence: "repository" };
  const picture = { width: widthPx, height: heightPx, colourType: png.colourTypes.RGBA, depth: png.bitDepth, interlace: png.interlaceMethod, rows };
  const list = (bytes: Uint8Array) => backEnd.faces.list(fields, ["animals"], bytes);

  assert.deepEqual(await list(new Uint8Array(maxBytes + 1)), { listed: false, why: "too_large" });
  assert.deepEqual(await list(encodePng({ ...picture, height: heightPx - 1, rows: rows.slice(1) })), { listed: false, why: "size" });
  assert.deepEqual(await list(encodePng({ ...picture, interlace: 1 })), { listed: false, why: "format" });
  assert.deepEqual(await list(encodePng({ ...picture, depth: 16 })), { listed: false, why: "format" });
  dark[3] = png.opaqueAlpha - 1;
  assert.deepEqual(await list(encodePng(picture)), { listed: false, why: "transparent" });
  dark[3] = png.opaqueAlpha;
  const light = solid([235, 235, 235]);
  const faint = await list(encodePng({ ...picture, rows: Array.from({ length: heightPx }, () => light) }));
  assert.equal(faint.listed, false);
  if (faint.listed) return;
  assert.equal(faint.why, "contrast");
  assert.ok(faint.contrasts?.length);
  assert.ok(faint.contrasts.every(({ contrast }) => contrast < contrastMinimumRatio));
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
    if (suffix === "small") {
      for (const py of [2, height - 3]) for (const px of [2, width - 3]) {
        const at = (py * width + px) * 3;
        assert.deepEqual([...pixels.rgb.subarray(at, at + 3)], [60, 15, 15]);
      }
    }
  }

  // Simulate two historical codes sharing a PNG after warming the default crop.
  await backEnd.faces.sharePictures(true);
  const request = { id: "a".repeat(32), code: "bear", designer: "ds-7k2q9fm4", threads: "alice",
    name: "測試卡面", categories: ["animals"], ink: "light", shade: "none", picture: encodePng(picture),
    terms: REVIEW_TERMS_SHA256, crop: "0-0-150" };
  assert.deepEqual(await backEnd.faces.listForStudio({ ...request, crop: "366-126-100" }), { came: "refused", why: "crop" });
  assert.equal((await backEnd.faces.listForStudio(request)).came, "listed");
  assert.equal((await backEnd.faces.listForStudio({ ...request, crop: "1-0-150" })).came, "refused");
  const small = (suffix: string) => backEnd.fetch(`/face-img/${listed.face.sha256}.small${suffix}.png`);
  const centre = async (suffix: string) => {
    const response = await small(suffix);
    assert.equal(response.status, 200);
    const { rgb, width, height } = readPng(new Uint8Array(await response.arrayBuffer()));
    const offset = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 3;
    return [...rgb.slice(offset, offset + 3)];
  };
  const custom = "." + request.crop;
  assert.equal((await small(".1-0-150")).status, 404);
  assert.deepEqual(await centre(custom), [24, 24, 24]);
  for (const action of ["stop", "resume"] as const) {
    assert.equal(await backEnd.faces.changeOffering("bear", action), "done");
    assert.deepEqual(await centre(custom), [24, 24, 24]);
  }
  assert.equal(await backEnd.faces.ban("bear"), "done");
  assert.equal((await small(custom)).status, 404);
  assert.deepEqual(await centre(""), [60, 15, 15]);
  assert.equal(await backEnd.faces.unban("bear"), "done");
  assert.deepEqual(await centre(custom), [24, 24, 24]);

  const { linkPreview, card } = contract;
  const sampleY = linkPreview.verticalInsetPx + 26;
  const cardHeight = linkPreview.heightPx - 2 * linkPreview.verticalInsetPx;
  const cardWidth = cardHeight * card.widthUnits / card.heightUnits;
  const sampleX = Math.floor((linkPreview.widthPx - cardWidth) / 2) + 15;
  const sample = async (level: string): Promise<Buffer> => {
    const response = await studio.fetch(`/guidelines/${level}.png`);
    assert.equal(response.status, 200);
    const pixels = readPng(new Uint8Array(await response.arrayBuffer()));
    const at = (sampleY * pixels.width + sampleX) * 3;
    return pixels.rgb.subarray(at, at + 3);
  };
  const plain = await sample("none");
  const { colour, topEnds } = contract.shade.shape;
  const shadeRgb = Buffer.from(colour.slice(1), "hex");
  // This sample is near the top of the card, outside the radial gradient and clear of the words.
  for (const [level, preset] of Object.entries(contract.shade.levels)) {
    if (!("top" in preset)) continue;
    const shaded = await sample(level);
    const opacity = preset.top * (1 - (sampleY + 0.5 - linkPreview.verticalInsetPx) / cardHeight / topEnds);
    for (const [channel, value] of shaded.entries()) {
      const expected = plain[channel]! * (1 - opacity) + shadeRgb[channel]! * opacity;
      assert.ok(Math.abs(value - expected) <= 2, `${level}, channel ${channel}: ${value}, expected ${expected}`);
    }
  }
});
