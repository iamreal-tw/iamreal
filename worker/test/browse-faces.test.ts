import assert from "node:assert/strict";
import { test } from "node:test";
import { PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH } from "../src/face-list.ts";
import { browseFacesPage } from "../src/pages/browse-faces.tsx";
import { readPng } from "../src/png-read.ts";
import { block, copyLines } from "./copy.ts";
import { darkPicture } from "./face-pictures.ts";
import { startWorker } from "./harness.ts";
import { pagesWorld } from "./pages.ts";

function works(page: string) {
  return [...page.matchAll(/href="\/faces\/([^"]+)"/g)].map(m => m[1]);
}

test("any visitor can browse the recommended row and all other works, newest first", async t => {
  const worker = await startWorker();
  t.after(() => worker.close());
  const [title, topics, all, , count, credit] = block("browse-faces.md", "頁面");
  const [empty, emptyTopic] = block("browse-faces.md", "沒有作品");
  const initial = await worker.fetch("/faces");
  assert.equal(initial.status, 200);
  assert.ok((await initial.text()).includes(empty!));
  await worker.faces.sharePictures(true);
  await worker.faces.setCategory("animals", "動物", 1, []);
  await worker.faces.setCategory("nature", "自然風景", 2, []);
  const picture = await darkPicture();
  for (const [index, code] of ["bear", "hare", "deer", "bird", "fish", "cat", "bee"].entries()) {
    await worker.setClock(new Date(Date.UTC(2026, 0, index + 1)));
    const listing = await worker.faces.list({
      code, name: code, creditUrl: "", ink: "light", shade: "standard",
      ...(code === "hare" ? { designer: "ds-7k2q9fm4", credit: "@alice", licence: "face-terms" } as const
        : { designer: "official", credit: "島民證明", licence: "repository" } as const),
    }, code === "hare" || code === "cat" ? ["animals", "nature"] : ["animals"], picture);
    assert.ok(listing.listed, JSON.stringify(listing));
  }
  assert.equal(await worker.faces.setRow(["hare", "bear", "deer", "fish", "bee", "bird"]), "done");
  const page = await (await worker.fetch("/faces")).text();
  assert.match(page, /src="\/count.js" defer data-page="faces"/);
  assert.doesNotMatch(page, /data-short-id|data-topic|card-account|card-signed|data-designer/);
  const hero = /<img class="face" fetchpriority="high" src="(\/face-img\/[a-f0-9]{64}\.png)" alt="">/.exec(page);
  assert.ok(hero, "the first work's picture is asked for before the others");
  const heroPicture = await worker.fetch(hero[1]!);
  assert.equal(heroPicture.status, 200);
  const copy = await readPng(new Uint8Array(await heroPicture.arrayBuffer()), PAGE_COPY_WIDTH, PAGE_COPY_HEIGHT);
  assert.deepEqual([copy.width, copy.height], [1200, 757], "the copy the pages show, not the picture as it was uploaded");
  assert.ok(page.includes('href="/faces/hare">hare</a>'));
  assert.ok(page.includes(`<h1>${title}</h1>`));
  assert.ok(page.includes(`aria-label="${topics}"`));
  assert.ok(page.includes(count!.replace("{張數}", "7")));
  assert.ok(page.includes(credit!.replace("{署名}", '<a href="/designers/ds-7k2q9fm4">@alice</a>')));
  assert.deepEqual(works(page), ["hare", "bear", "deer", "fish", "bee", "cat", "bird"]);

  assert.match(page, /href="\/designers\/official">島民證明<\/a>/);
  const read = async (path: string) => (await worker.fetch(path)).text();
  const nature = await read("/faces?topic=nature");
  assert.deepEqual(works(nature), ["hare", "cat"]);
  assert.equal(await worker.faces.setCategory("nature", "自然風景", 2, ["cat", "hare"]), "done");
  assert.deepEqual(works(await read("/faces?topic=nature")), ["cat", "hare"]);
  assert.ok(nature.includes(`href="/faces">${all}</a>`));
  assert.deepEqual(works(await read("/faces")), works(page));
  assert.equal(await worker.faces.setRow(["hare", "bear"]), "done");
  assert.equal(await worker.faces.changeOffering("hare", "stop"), "done");
  assert.deepEqual(works(await read("/faces")), ["bear", "bee", "cat", "fish", "bird", "deer"]);
  assert.equal(await worker.faces.ban("cat"), "done");
  assert.equal(await worker.faces.takedown("fish"), "done");
  assert.deepEqual(works(await read("/faces")), ["bear", "bee", "bird", "deer"]);
  assert.deepEqual(works(await read("/faces?topic=animals")), ["bear", "deer", "bird", "bee"]);
  const gone = await read("/faces?topic=nature");
  assert.ok(gone.includes(emptyTopic!));
  assert.deepEqual(works(gone), []);
  await worker.faces.overload(true);
  const busy = await worker.fetch("/faces");
  assert.equal(busy.status, 503);
  assert.deepEqual(works(await busy.text()), []);
});

test("a visitor who wants to design a face can open, on the same page, the ways to try one and to sign up, each on the site's own studio", async t => {
  const worker = await startWorker();
  t.after(() => worker.close());
  const copy = block("browse-faces.md", "我也想設計卡面");
  const [summary, ...lines] = copyLines(copy).map(line => line.replace(/^\d\. /, ""));
  const written = [...copy.join("\n").matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)].map(m => [m[2], m[1]]);
  const [testSignUp, testTrial] = block("test-site.md", "設計師後台的連結");
  const entry = async (path: string) => {
    const page = await (await worker.fetch(path)).text();
    const found = /<h1>[^<]*<\/h1><details class="design-entry"><summary>([^<]*)<\/summary>(.*?)<\/details>/s.exec(page);
    assert.ok(found, `${path}: closed, beside the title`);
    assert.equal(found[1], summary);
    const shown = found[2]!;
    assert.deepEqual([...shown.matchAll(/<(?:p|li|h2)>(.*?)<\/(?:p|li|h2)>/gs)].map(m => m[1]!.replace(/<[^>]*>/g, "")), lines);
    const links = [...shown.matchAll(/<a href="([^"]*)">([^<]*)<\/a>/g)].map(m => [m[1], m[2]]);
    // Nothing else on the page leads to a studio.
    assert.equal(page.match(/studio\.iamreal\.tw/g)?.length, links.length);
    return links;
  };
  const onTest = [[testTrial, "試作卡面"], [testSignUp, "註冊設計師帳號"]];
  await pagesWorld(worker, "2026-11-18", []);
  assert.deepEqual(await entry("/faces"), onTest);
  assert.deepEqual(await entry("/faces?topic=animals"), onTest);
  await pagesWorld(worker, "2026-11-18", [], { kind: "production" });
  assert.deepEqual(await entry("/faces"), written);
});

const faces = Array.from({ length: 32 }, (_, i) => ({
  code: `art-${i}`, name: `作品 ${i}`, credit: "島民證明", creditUrl: "", designer: "official",
  ink: "light", shade: "standard", licence: "repository", sha256: "a".repeat(64),
  listedAt: new Date(Date.UTC(2025, 0, i + 1)).toISOString(), unlistedAt: null,
} as const));

// The admin prevents duplicate codes in a row. Exercise a stale or
// repeated entry directly at the page boundary, with more than 30 works.
test("the gallery skips repeated and unknown codes and has no recent-listings cutoff", async () => {
  const row = ["art-0", "missing", "art-0", "art-1", "art-2", "art-3", "art-4", "art-5"];
  const doc = await browseFacesPage({ faces, row, categories: [] }, null, false);
  const codes = works(doc.content.text);
  assert.equal(codes.length, 32);
  assert.equal(new Set(codes).size, 32);
  assert.deepEqual(codes.slice(0, 6), ["art-0", "art-1", "art-2", "art-3", "art-4", "art-31"]);
  assert.equal(codes.at(-1), "art-5");
});

test("limited works are shown newest first", async () => {
  const limited = [faces[0]!, faces[2]!].map(face => ({ ...face, maxOrdinal: 100 }));
  const doc = await browseFacesPage({ faces: [...limited, faces[1]!], row: [], categories: [] }, "local:limited", false);
  assert.deepEqual(works(doc.content.text), ["art-2", "art-0"]);
});

test("the first work's picture is asked for before the others, which are thumbnails asked for when about to be seen", async () => {
  const doc = await browseFacesPage({ faces, row: [], categories: [] }, null, false);
  const pictures = doc.content.text.match(/<img [^>]*>/g)!;
  assert.equal(pictures.length, 32);
  const [hero, ...rest] = pictures;
  assert.ok(hero!.includes('fetchpriority="high"') && !hero!.includes("loading="), hero);
  for (const picture of rest) assert.ok(picture.includes('loading="lazy"') && picture.includes(".360.png") && !picture.includes("fetchpriority"), picture);
});
