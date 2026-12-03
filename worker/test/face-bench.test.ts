// The bench for candidate faces (scripts/face-bench.ts; README.md, "卡面
// 工作台"): it shows a candidate picture as the card the site would draw,
// with the site's own card, link preview and contrast check, and it is on
// this computer only.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { CONTRAST_LEAST } from "../src/face-check.ts";
import { PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH } from "../src/face-list.ts";
import { IMAGE_HEIGHT, IMAGE_WIDTH } from "../src/pages/card-image.ts";
import { pngSize } from "../src/png-read.ts";
import { Canvas, png, roundedRect } from "../src/raster.ts";
import { ACCOUNTS, candidateOf, cutToCard, least, startBench } from "../scripts/face-bench.ts";

const dir = mkdtempSync(join(tmpdir(), "iamreal-face-bench-"));
let bench: Awaited<ReturnType<typeof startBench>>;

before(async () => {
  // A dark picture in the card's proportions, a light one that is not in them, and a file that is no picture.
  writeFileSync(join(dir, "dark.png"), await png(new Canvas(856, 540, [18, 48, 58])));
  writeFileSync(join(dir, "light-square.png"), await png(new Canvas(600, 600, [241, 239, 232])));
  writeFileSync(join(dir, "broken.png"), "not a picture");
  bench = await startBench(dir);
});
after(async () => {
  await bench.close();
  rmSync(dir, { recursive: true, force: true });
});

const get = (path: string): Promise<Response> => fetch(new URL(path, bench.url));

test("a candidate's words are in the colour that is read better on it, unless the file beside it says", async () => {
  const dark = await candidateOf(dir, "dark.png");
  assert.equal(dark.ink, "light");
  assert.equal(dark.inkChosen, true);
  assert.ok(least(dark.contrasts.light) >= CONTRAST_LEAST);
  assert.ok(least(dark.contrasts.dark) < CONTRAST_LEAST);
  assert.equal((await candidateOf(dir, "light-square.png")).ink, "dark");

  writeFileSync(join(dir, "dark.png.json"), JSON.stringify({ ink: "dark", shade: false }));
  const told = await candidateOf(dir, "dark.png");
  assert.deepEqual([told.ink, told.shade, told.inkChosen], ["dark", false, false]);
  // A file beside it that is not JSON says nothing: the picture is still a candidate.
  writeFileSync(join(dir, "dark.png.json"), "{ ink:");
  assert.equal((await candidateOf(dir, "dark.png")).inkChosen, true);
  rmSync(join(dir, "dark.png.json"));
});

test("a picture that is not in the card's proportions is cut to them about its middle", async () => {
  const square = await candidateOf(dir, "light-square.png");
  assert.equal(square.cut, true);
  assert.deepEqual([square.pixels.width, square.pixels.height], [600, 379]);
  const cut = cutToCard({ width: 4, height: 1, rgb: Uint8Array.from([1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4]) });
  assert.deepEqual([cut.width, cut.height, [...cut.rgb]], [2, 1, [2, 2, 2, 3, 3, 3]]);
  assert.equal((await candidateOf(dir, "dark.png")).cut, false);
});

test("the wall shows every candidate as the site's card, with the account asked for, and names the files it cannot read", async () => {
  const page = await (await get(`/?account=${ACCOUNTS[2]}`)).text();
  assert.equal(page.match(/class="proof-card[^"]*ink-light/g)?.length, 3, "the dark candidate: the card and two small cards");
  assert.equal(page.match(/class="proof-card[^"]*ink-dark/g)?.length, 3);
  assert.ok(page.includes(`@${ACCOUNTS[2]}`));
  assert.ok(page.includes('<link rel="stylesheet" href="/pages.css">'));
  assert.match(page, /讀不了的檔[^<]*broken\.png/);
  assert.equal(page.match(/class="w220"/g)?.length, 2, "a small card 220 wide for each candidate");
  assert.equal(page.match(/class="w58"/g)?.length, 2, "and one 58 wide");
  assert.equal(page.match(/class="shade"/g)?.length, 1, "the shade under the white words of the dark candidate's card; none under ink words, and under no small card");
});

test("a candidate whose words are too faint is marked, and one told to have no shade has none", async () => {
  // Half white and half black: on any one grey either ink or white comes to the least contrast, on this neither does.
  const picture = new Canvas(856, 540, [255, 255, 255]);
  picture.fill([roundedRect(428, 0, 428, 540, 0)], [0, 0, 0]);
  writeFileSync(join(dir, "halves.png"), await png(picture));
  writeFileSync(join(dir, "halves.png.json"), JSON.stringify({ shade: false }));
  const halves = await candidateOf(dir, "halves.png");
  assert.ok(least(halves.contrasts[halves.ink]) < CONTRAST_LEAST);
  const wallPage = await (await get("/")).text();
  assert.match(wallPage, new RegExp(`<span class="faint">[^<]*（不到 ${CONTRAST_LEAST}）</span>`));
  const page = await (await get("/one?f=halves.png")).text();
  assert.ok(page.includes('<td class="faint">'));
  assert.ok(!page.includes('class="shade"'));
  rmSync(join(dir, "halves.png"));
  rmSync(join(dir, "halves.png.json"));
});

test("the picture a card asks for is the copy the pages show; the style sheet is the site's", async () => {
  const page = await (await get("/")).text();
  const src = /<img class="face" src="([^"]+)"/.exec(page)![1]!;
  const picture = new Uint8Array(await (await get(src)).arrayBuffer());
  assert.deepEqual(pngSize(picture), { width: PAGE_COPY_WIDTH, height: PAGE_COPY_HEIGHT });
  const css = await get("/pages.css");
  assert.equal(css.status, 200);
  assert.ok((await css.text()).includes(".proof-card"));
  assert.equal((await get("/../package.json")).status, 404);
});

test("one candidate: the link preview's image is the one the back end draws, and each block's contrast is shown in both colours", async () => {
  const page = await (await get("/one?f=dark.png")).text();
  assert.ok(page.includes("/og.png?f=dark.png&amp;account=alice"));
  assert.equal(page.match(/<tr><td>/g)?.length, 6, "the six blocks of words");
  assert.equal(page.match(/<p class="card-name">/g)?.length, 5, "the card, the card at a phone's width, and three more accounts");
  for (const account of ACCOUNTS) assert.ok(page.includes(`@${account}`), account);
  assert.equal(page.match(/class="w(220|58)"/g)?.length, 2);
  const image = new Uint8Array(await (await get("/og.png?f=dark.png&account=alice")).arrayBuffer());
  assert.deepEqual(pngSize(image), { width: IMAGE_WIDTH, height: IMAGE_HEIGHT });
  assert.equal((await get("/one?f=nothing.png")).status, 404);
  assert.equal((await get("/one?f=broken.png")).status, 404, "a file that is no picture is no candidate");
  assert.equal((await get("/og.png?f=../package.json")).status, 404);
});

test("the bench listens on this computer only", () => {
  // The address it is listening on, as the server itself says it (startBench writes the URL from it).
  assert.equal(new URL(bench.url).hostname, "127.0.0.1");
});
