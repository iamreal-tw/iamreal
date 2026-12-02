// The faces of the example cards on the home page and /why
// (src/pages/example-faces.ts, #850): which face goes where, by a list of
// plain values; and the two pages through the Worker, with the list's faces,
// with some of them not there, with no list, and with a list that cannot be
// read. The pictures are the tests' own (test/face-pictures.ts).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, describe, test } from "node:test";
import type { Face, FaceFields, FacesNow } from "../src/face-list.ts";
import { COMMENT_FACES, FAN_FACES, exampleFaces } from "../src/pages/example-faces.ts";
import { type CardFace, ISLAND_FACE, cardFace, pictureFaceOf } from "../src/pages/proof-card.ts";
import { readPng as readFace } from "../src/png-read.ts";
import { copySection } from "./copy.ts";
import { DARK, darkPicture, lightPicture } from "./face-pictures.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { getPage, pagesWorld, r, cardStarting, CARD_A } from "./pages.ts";

const face = (code: string, unlistedAt: string | null = null): Face => ({ code, name: code, credit: "島民證明提供", creditUrl: "", ink: "dark", shade: false, licence: "repository", political: false, sha256: createHash("sha256").update(code).digest("hex"), listedAt: "2026-12-02T00:00:00Z", unlistedAt });
/** A list of these categories, its faces those named in them; `gone` are unlisted. */
function listOf(categories: Readonly<Record<string, readonly string[]>>, { usual = null, gone = [] }: { usual?: string | null; gone?: readonly string[] } = {}): FacesNow {
  const codes = [...new Set(Object.values(categories).flat())].sort();
  return {
    faces: codes.map((code) => face(code, gone.includes(code) ? "2026-12-03T00:00:00Z" : null)),
    categories: Object.entries(categories).map(([code, faces], i) => ({ code, name: code, position: i, faces })),
    row: [],
    defaultFace: usual,
  };
}
const names = (faces: readonly CardFace[]): string[] => faces.map((f) => f.name);
const ALL = { plants: ["lily", "lily-night"], taiwan: ["island-ink", "island-gold"], animals: ["bear-v", "bear-side", "deer"] };

describe("which face goes where", () => {
  test("the first screen's card has the default face; the three in the fan and the small cards beside comments have theirs, as home.md writes", () => {
    const faces = exampleFaces(listOf(ALL, { usual: "lily" }));
    assert.equal(faces.defaultFace.name, "lily");
    assert.deepEqual(faces.fan.front, pictureFaceOf(face("bear-side")));
    assert.deepEqual(names([faces.fan.left, faces.fan.front, faces.fan.right]), [FAN_FACES.left, FAN_FACES.front, FAN_FACES.right]);
    assert.deepEqual(names([0, 1, 2, 3, 4].map(faces.comment)), ["island-ink", "bear-v", "deer", "island-ink", "bear-v"]);
    const written = copySection("home.md", "示意圖的卡面");
    for (const code of [...Object.values(FAN_FACES), ...COMMENT_FACES]) assert.ok(written.includes(`\`${code}\``), `home.md names ${code}`);
  });

  test("a face that is not listed, or no longer, is drawn as the default one; with no default, or one that is unlisted, as the one this site draws", () => {
    const some = exampleFaces(listOf({ plants: ["lily", "lily-night"], animals: ["bear-v", "bear-side"] }, { usual: "lily", gone: ["bear-side"] }));
    assert.deepEqual(names([some.fan.left, some.fan.front, some.fan.right]), ["lily-night", "lily", "lily"]);
    assert.deepEqual(names([0, 1, 2].map(some.comment)), ["lily", "bear-v", "lily"]);
    const drawn = exampleFaces(listOf({ plants: ["lily"], animals: ["bear-v"] }, { usual: "lily", gone: ["lily"] }));
    assert.equal(drawn.defaultFace, ISLAND_FACE);
    assert.deepEqual(names([drawn.fan.front, drawn.comment(0), drawn.comment(1)]), ["island", "island", "bear-v"]);
    for (const nothing of [listOf({}), null]) {
      const faces = exampleFaces(nothing);
      for (const f of [faces.defaultFace, faces.fan.left, faces.fan.front, faces.fan.right, faces.comment(0), ...faces.endRow(13)]) assert.equal(f, ISLAND_FACE);
      assert.equal(faces.endRow(13).length, 13);
    }
  });

  test("the row takes a listed face of each category in turn, from the card in the middle to the right, each once before any again, and no two neighbours are the same", () => {
    const all = exampleFaces(listOf(ALL, { usual: "lily" })).endRow(9);
    assert.deepEqual(names(all), ["lily-night", "island-gold", "bear-side", "deer", "lily", "island-ink", "bear-v", "lily-night", "island-gold"]);
    // An unlisted face has no turn, and one in two categories has one.
    assert.deepEqual(names(exampleFaces(listOf({ a: ["x", "y"], b: ["x", "z"] }, { gone: ["y"] })).endRow(4)), ["x", "z", "x", "z"]);
    // One in no category is listed all the same: after the others.
    const alone = listOf({ a: ["x", "y"] });
    assert.deepEqual(names(exampleFaces({ ...alone, categories: [{ ...alone.categories[0]!, faces: ["y"] }] }).endRow(3)), ["x", "y", "x"]);
    for (const categories of [ALL, { a: ["x", "y"], b: ["y", "x"] }, { a: ["x"], b: ["y"] }, { a: ["x", "y", "z"], b: ["z", "y", "x"] }]) {
      const row = names(exampleFaces(listOf(categories)).endRow(13));
      assert.ok(row.every((name, i) => i === 0 || name !== row[i - 1]), row.join(" "));
    }
    assert.deepEqual(names(exampleFaces(listOf({ a: ["x"] })).endRow(3)), ["x", "x", "x"], "one face is all there is");
  });
});

describe("the home page and /why with the list's faces", () => {
  let worker: TestWorker;
  let dark: Uint8Array;
  let light: Uint8Array;
  const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
  const fields = (code: string, ink: "dark" | "light", shade: boolean): Record<keyof FaceFields, unknown> => ({ code, name: code, credit: "島民證明提供", creditUrl: "", ink, shade, licence: "repository", political: false });
  before(async () => {
    worker = await startWorker();
    await worker.setVerifier("stand-in");
    [dark, light] = [await darkPicture(), await lightPicture()];
    await pagesWorld(worker, "2026-11-20", [r("2026-11-06", cardStarting(CARD_A), "threads:alice")]);
  });
  after(() => worker.close());
  const section = (page: string, kind: string): string => new RegExp(`<section class="${kind}">[\\s\\S]*?</section>`).exec(page)![0];
  const small = (html: string): string[] => [...html.matchAll(/<div class="proof-card[^"]*face-only"[^>]*>\n[\s\S]*?\n<\/div>/g)].map((m) => m[0]);

  test("with an empty list, every card has the face this site draws", async () => {
    const { page } = await getPage(worker, "/");
    assert.equal(page.split('class="proof-card face-island ink-dark').length - 1, 1 + 3 + 3 + 13);
    assert.ok(!page.includes("/face-img/"));
    const why = (await getPage(worker, "/why")).page;
    assert.deepEqual(small(why), Array(9).fill(cardFace().text));
  });

  test("each place has its face, in the face's own colour of words and with its shade or none; a face that is not listed is the default one; the pages are kept by a cache as before", async () => {
    assert.equal(await worker.faces.setCategory("plants", "花", 1, []), "done");
    assert.equal(await worker.faces.setCategory("animals", "動物", 2, []), "done");
    for (const [code, ink, shade, category] of [["lily", "dark", false, "plants"], ["lily-night", "light", true, "plants"], ["bear-side", "dark", true, "animals"], ["bear-v", "light", true, "animals"]] as const) {
      assert.equal((await worker.faces.list(fields(code, ink, shade), [category], ink === "dark" ? light : dark)).listed, true, code);
    }
    assert.equal(await worker.faces.setDefault("lily"), "done");
    const res = await worker.fetch("/");
    assert.equal(res.headers.get("Cache-Control"), "public, max-age=60");
    const page = await res.text();
    const [l, d] = [sha256(light), sha256(dark)];
    // The first screen's card has the default face, its picture asked for at once; the rest when they are about to be seen.
    assert.ok(section(page, "hero").includes(`<div class="proof-card face-picture ink-dark">\n<img class="face" src="/face-img/${l}.png" alt="">\n<p class="card-name">`));
    const fan = section(page, "tally");
    const inFan = (at: string): string => new RegExp(`<div class="${at}">\n(<div class="proof-card[\\s\\S]*?)<p class="card-name">`).exec(fan)![1]!;
    assert.equal(inFan("left"), `<div class="proof-card face-picture ink-light">\n<img class="face" loading="lazy" src="/face-img/${d}.png" alt="">\n<div class="shade"></div>\n`);
    assert.equal(inFan("front"), `<div class="proof-card face-picture ink-dark">\n<img class="face" loading="lazy" src="/face-img/${l}.png" alt="">\n<div class="shade"></div>\n`);
    assert.equal(inFan("right"), `<div class="proof-card face-picture ink-dark">\n<img class="face" loading="lazy" src="/face-img/${l}.png" alt="">\n`, "island-gold is not listed: the default face, which has no shade");
    const by = new Map((await worker.faces.now()).faces.map((f) => [f.code, cardFace(pictureFaceOf(f)).text]));
    assert.deepEqual(small(section(page, "reason")), [by.get("lily"), by.get("bear-v"), by.get("lily")], "island-ink and deer are not listed");
    // Card 6 of the 13, the one in the middle, is the first of the order.
    assert.deepEqual(small(section(page, "end")), Array.from({ length: 13 }, (_, i) => by.get(["lily", "bear-side", "lily-night", "bear-v"][(i + 2) % 4]!)));
    // /why has the same three, each comment its own in every thread.
    const threads = (await getPage(worker, "/why")).page.split('<div class="thread">').slice(1);
    assert.deepEqual(threads.map(small), [["lily"], ["lily", "lily", "bear-v"], ["lily", "bear-v", "lily", "bear-v", "lily"]].map((t) => t.map((code) => by.get(code))));
  });

  test("the part of a face a small card shows is a PNG kept by any cache for a year; one that is not there is the 404 page", async () => {
    const res = await worker.fetch(`/face-img/${sha256(dark)}.small.png`);
    assert.deepEqual([res.status, res.headers.get("Content-Type"), res.headers.get("Cache-Control")], [200, "image/png", "public, max-age=31536000, immutable"]);
    const png = await readFace(new Uint8Array(await res.arrayBuffer()), 440, 278);
    // The large spot of the test's picture is at 80% across and 55% down the card: in the part, and the field left of it.
    const at = (x: number, y: number): number[] => [...png.rgb.subarray((y * 440 + x) * 3, (y * 440 + x) * 3 + 3)];
    assert.deepEqual([at(287, 153), at(5, 270)], [[...DARK.spots], [...DARK.field]]);
    assert.equal((await worker.fetch(`/face-img/${"0".repeat(64)}.small.png`)).status, 404);
  });

  test("a face that is unlisted is no longer on the pages", async () => {
    assert.equal(await worker.faces.unlist("bear-v"), "done");
    // Two faces have the dark picture: with bear-v unlisted, every third card of the row has it, not every second.
    const shown = small(section((await getPage(worker, "/")).page, "end")).map((card) => card.includes(sha256(dark)));
    assert.deepEqual(shown, Array.from({ length: 13 }, (_, i) => i % 3 === 2));
    const threads = (await getPage(worker, "/why")).page.split('<div class="thread">').slice(1);
    assert.ok(threads.every((t) => small(t).length > 0 && !t.includes(sha256(dark))), "bear-v is the default face there now");
  });

  test("when the list cannot be read, both pages are there, with the face this site draws", async () => {
    await worker.faces.overload(true);
    try {
      for (const path of ["/", "/why"]) {
        const res = await worker.fetch(path);
        const page = await res.text();
        assert.equal(res.status, 200, path);
        assert.ok(page.includes(cardFace().text) && !page.includes("/face-img/"), path);
      }
    } finally {
      await worker.faces.overload(false);
    }
  });
});
