// Included in /editor.js. The Worker ships this source as text and never
// reads a source image. The local bytes are only decoded after preflight.
import contract from "../../design/face-contract.json" with { type: "json" };

const { sourceImage, submission } = contract;
export const CROP_INSET = 0.1;

/** The types a source image may have, as a file field's `accept` takes them. */
export const SOURCE_IMAGE_TYPES = Object.values(sourceImage.formats).join(",");

// See design/copy/studio.md, "瀏覽器轉檔".
export const SOURCE_IMAGE_COPY = {
  note: `PNG、JPEG 或 WebP，原檔最大 ${sourceImage.maxBytes / 1048576} MiB。圖檔不含卡上的字和 logo，也不切圓角。建議創作尺寸為 ${submission.widthPx}×${submission.heightPx} 像素。圖轉正後至少要有 ${sourceImage.minWidthPx}×${sourceImage.minHeightPx} 像素。長寬比不同時，可以調整取景。`,
  unsupported: "這個瀏覽器無法轉檔。請依下方規格上傳 PNG。",
  processing: "正在檢查圖檔。",
  converted: "已轉成投稿規格。轉換前為 {before} 像素，轉換後為 {after} 像素。",
  upload: "確認上傳",
  replace: "確認換圖",
  cancel: "取消",
  type: "請選擇 PNG、JPEG 或 WebP 圖檔。",
  bytes: `原檔超過 ${sourceImage.maxBytes / 1048576} MiB，請縮小檔案後再試。`,
  dimensions: `圖的尺寸是 {size} 像素。請選擇寬度至少 ${sourceImage.minWidthPx} 像素、高度至少 ${sourceImage.minHeightPx} 像素的圖。`,
  side: `圖的尺寸是 {size} 像素。任一邊最多 ${sourceImage.maxSidePx} 像素，請縮小後再上傳。`,
  pixels: `圖的尺寸是 {size} 像素，共 {pixels} 像素，超過上限 ${sourceImage.maxPixels.toLocaleString("zh-TW")} 像素。請縮小後再上傳。`,
  multiple: "圖檔含有動畫或多個畫面，請匯出成單張靜態圖。",
  transparent: "圖上有透明的地方。卡面要鋪滿整張卡，請填滿之後再輸出。",
  cmyk: "無法確認這張四通道 JPEG 的顏色。請先將圖檔轉成 sRGB 再上傳。",
  output: `轉換後的圖檔超過 ${submission.maxBytes / 1048576} MiB，請調整原圖後再試。`,
  pngBytes: `圖檔超過 ${submission.maxBytes / 1048576} MiB，請縮小檔案之後再上傳。`,
  damaged: "無法讀取這個圖檔，檔案可能已經損壞，請重新輸出。",
  alphaDepth: "這張 16 位元 PNG 有透明度通道。請匯出為 8 位元 PNG 後再試。",
} as const;

// The profile fingerprints below come from macOS ColorSync and the profiles
// published at https://registry.color.org/rgb-registry/srgbprofiles.
export function sourceImageScript(words: Record<keyof typeof SOURCE_IMAGE_COPY, string>): string {
  return String.raw`
const sourceImage = ${JSON.stringify(sourceImage)};
const submission = ${JSON.stringify(submission)};
const imageWords = ${JSON.stringify(words)};

class SourceImageError extends Error {}

const imageSize = (width, height) => width + "×" + height;
function checkSourceBudget(width, height) {
  if (!width || !height) throw new SourceImageError(imageWords.damaged);
  const size = imageSize(width, height);
  if (width > sourceImage.maxSidePx || height > sourceImage.maxSidePx) {
    throw new SourceImageError(imageWords.side.replace("{size}", size));
  }
  const pixels = width * height;
  if (pixels > sourceImage.maxPixels) {
    throw new SourceImageError(imageWords.pixels.replace("{size}", size).replace("{pixels}", pixels.toLocaleString("zh-TW")));
  }
}

function fourCC(view, offset) {
  return String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1),
    view.getUint8(offset + 2), view.getUint8(offset + 3));
}

// TIFF IFD0 contains orientation. Keep reads inside the metadata segment.
function exifOrientation(view) {
  if (view.byteLength >= 6 && fourCC(view, 0) === "Exif" && view.getUint16(4) === 0) {
    view = new DataView(view.buffer, view.byteOffset + 6, view.byteLength - 6);
  }
  const order = view.getUint16(0);
  const little = order === 0x4949;
  if ((!little && order !== 0x4d4d) || view.getUint16(2, little) !== 42) throw new SourceImageError(imageWords.damaged);
  const ifd = view.getUint32(4, little);
  const entries = view.getUint16(ifd, little);
  if (ifd < 8 || ifd + 2 + 12 * entries > view.byteLength) throw new SourceImageError(imageWords.damaged);
  for (let index = 0; index < entries; index++) {
    const at = ifd + 2 + 12 * index;
    if (view.getUint16(at, little) !== 0x0112) continue;
    const orientation = view.getUint16(at + 8, little);
    if (view.getUint16(at + 2, little) !== 3 || view.getUint32(at + 4, little) !== 1 ||
        orientation < 1 || orientation > 8) throw new SourceImageError(imageWords.damaged);
    return orientation;
  }
  return 1;
}

const segment = (view, at, size) => new DataView(view.buffer, view.byteOffset + at, size);

function pngHeader(view) {
  if (view.getUint32(8) !== 13 || fourCC(view, 12) !== "IHDR") throw new SourceImageError(imageWords.damaged);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  const depth = view.getUint8(24);
  const colour = view.getUint8(25);
  let validPng = depth === submission.png.bitDepth &&
    Object.values(submission.png.colourTypes).includes(colour) &&
    view.getUint16(26) === 0 &&
    view.getUint8(28) === submission.png.interlaceMethod;
  let orientation = 1;
  let exif;
  let srgb = false;
  let otherColour = false;
  let profile;
  let unmarkedColour = false;
  let alpha = colour !== submission.png.colourTypes.RGB;
  const highPrecisionAlpha = depth === 16 && (colour === 4 || colour === submission.png.colourTypes.RGBA);
  for (let at = 33; at + 12 <= view.byteLength;) {
    const size = view.getUint32(at);
    const name = fourCC(view, at + 4);
    const data = at + 8;
    const end = data + size + 4;
    if (end > view.byteLength) break;
    if (name === "acTL" || name === "fcTL" || name === "fdAT") throw new SourceImageError(imageWords.multiple);
    if (name === "IHDR") throw new SourceImageError(imageWords.damaged);
    if (name === "eXIf") {
      if (exif) throw new SourceImageError(imageWords.damaged);
      exif = { start: at, end };
      orientation = exifOrientation(segment(view, data, size));
    }
    if (name === "sRGB") srgb = true;
    if (name === "iCCP") {
      if (profile) throw new SourceImageError(imageWords.damaged);
      profile = new Uint8Array(view.buffer, data, size);
    }
    if (name === "cICP") {
      // BT.709 primaries, sRGB transfer, RGB matrix, full range (PNG Third Edition, cICP).
      if (size === 4 && view.getUint32(data) === 0x010d0001) srgb = true;
      else otherColour = true;
    }
    if (name === "gAMA") unmarkedColour ||= size !== 4 || view.getUint32(data) !== 45455;
    if (name === "cHRM") {
      // PNG's canonical sRGB chromaticities, scaled by 100,000.
      const srgbChromaticities = [31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000];
      unmarkedColour ||= size !== 32 || srgbChromaticities.some((value, index) => view.getUint32(data + index * 4) !== value);
    }
    if (name === "tRNS") {
      alpha = true;
      validPng = false;
    }
    if (name === "IEND" && size === 0) {
      if (end !== view.byteLength) throw new SourceImageError(imageWords.damaged);
      return { width, height, orientation, exif, validPng, alpha, highPrecisionAlpha, profile, srgb: !otherColour && (!unmarkedColour || srgb) };
    }
    at = end;
  }
  throw new SourceImageError(imageWords.damaged);
}

function jpegHeader(view) {
  const bytes = new Uint8Array(view.buffer);
  let orientation = 1;
  let exif;
  let width;
  let height;
  let inScan = false;
  for (let at = 2; at < bytes.length;) {
    const markerAt = inScan ? bytes.indexOf(0xff, at) : at;
    if (markerAt < 0 || bytes[markerAt] !== 0xff) break;
    at = markerAt + 1;
    while (bytes[at] === 0xff) at++;
    const marker = bytes[at++];
    if (inScan && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7))) continue;
    if (marker === 0xd9) {
      while (bytes[at] === 0 || (bytes[at] === 0xff && bytes[at + 1] !== 0xd8)) at++;
      if (bytes[at] === 0xff && bytes[at + 1] === 0xd8) throw new SourceImageError(imageWords.multiple);
      if (at !== bytes.length) throw new SourceImageError(imageWords.damaged);
      if (width && height) return { width, height, orientation, exif };
      break;
    }
    if (!marker || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) break;
    const size = view.getUint16(at);
    const data = at + 2;
    at += size;
    if (size < 2 || at > bytes.length) break;
    if (marker === 0xe1 && size >= 8 && fourCC(view, data) === "Exif" && view.getUint16(data + 4) === 0) {
      if (exif) throw new SourceImageError(imageWords.damaged);
      exif = { start: markerAt, end: at };
      orientation = exifOrientation(segment(view, data, size - 2));
    }
    if (marker === 0xe2 && size >= 6 && fourCC(view, data) === "MPF\x00") throw new SourceImageError(imageWords.multiple);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (width !== undefined) throw new SourceImageError(imageWords.multiple);
      if (size < 8) break;
      if (view.getUint8(data + 5) === 4) throw new SourceImageError(imageWords.cmyk);
      height = view.getUint16(data + 1);
      width = view.getUint16(data + 3);
    }
    inScan = marker === 0xda;
  }
  throw new SourceImageError(imageWords.damaged);
}

function webpHeader(view) {
  const length = view.getUint32(4, true) + 8;
  if (length !== view.byteLength) throw new SourceImageError(imageWords.damaged);
  let orientation = 1;
  let exif;
  let extended;
  let frame;
  let at = 12;
  while (at + 8 <= length) {
    const name = fourCC(view, at);
    const size = view.getUint32(at + 4, true);
    const start = at + 8;
    at = start + size + (size % 2);
    if (at > length) throw new SourceImageError(imageWords.damaged);
    const data = segment(view, start, size);
    if (name === "ANIM" || name === "ANMF") throw new SourceImageError(imageWords.multiple);
    if (name === "VP8X") {
      if (extended || size !== 10) throw new SourceImageError(imageWords.damaged);
      if (data.getUint8(0) & 2) throw new SourceImageError(imageWords.multiple);
      extended = { width: 1 + (data.getUint32(3, true) >>> 8), height: 1 + (data.getUint32(6, true) >>> 8), flagsAt: start };
    }
    if (name === "EXIF") {
      if (!extended || exif) throw new SourceImageError(imageWords.damaged);
      exif = { start: start - 8, end: at, flagsAt: extended.flagsAt };
      orientation = exifOrientation(data);
    }
    if (name === "VP8 " || name === "VP8L") {
      if (frame) throw new SourceImageError(imageWords.multiple);
      if (name === "VP8L") {
        if (data.getUint8(0) !== 0x2f) throw new SourceImageError(imageWords.damaged);
        const packed = data.getUint32(1, true);
        frame = { width: (packed & 0x3fff) + 1, height: ((packed >>> 14) & 0x3fff) + 1 };
      } else {
        if (data.getUint8(3) !== 0x9d || data.getUint16(4) !== 0x012a) throw new SourceImageError(imageWords.damaged);
        frame = { width: data.getUint16(6, true) & 0x3fff, height: data.getUint16(8, true) & 0x3fff };
      }
    }
  }
  if (at !== length || !frame ||
      (extended && (extended.width !== frame.width || extended.height !== frame.height))) throw new SourceImageError(imageWords.damaged);
  return { ...frame, orientation, exif };
}

function imageHeader(buffer) {
  const view = new DataView(buffer);
  try {
    if (view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a) {
      return { format: "png", ...pngHeader(view) };
    }
    if (view.getUint16(0) === 0xffd8) return { format: "jpeg", ...jpegHeader(view) };
    if (fourCC(view, 0) === "RIFF" && fourCC(view, 8) === "WEBP") return { format: "webp", ...webpHeader(view) };
  } catch (error) {
    if (error instanceof RangeError) throw new SourceImageError(imageWords.damaged);
    throw error;
  }
  throw new SourceImageError(imageWords.type);
}

// A profile's name is arbitrary; compare the complete decompressed bytes.
const srgbProfileHashes = new Set([
  "2b3aa1645779a9e634744faf9b01e9102b0c9b88fd6deced7934df86b949af7e",
  "384b832de3412066743b52a75ee906b6fb9fb8d9e09e936fc2c43223815c6e0a",
  "83174717332326ddc198d9df188a4daec27b8979ba152cebbfc470c793d0bb11",
  "f54b145a18e4b12112750e672f1c79cac9347dc8403da3955e7f74a352816a21",
]);

async function isSrgbProfile(profile) {
  if (typeof DecompressionStream !== "function" || !globalThis.crypto?.subtle) return false;
  const limit = 65536;
  if (profile.length > limit) return false;
  const nameEnd = profile.indexOf(0);
  if (nameEnd < 1 || nameEnd > 79 || profile[nameEnd + 1] !== 0) return false;
  const reader = new Blob([profile.subarray(nameEnd + 2)]).stream()
    .pipeThrough(new DecompressionStream("deflate")).getReader();
  const bytes = new Uint8Array(limit);
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (length + value.length > limit) return false;
      bytes.set(value, length);
      length += value.length;
    }
    const digest = await crypto.subtle.digest("SHA-256", bytes.subarray(0, length));
    const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    return srgbProfileHashes.has(hash);
  } catch {
    return false;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function imageCanvas(options) {
  const canvas = document.createElement("canvas");
  return canvas.getContext("2d", { colorSpace: "srgb", ...options });
}

function canConvertPicture() {
  if (typeof createImageBitmap !== "function" || typeof Blob.prototype.arrayBuffer !== "function" ||
      typeof HTMLCanvasElement.prototype.toBlob !== "function" || typeof HTMLImageElement.prototype.decode !== "function" ||
      typeof URL.createObjectURL !== "function") return false;
  return imageCanvas()?.getContextAttributes?.().colorSpace === "srgb";
}

// Inspect alpha at full resolution: shrinking first could round an isolated
// transparent pixel away. A strip keeps the readback allocation bounded.
function requireOpaque(bitmap) {
  const strip = imageCanvas({ willReadFrequently: true });
  strip.canvas.width = bitmap.width;
  strip.canvas.height = 64;
  try {
    for (let top = 0; top < bitmap.height; top += strip.canvas.height) {
      const rows = Math.min(bitmap.height - top, strip.canvas.height);
      strip.clearRect(0, 0, bitmap.width, rows);
      strip.drawImage(bitmap, 0, top, bitmap.width, rows, 0, 0, bitmap.width, rows);
      const { data } = strip.getImageData(0, 0, bitmap.width, rows);
      for (let alpha = 3; alpha < data.length; alpha += 4) {
        if (data[alpha] !== submission.png.opaqueAlpha) throw new SourceImageError(imageWords.transparent);
      }
    }
  } finally {
    strip.canvas.width = strip.canvas.height = 0;
  }
}

// Decode the unrotated pixels. Removing just EXIF keeps the ICC profile
// and avoids both automatic double rotation and browser-specific EXIF support.
function unrotatedPicture(file, buffer, format, exif) {
  if (format !== "webp") return new Blob([file.slice(0, exif.start), file.slice(exif.end)], { type: file.type });
  const header = buffer.slice(0, exif.flagsAt + 1);
  new DataView(header).setUint32(4, file.size - (exif.end - exif.start) - 8, true);
  new Uint8Array(header)[exif.flagsAt] &= ~8;
  return new Blob([header, file.slice(header.byteLength, exif.start), file.slice(exif.end)], { type: file.type });
}

function drawUpright(context, bitmap, orientation, width = context.canvas.width, height = context.canvas.height) {
  const transform = [
    [1, 0, 0, 1, 0, 0], [-1, 0, 0, 1, width, 0],
    [-1, 0, 0, -1, width, height], [1, 0, 0, -1, 0, height],
    [0, 1, 1, 0, 0, 0], [0, 1, -1, 0, width, 0],
    [0, -1, -1, 0, width, height], [0, -1, 1, 0, 0, height],
  ][orientation - 1];
  context.transform(...transform);
  context.drawImage(bitmap, 0, 0, orientation >= 5 ? height : width, orientation >= 5 ? width : height);
}

async function pictureThumbnail(bitmap, orientation) {
  const thumb = imageCanvas();
  const [width, height] = orientation >= 5 ? [bitmap.height, bitmap.width] : [bitmap.width, bitmap.height];
  const scale = Math.min(240 / width, 152 / height, 1);
  thumb.canvas.width = Math.max(1, Math.round(width * scale));
  thumb.canvas.height = Math.max(1, Math.round(height * scale));
  drawUpright(thumb, bitmap, orientation);
  const preview = await new Promise(resolve => thumb.canvas.toBlob(resolve));
  thumb.canvas.width = thumb.canvas.height = 0;
  return preview;
}

// Keep the original pixels separate from the display, including its dimmed
// margins. Only the selected integer pixel rectangle is resampled for upload.
async function framePicture(bitmap, orientation, width, height, action, comment) {
  const template = document.querySelector(comment ? 'template[data-crop="comment"]' : 'template[data-crop=""]');
  const dialog = template.content.firstElementChild.cloneNode(true);
  const canvas = dialog.querySelector("canvas");
  const view = canvas.getContext("2d");
  const zoom = dialog.querySelector("input");
  const confirm = dialog.querySelector("[data-crop-confirm]");
  if (action) confirm.textContent = action;
  const maxScale = Math.min(width / sourceImage.minWidthPx, height / sourceImage.minHeightPx);
  const preview = dialog.querySelector(".preview-comment-face img");
  if (comment) {
    zoom.min = comment.min;
    zoom.max = comment.max;
    preview.src = bitmap.src;
  } else zoom.disabled = maxScale === 1;
  const inset = ${CROP_INSET};
  const fraction = 1 - 2 * inset;
  canvas.width = comment ? comment.width * 2 : submission.widthPx;
  canvas.height = comment ? comment.height * 2 : submission.heightPx;
  let x, y, w, h;
  function move(left, top) {
    x = Math.max(0, Math.min(Math.floor(width - w), comment ? Math.round(left) : left));
    y = Math.max(0, Math.min(Math.floor(height - h), comment ? Math.round(top) : top));
    if (comment) comment.show(preview, x, y, zoom.valueAsNumber);
    view.clearRect(0, 0, canvas.width, canvas.height);
    view.save();
    view.translate(canvas.width * inset, canvas.height * inset);
    view.scale(canvas.width * fraction / w, canvas.height * fraction / h);
    view.translate(-Math.round(x), -Math.round(y));
    drawUpright(view, bitmap, orientation, width, height);
    view.restore();
  }
  function resize(cx, cy) {
    if (comment) [w, h] = comment.size(zoom.valueAsNumber);
    else {
      const scale = maxScale - (maxScale - 1) * zoom.valueAsNumber / 100;
      w = Math.round(sourceImage.minWidthPx * scale);
      h = Math.round(sourceImage.minHeightPx * scale);
    }
    move(cx - w / 2, cy - h / 2);
  }
  function reset() {
    zoom.value = comment ? "100" : "0";
    if (comment) resize(comment.x + comment.width / 2, comment.y + comment.height / 2);
    else resize(width / 2, height / 2);
  }
  zoom.oninput = () => resize(x + w / 2, y + h / 2);
  dialog.querySelector("[data-crop-reset]").onclick = reset;
  let drag;
  canvas.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    drag = { x, y, left: event.clientX, top: event.clientY };
  };
  canvas.onpointermove = event => {
    if (!canvas.hasPointerCapture(event.pointerId)) return;
    const bounds = canvas.getBoundingClientRect();
    move(drag.x + (drag.left - event.clientX) * w / (fraction * bounds.width),
      drag.y + (drag.top - event.clientY) * h / (fraction * bounds.height));
  };
  canvas.onkeydown = event => {
    const step = event.shiftKey ? 1 : Math.ceil(w / 100);
    const delta = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[event.key];
    if (!delta) return;
    event.preventDefault();
    move(x + delta[0], y + delta[1]);
  };
  const cancel = () => dialog.close();
  dialog.querySelector("[data-crop-cancel]").onclick = cancel;
  confirm.onclick = () => dialog.close("apply");
  if (comment) {
    const [left, top, percent] = comment.position;
    zoom.value = percent;
    [w, h] = comment.size(percent);
    move(left, top);
  } else reset();
  // Keep an unconfirmed comment crop in its preview while switching views.
  (comment ? comment.container : document.body).append(dialog);
  addEventListener("pagehide", cancel);
  try {
    if (comment) dialog.show();
    else dialog.showModal();
    await new Promise(resolve => { dialog.onclose = resolve; });
    if (dialog.returnValue !== "apply") return null;
    if (comment) return x === comment.x && y === comment.y && zoom.valueAsNumber === 100
      ? "" : [x, y, zoom.value].join("-");
    const region = imageCanvas({ alpha: false });
    region.canvas.width = w;
    region.canvas.height = h;
    region.translate(-Math.round(x), -Math.round(y));
    drawUpright(region, bitmap, orientation, width, height);
    return region.canvas;
  } finally {
    removeEventListener("pagehide", cancel);
    dialog.remove();
    canvas.width = 0;
  }
}

async function preparePicture(file, canConvert, { inspect, action, current, cropOnly } = {}) {
  if (file.size > sourceImage.maxBytes) throw new SourceImageError(imageWords.bytes);
  if (typeof file.arrayBuffer !== "function") {
    if (file.type !== sourceImage.formats.png) throw new SourceImageError(imageWords.unsupported);
    if (file.size > submission.maxBytes) throw new SourceImageError(imageWords.pngBytes);
    return { file };
  }
  const buffer = await file.arrayBuffer();
  const { format, width, height, orientation, exif, validPng, srgb, alpha, highPrecisionAlpha, profile } = imageHeader(buffer);
  const typed = file.slice(0, file.size, sourceImage.formats[format]);
  const [uprightWidth, uprightHeight] = orientation >= 5 ? [height, width] : [width, height];
  if (inspect) inspect.size = imageSize(uprightWidth, uprightHeight);
  if (!canConvert) {
    if (!validPng || width !== submission.widthPx || height !== submission.heightPx) {
      throw new SourceImageError(imageWords.unsupported);
    }
    if (file.size > submission.maxBytes) throw new SourceImageError(imageWords.pngBytes);
    if (inspect) inspect.thumbnail = typed;
    return { file: typed };
  }
  const crop = uprightWidth * submission.heightPx !== uprightHeight * submission.widthPx;
  // A file selection alone may open the dialog, but must never send a file.
  if (cropOnly && !crop) return { pending: true };
  checkSourceBudget(uprightWidth, uprightHeight);
  const dimensionsProblem = uprightWidth < sourceImage.minWidthPx || uprightHeight < sourceImage.minHeightPx
    ? new SourceImageError(imageWords.dimensions.replace("{size}", imageSize(uprightWidth, uprightHeight)))
    : null;
  if (dimensionsProblem && !inspect) throw dimensionsProblem;
  // Browser decoders may round a nearly opaque 16-bit alpha sample to 255.
  if (highPrecisionAlpha) throw new SourceImageError(imageWords.alphaDepth);
  const unchanged = validPng && orientation === 1 && width === submission.widthPx && height === submission.heightPx &&
    srgb && (!profile || await isSrgbProfile(profile));
  if (unchanged && file.size > submission.maxBytes) throw new SourceImageError(imageWords.pngBytes);
  let bitmap;
  try {
    const source = orientation === 1 ? typed : unrotatedPicture(typed, buffer, format, exif);
    bitmap = await createImageBitmap(source, { colorSpaceConversion: "default" });
  } catch {
    throw new SourceImageError(imageWords.damaged);
  }
  try {
    if (bitmap.width !== width || bitmap.height !== height) throw new SourceImageError(imageWords.damaged);
    try {
      if (dimensionsProblem) throw dimensionsProblem;
      if (format === "webp" || alpha) requireOpaque(bitmap);
    } catch (error) {
      if (inspect) inspect.thumbnail = await pictureThumbnail(bitmap, orientation);
      throw error;
    }
    if (unchanged) {
      if (inspect) inspect.thumbnail = await pictureThumbnail(bitmap, orientation);
      return { file: typed };
    }
    if (current && !current()) return null;
    const region = crop && await framePicture(bitmap, orientation, uprightWidth, uprightHeight, action);
    if (crop && !region) return null;
    const output = imageCanvas({ alpha: false });
    output.canvas.width = submission.widthPx;
    output.canvas.height = submission.heightPx;
    output.imageSmoothingQuality = "high";
    if (region) {
      drawUpright(output, region, 1);
      region.width = 0;
    } else {
      drawUpright(output, bitmap, orientation);
    }
    const converted = await new Promise((resolve) => output.canvas.toBlob(resolve, sourceImage.formats.png));
    if (inspect) inspect.thumbnail = await pictureThumbnail(output.canvas, 1);
    output.canvas.width = output.canvas.height = 0;
    if (!converted || converted.type !== sourceImage.formats.png) throw new SourceImageError(imageWords.unsupported);
    if (converted.size > submission.maxBytes) throw new SourceImageError(imageWords.output);
    const header = imageHeader(await converted.slice(0, converted.size).arrayBuffer());
    if (!header.validPng || header.width !== submission.widthPx || header.height !== submission.heightPx) {
      throw new SourceImageError(imageWords.unsupported);
    }
    return { file: converted, needsConfirmation: !crop, before: imageSize(uprightWidth, uprightHeight) };
  } finally {
    bitmap.close();
  }
}
`;
}

export const SOURCE_IMAGE_SCRIPT = sourceImageScript(SOURCE_IMAGE_COPY);

// Shared by the new-work form and the replacement picker (including drops).
export const PICTURE_PICKER_SCRIPT = String.raw`
function picturePicker(input, preview, send, report, supported = canConvertPicture()) {
  const note = document.getElementById(input.id + "-note");
  const fallback = document.getElementById(input.id + "-fallback");
  if (supported) {
    input.accept = Object.values(sourceImage.formats).join(",");
    note.textContent = imageWords.note;
  } else {
    fallback.hidden = false;
  }

  const image = preview.querySelector("img");
  const summary = preview.querySelector("figcaption");
  const confirm = preview.querySelector("[data-picture-confirm]");
  let candidate;
  let url;
  let busy = false;
  let queuedFile;
  let generation = 0;
  function clear() {
    generation++;
    candidate = undefined;
    queuedFile = undefined;
    preview.hidden = true;
    image.removeAttribute("src");
    if (url) URL.revokeObjectURL(url);
    url = undefined;
  }
  confirm.addEventListener("click", async () => {
    if (busy || !candidate) return;
    const file = candidate;
    clear();
    busy = true;
    try {
      await send(file);
    } finally {
      busy = false;
    }
  });
  preview.querySelector("[data-picture-cancel]").addEventListener("click", () => {
    clear();
    input.value = "";
    input.focus();
  });
  input.addEventListener("change", () => {
    clear();
    report("", "");
    if (supported) void choose(input.files[0], true);
  });
  addEventListener("pagehide", clear);

  async function prepare(file, cropOnly) {
    const started = generation;
    report(imageWords.processing, "");
    try {
      const prepared = await preparePicture(file, supported, { cropOnly, action: confirm.textContent, current: () => started === generation });
      if (started !== generation) return;
      report("", "");
      if (prepared?.pending) return;
      if (!prepared) {
        input.value = "";
        input.focus();
        return;
      }
      if (prepared.needsConfirmation) {
        url = URL.createObjectURL(prepared.file);
        image.src = url;
        await image.decode();
        if (started !== generation) return;
        candidate = prepared.file;
        summary.textContent = imageWords.converted
          .replace("{before}", prepared.before)
          .replace("{after}", imageSize(submission.widthPx, submission.heightPx));
        preview.hidden = false;
        confirm.focus();
      } else {
        await send(prepared.file);
      }
    } catch (error) {
      if (started === generation) {
        clear();
        report("", error instanceof SourceImageError ? error.message : imageWords.damaged);
      }
    }
  }

  async function choose(file, cropOnly = false) {
    if (!file) return;
    clear();
    queuedFile = { file, cropOnly };
    if (busy) return;
    busy = true;
    try {
      while (queuedFile) {
        const next = queuedFile;
        queuedFile = undefined;
        await prepare(next.file, next.cropOnly);
      }
    } finally {
      busy = false;
    }
  }
  return choose;
}

function newPicturePicker(newPictureForm) {
  const input = newPictureForm.elements.namedItem("picture");
  const status = document.querySelector("#new-picture-status");
  const error = document.querySelector("#new-picture-error");
  let upload;
  function send(file) {
    upload = file;
    try {
      newPictureForm.requestSubmit();
    } finally {
      upload = undefined;
    }
  }
  const canSubmit = typeof FormDataEvent === "function" && typeof newPictureForm.requestSubmit === "function";
  const choose = picturePicker(input, document.querySelector("#new-picture-preview"), send, (progress, problem) => {
    status.textContent = progress;
    error.textContent = problem;
  }, canSubmit && canConvertPicture());
  if (canSubmit) {
    newPictureForm.addEventListener("submit", (event) => {
      if (upload) return;
      event.preventDefault();
      void choose(input.files[0]);
    });
    newPictureForm.addEventListener("formdata", (event) => {
      if (upload) event.formData.set("picture", upload, "card.png");
    });
  }
}
`;
