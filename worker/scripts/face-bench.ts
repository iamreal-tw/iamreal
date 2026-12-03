// `pnpm face-bench --dir DIR`: the bench for candidate faces of the island
// proof card (README.md, "卡面工作台"). A maintainer's tool on this computer:
// it listens on 127.0.0.1 only, is no part of the Worker, and writes nothing.
// Its words are a maintainer's tool's, written here and not in design/copy/,
// as the admin's pages are (src/admin/pages.ts).
//
//   pnpm face-bench --dir DIR [--port 61880]
//
// DIR holds candidate pictures (PNG, 8 bits a channel, any size). A picture
// made by a model is not a card: the card has a name, an ordinal, a day, a
// sentence and an account written over it. So every candidate is shown as
// the card it would be, by what the site itself draws with:
//
//   the card                  proofCard, cardFace (src/pages/proof-card.ts)
//                             and the site's style sheet (site/pages.css)
//   the link preview's image  cardImagePng (src/pages/card-image.ts)
//   whether the words can     faceContrast (src/face-check.ts): the check a
//   be read                   face passes before it is listed
//
// A picture that is not in the card's proportions is cut to them about its
// middle. Beside a picture, `<its name>.json` may say `{"ink": "dark" |
// "light", "shade": true | false}`; without it the words are in the colour
// that is read better on the picture, white ones with the shade (ink words
// have none: proof-card.ts, `shaded`).
//
//   /                    every candidate as a card, side by side
//   /one?f=<file>        one candidate: the card at several sizes and with
//                        several accounts, the link preview's image, the
//                        contrast of each block of words in both colours
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parseDay } from "iamreal-protocol/date.ts";
import { type BlockContrast, CHECK_ACCOUNTS, CONTRAST_LEAST, WORD_BLOCKS, faceContrast } from "../src/face-check.ts";
import { pageCopyOf, smallOf } from "../src/face-copies.ts";
import { FACE_HEIGHT, FACE_WIDTH, PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH, faceSmallPath } from "../src/face-list.ts";
import { type WordBlock, cardImagePng } from "../src/pages/card-image.ts";
import { type Html, html } from "../src/pages/html.ts";
import { type CardWords, type PictureFace, cardFace, facePicturePath, proofCard, shaded } from "../src/pages/proof-card.ts";
import { pngSize, readPng } from "../src/png-read.ts";
import type { Pixels } from "../src/raster.ts";

const SITE = join(dirname(fileURLToPath(import.meta.url)), "..", "site");

/** The two accounts the contrast is measured with (face-check.ts): the examples' short one, and one of 30 characters, the longest Threads has. */
const [SHORT, LONGEST] = CHECK_ACCOUNTS;

/** The accounts a card is tried with: those two, a middling one between them, and thirty of the widest letter. */
export const ACCOUNTS = [SHORT, "island.proof_tw", LONGEST, "m".repeat(30)] as const;

/** The example's ordinal and day (design/copy/proof-page.md). */
const ORDINAL = 128;
const SIGNED = parseDay("2026-11-06")!;

type Ink = PictureFace["ink"];
const INKS: readonly Ink[] = ["dark", "light"];
const INK_NAME: Readonly<Record<Ink, string>> = { dark: "墨色字", light: "白色字" };
const BLOCK_NAME: Readonly<Record<WordBlock, string>> = { mark: "記號", name: "島民證明", ordinal: "第幾張", signed: "日期", say: "那一句", account: "帳號" };

/** A candidate: a picture of DIR as the card would have it. */
export interface Candidate {
  readonly file: string;
  /** The SHA-256 of the file: the card's markup names the picture by it (proof-card.ts, `facePicturePath`). */
  readonly sha256: string;
  /** The picture's own size, and whether it was cut to the card's proportions. */
  readonly width: number;
  readonly height: number;
  readonly cut: boolean;
  /** The picture in the card's proportions. */
  readonly pixels: Pixels;
  /** The contrast of each block of words in each colour, white ones with the shade or without as `shade` says, ink ones without. */
  readonly contrasts: Readonly<Record<Ink, readonly BlockContrast[]>>;
  readonly ink: Ink;
  readonly shade: boolean;
  /** Whether `ink` is the file's beside it, or chosen here. */
  readonly inkChosen: boolean;
}

/** `picture` cut about its middle to the proportions of a face (face-list.ts, FACE_WIDTH by FACE_HEIGHT). */
export function cutToCard(picture: Pixels): Pixels {
  const ratio = FACE_WIDTH / FACE_HEIGHT;
  const width = Math.min(picture.width, Math.round(picture.height * ratio));
  const height = Math.min(picture.height, Math.round(picture.width / ratio));
  // A picture a pixel off the proportions (1712 by 1080, say) is in them.
  if (picture.width - width <= 1 && picture.height - height <= 1) return picture;
  const x0 = Math.floor((picture.width - width) / 2);
  const y0 = Math.floor((picture.height - height) / 2);
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) rgb.set(picture.rgb.subarray(((y0 + y) * picture.width + x0) * 3, ((y0 + y) * picture.width + x0 + width) * 3), y * width * 3);
  return { width, height, rgb };
}

export const least = (contrasts: readonly BlockContrast[]): number => Math.min(...contrasts.map((c) => c.contrast));

/** What the file beside a picture says, if there is one and it says it: a file that is not JSON says nothing. */
function beside(path: string): { ink?: Ink; shade?: boolean } {
  const file = `${path}.json`;
  if (!existsSync(file)) return {};
  let said: { ink?: unknown; shade?: unknown };
  try {
    said = JSON.parse(readFileSync(file, "utf8")) as typeof said;
  } catch {
    return {};
  }
  if (typeof said !== "object" || said === null) return {};
  return { ...(said.ink === "dark" || said.ink === "light" ? { ink: said.ink } : {}), ...(typeof said.shade === "boolean" ? { shade: said.shade } : {}) };
}

/** A candidate's picture as a face: it is not of the list, so it has no name there and no credit. */
const faceWith = (sha256: string, ink: Ink, shade: boolean): PictureFace => ({ name: "candidate", ink, sha256, shade, listed: { name: "", credit: "", creditUrl: "" } });

/** Reads one picture as a candidate; throws what `readPng` throws for a file that is not a PNG it reads. */
export async function candidateOf(dir: string, file: string): Promise<Candidate> {
  const path = join(dir, file);
  const bytes = new Uint8Array(readFileSync(path));
  const size = pngSize(bytes);
  if (size === null) throw new Error("not a PNG");
  const whole = await readPng(bytes, size.width, size.height);
  const pixels = cutToCard(whole);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const said = beside(path);
  const shade = said.shade ?? true;
  const contrasts = { dark: faceContrast(faceWith(sha256, "dark", shade), pixels), light: faceContrast(faceWith(sha256, "light", shade), pixels) };
  const ink = said.ink ?? (least(contrasts.dark) >= least(contrasts.light) ? "dark" : "light");
  return { file, sha256, width: size.width, height: size.height, cut: pixels !== whole, pixels, contrasts, ink, shade, inkChosen: said.ink === undefined };
}

const faceOf = (c: Candidate): PictureFace => faceWith(c.sha256, c.ink, c.shade);
const wordsOf = (account: string): CardWords => ({ account, checkedOn: SIGNED, ordinal: ORDINAL });

const STYLE = `
body.bench { margin: 24px; font: 14px/1.5 system-ui, sans-serif; color: #1a1a1a; background: #fff; }
.bench h1 { font-size: 20px; margin: 0 0 4px; }
.bench h2 { font-size: 15px; margin: 32px 0 12px; }
.bench nav { margin: 8px 0 24px; display: flex; gap: 12px; flex-wrap: wrap; }
.bench nav a.on { font-weight: 700; text-decoration: none; color: inherit; }
.bench .wall { display: grid; grid-template-columns: repeat(auto-fill, minmax(380px, 1fr)); gap: 32px 28px; }
.bench .wall .small { display: flex; gap: 12px; align-items: flex-end; margin-top: 12px; }
.bench .w220 { width: 220px; } .bench .w58 { width: 58px; } .bench .w350 { width: 350px; } .bench .w560 { width: 560px; }
.bench .label { display: flex; justify-content: space-between; gap: 8px; margin: 0 0 8px; font-size: 13px; }
.bench .label a { color: inherit; overflow-wrap: anywhere; }
.bench .faint { color: #8a5a00; font-weight: 700; }
.bench .sizes { display: flex; gap: 28px; align-items: flex-start; flex-wrap: wrap; }
.bench .phone { width: 390px; padding: 20px; box-sizing: border-box; border: 1px solid #e2e2e2; border-radius: 28px; }
.bench .og { width: 600px; border: 1px solid #e2e2e2; display: block; }
.bench table { border-collapse: collapse; } .bench td, .bench th { padding: 4px 12px; border-bottom: 1px solid #e2e2e2; text-align: right; font-variant-numeric: tabular-nums; }
.bench th:first-child, .bench td:first-child { text-align: left; }
.bench .note { color: #6b6b6b; font-size: 13px; }
`;

const page = (title: string, body: Html): string =>
  html`<!doctype html>
<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}｜卡面工作台</title>
<link rel="stylesheet" href="/pages.css"><style>${STYLE}</style></head>
<body class="bench">
${body}
</body></html>`.toString();

/** A contrast as it is written: to one decimal, rounded down, so that one under the least is never written as the least. */
const shown = (contrast: number): string => (Math.floor(contrast * 10) / 10).toFixed(1);

const contrastWords = (c: Candidate): Html => {
  const l = least(c.contrasts[c.ink]);
  return html`<span class="${l < CONTRAST_LEAST ? "faint" : ""}">${INK_NAME[c.ink]}・對比最低 ${shown(l)}${l < CONTRAST_LEAST ? `（不到 ${CONTRAST_LEAST}）` : ""}</span>`;
};

function wall(candidates: readonly Candidate[], refused: readonly string[], account: string): string {
  const accounts = html`<nav>帳號：${ACCOUNTS.map((a) => (a === account ? html`<a class="on">@${a}</a>` : html`<a href="/?account=${a}">@${a}</a>`))}</nav>`;
  const cards = candidates.map(
    (c) => html`<div>
<p class="label"><a href="/one?f=${encodeURIComponent(c.file)}">${c.file}</a>${contrastWords(c)}</p>
${proofCard(wordsOf(account), { face: faceOf(c) })}
<div class="small"><div class="w220">${cardFace(faceOf(c))}</div><div class="w58">${cardFace(faceOf(c))}</div></div>
</div>`,
  );
  const unread = refused.length === 0 ? html`` : html`<p class="note">讀不了的檔（要 8 位元的 PNG）：${refused.join("、")}</p>`;
  return page("比較牆", html`<h1>卡面工作台</h1><p class="note">${candidates.length} 張候選圖。每張下面是 220 寬（首頁結尾那一排）和 58 寬（留言旁）沒有字的小卡，只畫卡面的一塊（design/DESIGN.md「沒有字的小卡」）。</p>${accounts}<div class="wall">${cards}</div>${unread}`);
}

function one(c: Candidate): string {
  const face = faceOf(c);
  const q = encodeURIComponent(c.file);
  const rows = WORD_BLOCKS.map((block) => {
    const cell = (ink: Ink): Html => {
      const found = c.contrasts[ink].find((b) => b.block === block)!;
      return html`<td class="${found.contrast < CONTRAST_LEAST ? "faint" : ""}">${shown(found.contrast)}</td><td class="note">@${found.account}</td>`;
    };
    return html`<tr><td>${BLOCK_NAME[block]}</td>${cell("dark")}${cell("light")}</tr>`;
  });
  return page(
    c.file,
    html`<p><a href="/">← 比較牆</a></p>
<h1>${c.file}</h1>
<p class="note">${c.width} × ${c.height}${c.cut ? `，裁成卡的比例（${c.pixels.width} × ${c.pixels.height}，取中間）` : ""}。${INK_NAME[c.ink]}${c.inkChosen ? "（工作台挑的：對比比較高的那一種）" : "（旁邊的 JSON 指定的）"}，${shaded(faceOf(c)) ? "有" : "沒有"}字後面的漸層。</p>
<h2>卡、手機寬度、小卡</h2>
<div class="sizes"><div class="w560">${proofCard(wordsOf(SHORT), { face })}</div><div class="phone">${proofCard(wordsOf(SHORT), { face })}</div><div class="w220">${cardFace(face)}</div><div class="w58">${cardFace(face)}</div></div>
<h2>不同長度的帳號</h2>
<div class="sizes">${ACCOUNTS.slice(1).map((a) => html`<div class="w350">${proofCard(wordsOf(a), { face })}</div>`)}</div>
<h2>連結預覽圖（後端實際畫的，1200 × 630）</h2>
<div class="sizes">${[SHORT, LONGEST].map((a) => html`<img class="og" src="/og.png?f=${q}&amp;account=${a}" alt="">`)}</div>
<h2>字的對比（每一塊裡最低的那個字；上架要每一塊都到 ${CONTRAST_LEAST}）</h2>
<table><tr><th></th><th>墨色字</th><th></th><th>白色字</th><th></th></tr>${rows}</table>
<p class="note">量法和上架時的檢查相同（src/face-check.ts）：每個字自己蓋住的那一塊圖的平均亮度，短的帳號和 30 個字元的帳號各量一次。</p>`,
  );
}

const TYPES: Readonly<Record<string, string>> = { ".css": "text/css; charset=utf-8", ".woff2": "font/woff2", ".ico": "image/x-icon" };

/** The bench over `dir`, listening on 127.0.0.1 at `port` (0: any). */
export async function startBench(dir: string, port = 0): Promise<{ readonly url: string; readonly close: () => Promise<void> }> {
  // A candidate is read once for each state of its file (and of the file beside it).
  const read = new Map<string, { readonly stamp: string; readonly candidate: Promise<Candidate> }>();
  /** The copy the pages show of each picture, by the picture's SHA-256: made once. */
  const copies = new Map<string, Promise<Uint8Array>>();
  const copyOf = (c: Candidate): Promise<Uint8Array> => {
    let copy = copies.get(c.sha256);
    if (copy === undefined) copies.set(c.sha256, (copy = pageCopyOf(c.pixels)));
    return copy;
  };
  const stampOf = (file: string): string => {
    const path = join(dir, file);
    const s = statSync(path);
    const json = existsSync(`${path}.json`) ? statSync(`${path}.json`).mtimeMs : 0;
    return `${s.mtimeMs} ${s.size} ${json}`;
  };
  const candidate = (file: string): Promise<Candidate> => {
    const stamp = stampOf(file);
    const kept = read.get(file);
    if (kept !== undefined && kept.stamp === stamp) return kept.candidate;
    const made = candidateOf(dir, file);
    read.set(file, { stamp, candidate: made });
    return made;
  };
  const files = (): string[] => readdirSync(dir).filter((f) => extname(f).toLowerCase() === ".png").sort();
  const all = async (): Promise<{ candidates: Candidate[]; refused: string[] }> => {
    const candidates: Candidate[] = [];
    const refused: string[] = [];
    for (const f of files()) {
      try {
        candidates.push(await candidate(f));
      } catch {
        refused.push(f);
      }
    }
    return { candidates, refused };
  };
  const named = async (url: URL): Promise<Candidate | null> => {
    const f = url.searchParams.get("f");
    if (f === null || !files().includes(f)) return null;
    try {
      return await candidate(f);
    } catch {
      return null;
    }
  };
  const accountOf = (url: URL): string => ACCOUNTS.find((a) => a === url.searchParams.get("account")) ?? ACCOUNTS[0];

  const answer = async (url: URL): Promise<{ status: number; type: string; body: string | Uint8Array }> => {
    const text = (body: string, status = 200) => ({ status, type: "text/html; charset=utf-8", body });
    if (url.pathname === "/") {
      const { candidates, refused } = await all();
      return text(wall(candidates, refused, accountOf(url)));
    }
    if (url.pathname === "/one") {
      const c = await named(url);
      return c === null ? text("no such candidate", 404) : text(one(c));
    }
    if (url.pathname === "/og.png") {
      const c = await named(url);
      if (c === null) return text("no such candidate", 404);
      // Drawn from the copy the pages show, read again, as the Worker draws it (src/card-faces.ts, `withPicture`).
      const picture = await readPng(await copyOf(c), PAGE_COPY_WIDTH, PAGE_COPY_HEIGHT);
      return { status: 200, type: "image/png", body: await cardImagePng({ words: wordsOf(accountOf(url)), face: faceOf(c), over: "none", picture }) };
    }
    // The site's own style sheet and fonts: nothing else of site/, and a URL's path has no ".." left in it.
    const type = TYPES[extname(url.pathname)];
    const path = join(SITE, url.pathname);
    if (type !== undefined && existsSync(path)) return { status: 200, type, body: new Uint8Array(readFileSync(path)) };
    // The picture the card's markup asks for, as the site sends it: the copy the pages show.
    const { candidates } = await all();
    const asked = candidates.find((c) => facePicturePath(c.sha256) === url.pathname);
    if (asked !== undefined) return { status: 200, type: "image/png", body: await copyOf(asked) };
    // The part of it a small card asks for, drawn from that copy as the Worker draws it (src/visitor.ts).
    const small = candidates.find((c) => faceSmallPath(c.sha256) === url.pathname);
    if (small === undefined) return text("not found", 404);
    return { status: 200, type: "image/png", body: await smallOf(await readPng(await copyOf(small), PAGE_COPY_WIDTH, PAGE_COPY_HEIGHT)) };
  };

  const server: Server = createServer((req, res) => {
    // A request line that is no URL's path ("//") is answered as an error, as any other failure is.
    Promise.resolve()
      .then(() => answer(new URL(req.url ?? "/", "http://127.0.0.1")))
      .then(
        (a) => {
          res.writeHead(a.status, { "Content-Type": a.type, "Cache-Control": "no-store" });
          res.end(a.body);
        },
        (e: unknown) => {
          res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
          res.end(String(e));
        },
      );
  });
  await new Promise<void>((r) => server.listen(port, "127.0.0.1", r));
  const { address, port: listening } = server.address() as AddressInfo;
  return { url: `http://${address}:${listening}/`, close: () => new Promise((r) => server.close(() => r())) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { dir: { type: "string" }, port: { type: "string", default: "61880" } } });
  const port = Number(values.port);
  if (values.dir === undefined || !existsSync(values.dir) || !Number.isInteger(port) || port < 0 || port > 65535) {
    console.error("pnpm face-bench --dir DIR [--port 61880]: DIR is the directory of candidate pictures (PNG)");
    process.exit(2);
  }
  const bench = await startBench(values.dir, port);
  console.log(`The bench for candidate faces: ${bench.url}  (Ctrl-C stops it)`);
}
