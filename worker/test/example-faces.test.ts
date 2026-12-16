// The faces of the example cards on the home page and /why
// (src/pages/example-faces.ts, #850): which face goes where, by a list of
// plain values; and the two pages through the Worker, with the list's faces,
// with some of them not there, with no list, and with a list that cannot be
// read. The pictures are the tests' own (test/face-pictures.ts).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { type Face, type FaceFields, type FacesNow, THUMBNAIL_HEIGHT, THUMBNAIL_WIDTH, faceSmallPath, faceThumbnailPath } from "../src/face-list.ts";
import { COMMENT_FACES, DECK_FACES, FAN_FACES, ROW_FACES, exampleFaces } from "../src/pages/example-faces.ts";
import { type CardFace, ISLAND_FACE, cardFace, pictureFaceOf } from "../src/pages/proof-card.ts";
import { readPng as readFace } from "../src/png-read.ts";
import { copySection } from "./copy.ts";
import { DARK, darkPicture, lightPicture } from "./face-pictures.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { getPage, pagesWorld, r, cardStarting, CARD_A } from "./pages.ts";

const face = (code: string, unlistedAt: string | null = null): Face => ({ code, name: code, credit: "島民證明", creditUrl: "", ink: "dark", shade: "none", licence: "repository", designer: "official", series: null, sha256: createHash("sha256").update(code).digest("hex"), listedAt: "2026-12-02T00:00:00Z", unlistedAt });
/** A list of these categories, its faces those named in them; `gone` are unlisted. */
function listOf(categories: Readonly<Record<string, readonly string[]>>, { usual = null, gone = [] }: { usual?: string | null; gone?: readonly string[] } = {}): FacesNow {
  const codes = [...new Set(Object.values(categories).flat())].sort();
  return {
    faces: codes.map((code) => face(code, gone.includes(code) ? "2026-12-03T00:00:00Z" : null)),
    categories: Object.entries(categories).map(([code, faces], i) => ({ code, name: code, description: "", position: i, faces })),
    row: [],
    defaultFace: usual,
    series: [],
    stopped: [],
    designerOrder: [],
  };
}
const names = (faces: readonly CardFace[]): string[] => faces.map((f) => f.name);
const ALL = { plants: ["lily", "lily-night"], taiwan: ["island-dark", "island-gold"], animals: ["p-bear-face", "p-turtle-2"] };

describe("which face goes where", () => {
  test("the first screen's card has the default face; the three in the fan and the small cards beside comments have theirs, as home.md writes", () => {
    const faces = exampleFaces(listOf(ALL, { usual: "lily" }));
    assert.equal(faces.defaultFace.name, "lily");
    assert.deepEqual(faces.fan.front, pictureFaceOf(face("p-bear-face")));
    assert.deepEqual(names([faces.fan.left, faces.fan.front, faces.fan.right]), [FAN_FACES.left, FAN_FACES.front, FAN_FACES.right]);
    assert.deepEqual(names([0, 1, 2, 3, 4].map(faces.comment)), ["island-dark", "p-bear-face", "p-turtle-2", "island-dark", "p-bear-face"]);
    const written = copySection("home.md", "示意圖的卡面");
    for (const code of [...Object.values(FAN_FACES), ...COMMENT_FACES]) assert.ok(written.includes(`\`${code}\``), `home.md names ${code}`);
  });

  test("the deck has seven faces from the top card down, as home.md writes them: its first three are the fan's, in front, right and left, and none is there twice", () => {
    const every = { all: [...new Set<string>([...DECK_FACES, "lily"])] };
    const faces = exampleFaces(listOf(every, { usual: "lily" }));
    assert.deepEqual(names(faces.deck), [...DECK_FACES]);
    assert.deepEqual(faces.deck.slice(0, 3), [faces.fan.front, faces.fan.right, faces.fan.left]);
    assert.deepEqual([DECK_FACES.length, new Set(DECK_FACES).size], [7, 7]);
    // home.md gives them in a row of its table, in this order.
    const line = copySection("home.md", "示意圖的卡面").split("\n").find((l) => l.includes("「現在有幾張」的那一疊卡"))!;
    assert.deepEqual([...line.split("`deck.js` 沒有載入時")[0]!.matchAll(/`([a-z-]+)`/g)].map((m) => m[1]), [...DECK_FACES]);
    // One that is not listed is the default face, like any other card; with no list, each is the one this site draws.
    const some = exampleFaces(listOf({ a: ["lily", "p-bear-face", "p-hsr", "p-cloudpeak"] }, { usual: "lily", gone: ["p-hsr"] }));
    assert.deepEqual(names(some.deck), ["p-bear-face", "lily", "lily", "lily", "lily", "lily", "p-cloudpeak"]);
    for (const nothing of [listOf({}), null]) assert.deepEqual(exampleFaces(nothing).deck, Array(7).fill(ISLAND_FACE));
  });

  test("a face that is not listed, or no longer, is drawn as the default one; with no default, or one that is unlisted, as the one this site draws", () => {
    const some = exampleFaces(listOf({ plants: ["lily", "lily-night"], animals: ["p-turtle-2", "p-bear-face"] }, { usual: "lily", gone: ["p-bear-face"] }));
    assert.deepEqual(names([some.fan.left, some.fan.front, some.fan.right]), ["lily-night", "lily", "lily"]);
    assert.deepEqual(names([0, 1, 2].map(some.comment)), ["lily", "lily", "p-turtle-2"]);
    const drawn = exampleFaces(listOf({ plants: ["lily"], animals: ["p-turtle-2"] }, { usual: "lily", gone: ["lily"] }));
    assert.equal(drawn.defaultFace, ISLAND_FACE);
    assert.deepEqual(names([drawn.fan.front, drawn.comment(0), drawn.comment(2)]), ["island", "island", "p-turtle-2"]);
    for (const nothing of [listOf({}), null]) {
      const faces = exampleFaces(nothing);
      for (const f of [faces.defaultFace, faces.fan.left, faces.fan.front, faces.fan.right, faces.comment(0), ...faces.endRow(13)]) assert.equal(f, ISLAND_FACE);
      assert.equal(faces.endRow(13).length, 13);
    }
  });

  test("the row is home.md's list of faces from left to right, whatever the categories are and however many cards are asked for; one that is not listed is left out, and with none of them listed the row is that many cards of the default face", () => {
    const line = copySection("home.md", "示意圖的卡面").split("\n").find((l) => l.includes("「結尾」那一排"))!;
    assert.deepEqual([...line.matchAll(/`([a-z0-9-]+)`/g)].map((m) => m[1]), [...ROW_FACES], "home.md names the row's faces, in order");
    assert.equal(ROW_FACES.length, 27);
    assert.equal(new Set(ROW_FACES).size, 27, "each face appears once");
    assert.ok(line.includes("由左到右二十七張"));
    // In the list's own order, not the categories': the same row from categories the other way round.
    const all = [...ROW_FACES];
    const catalog = listOf({ all });
    const mixed = { ...catalog, faces: catalog.faces.map((f, i) => i % 2 ? f : { ...f, series: "s-7k2q9fm4" }) };
    assert.deepEqual(names(exampleFaces(mixed).endRow(27)), all, "old assignments do not affect the home page");
    const ways: Readonly<Record<string, readonly string[]>>[] = [{ a: all }, { b: all.toReversed().slice(0, 9), a: all.toReversed().slice(9) }];
    for (const categories of ways) {
      for (const count of [1, 13, 40]) assert.deepEqual(names(exampleFaces(listOf(categories, { usual: "lily" })).endRow(count)), all);
    }
    // A face that is not listed, or no longer, has no card: the row is shorter, and no default face stands in for it.
    assert.deepEqual(names(exampleFaces(listOf(ALL, { usual: "lily", gone: ["island-gold"] })).endRow(13)), ["p-bear-face", "lily-night", "lily", "p-turtle-2", "island-dark"]);
    // With none of them listed, the default face as many times as asked; with no default, the one this site draws.
    assert.deepEqual(names(exampleFaces(listOf({ a: ["x", "y"] }, { usual: "x" })).endRow(3)), ["x", "x", "x"]);
    assert.deepEqual(exampleFaces(listOf({ a: ["x", "y"] })).endRow(2), [ISLAND_FACE, ISLAND_FACE]);
  });

  test("a card of the row shows the whole face, a small card beside a comment the part where its subject is: a picture's thumbnail and the part's own picture, the drawn face in the whole card's view and in the part's", () => {
    const picture = pictureFaceOf(face("lily"));
    const [whole, part] = [cardFace(picture, { whole: true }).text, cardFace(picture).text];
    assert.equal(whole, `<div class="proof-card face-picture ink-dark face-only" aria-hidden="true">\n<img class="face" loading="lazy" src="${faceThumbnailPath(picture.sha256)}" alt="">\n</div>`);
    assert.equal(part, whole.replace(faceThumbnailPath(picture.sha256), faceSmallPath(picture.sha256)));
    assert.equal(cardFace(picture, {}).text, part, "the part, unless the whole is asked for");
    // The face this site draws: the same drawing, seen whole or in part.
    const drawn = (card: string): string => / viewBox="([^"]*)"/.exec(card)![1]!;
    assert.deepEqual([drawn(cardFace(ISLAND_FACE, { whole: true }).text), drawn(cardFace().text)], ["0 0 856 540", "365 126 491 310"]);
    assert.equal(cardFace(ISLAND_FACE, { whole: true }).text.replace(/ viewBox="[^"]*"/, ""), cardFace().text.replace(/ viewBox="[^"]*"/, ""));
  });
});

describe("the home page and /why with the list's faces", () => {
  let worker: TestWorker;
  let dark: Uint8Array;
  let light: Uint8Array;
  const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
  const fields = (code: string, ink: "dark" | "light", shade: boolean): Partial<Record<keyof FaceFields, unknown>> => ({ code, name: code, credit: "島民證明", creditUrl: "", ink, shade, licence: "repository", designer: "official", series: null });
  before(async () => {
    worker = await startWorker();
    await worker.setVerifier("stand-in");
    [dark, light] = [await darkPicture(), await lightPicture()];
    // Many faces here share two pictures, as codes could before #1688: the pages are checked by hash.
    await worker.faces.sharePictures(true);
    await pagesWorld(worker, "2026-11-20", [r("2026-11-06", cardStarting(CARD_A), "threads:alice")]);
  });
  after(() => worker.close());
  const section = (page: string, kind: string): string => new RegExp(`<section class="${kind}">[\\s\\S]*?</section>`).exec(page)![0];
  const small = (html: string): string[] => [...html.matchAll(/<div class="proof-card[^"]*face-only"[^>]*>\n[\s\S]*?\n<\/div>/g)].map((m) => m[0]);

  test("with an empty list, every card has the face this site draws", async () => {
    const { page } = await getPage(worker, "/");
    // The first screen's, the deck's seven, the three beside comments, and the row's 13 of the default face.
    assert.equal(page.split('class="proof-card face-island ink-dark').length - 1, 1 + 7 + 3 + 13);
    assert.equal(small(section(page, "end")).length, 13);
    assert.ok(!page.includes("/face-img/"));
    const why = (await getPage(worker, "/why")).page;
    assert.deepEqual(small(why), Array(9).fill(cardFace().text));
  });

  test("each place has its face, in the face's own colour of words and with its shade or none; a face that is not listed is the default one; the pages are kept by a cache as before", async () => {
    assert.equal(await worker.faces.setCategory("plants", "花", 1, []), "done");
    assert.equal(await worker.faces.setCategory("animals", "動物", 2, []), "done");
    for (const [code, ink, shade, category] of [["lily", "dark", false, "plants"], ["lily-night", "light", true, "plants"], ["p-bear-face", "dark", true, "animals"], ["p-turtle-2", "light", true, "animals"]] as const) {
      assert.equal((await worker.faces.list(fields(code, ink, shade), [category], ink === "dark" ? light : dark)).listed, true, code);
    }
    assert.equal(await worker.faces.setDefault("lily"), "done");
    const res = await worker.fetch("/");
    assert.equal(res.headers.get("Cache-Control"), "public, max-age=60, must-revalidate");
    const page = await res.text();
    const [l, d] = [sha256(light), sha256(dark)];
    // The first screen's card has the default face, its picture asked for at once; the rest when they are about to be seen.
    assert.ok(section(page, "hero").includes(`<div class="proof-card face-picture ink-dark">\n<img class="face" src="/face-img/${l}.png" alt="">\n<p class="card-name">`));
    const fan = section(page, "tally");
    const inFan = (at: string): string => new RegExp(`<div class="${at}">(<div class="proof-card[\\s\\S]*?)<p class="card-name">`).exec(fan)![1]!;
    assert.equal(inFan("left"), `<div class="proof-card face-picture ink-light">\n<img class="face" loading="lazy" src="/face-img/${d}.png" alt="">\n<div class="shade"></div>\n`);
    assert.equal(inFan("front"), `<div class="proof-card face-picture ink-dark">\n<img class="face" loading="lazy" src="/face-img/${l}.png" alt="">\n`, "ink words: no shade, though the face is set to have one");
    assert.equal(inFan("right"), `<div class="proof-card face-picture ink-dark">\n<img class="face" loading="lazy" src="/face-img/${l}.png" alt="">\n`, "island-gold is not listed: the default face, which has no shade");
    // The four cards under the fan's three have faces that are not listed: the default one.
    assert.deepEqual([...fan.matchAll(/<img class="face" loading="lazy" src="\/face-img\/([0-9a-f]{64})\.png" alt="">/g)].map((m) => m[1]), [l, l, d, l, l, l, l]);
    const listed = (await worker.faces.now()).faces;
    const by = new Map(listed.map((f) => [f.code, cardFace(pictureFaceOf(f)).text]));
    const whole = new Map(listed.map((f) => [f.code, cardFace(pictureFaceOf(f), { whole: true }).text]));
    assert.deepEqual(small(section(page, "reason")), [by.get("lily"), by.get("p-bear-face"), by.get("p-turtle-2")], "island-dark is not listed");
    // The row: the faces of its list that are listed, in the list's order, each whole.
    assert.deepEqual(small(section(page, "end")), ["p-bear-face", "lily-night", "lily", "p-turtle-2"].map((code) => whole.get(code)));
    // /why has the same three, each comment its own in every thread.
    const threads = (await getPage(worker, "/why")).page.split('<div class="thread">').slice(1);
    assert.deepEqual(threads.map(small), [["p-turtle-2"], ["lily", "p-turtle-2", "p-bear-face"], ["lily", "p-bear-face", "p-turtle-2", "p-bear-face", "p-turtle-2"]].map((t) => t.map((code) => by.get(code))));
  });

  test("the part of a face a small card shows is a PNG cached for one day; one that is not there is the 404 page", async () => {
    const res = await worker.fetch(`/face-img/${sha256(dark)}.small.png`);
    assert.deepEqual([res.status, res.headers.get("Content-Type"), res.headers.get("Cache-Control")], [200, "image/png", "public, max-age=86400, must-revalidate"]);
    const png = await readFace(new Uint8Array(await res.arrayBuffer()), 440, 278);
    // The large spot of the test's picture is at 80% across and 55% down the card: in the part, and the field left of it.
    const at = (x: number, y: number): number[] => [...png.rgb.subarray((y * 440 + x) * 3, (y * 440 + x) * 3 + 3)];
    assert.deepEqual([at(287, 153), at(5, 270)], [[...DARK.spots], [...DARK.field]]);
    assert.equal((await worker.fetch(`/face-img/${"0".repeat(64)}.small.png`)).status, 404);
  });

  test("the whole face a card of the row shows is the list's thumbnail of it: a PNG cached for one day", async () => {
    const res = await worker.fetch(faceThumbnailPath(sha256(dark)));
    assert.deepEqual([res.status, res.headers.get("Content-Type"), res.headers.get("Cache-Control")], [200, "image/png", "public, max-age=86400, must-revalidate"]);
    const png = await readFace(new Uint8Array(await res.arrayBuffer()), THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT);
    // The whole picture: its field at the top left corner, which the part a small card shows does not reach.
    assert.deepEqual([...png.rgb.subarray(0, 3)], [...DARK.field]);
  });

  test("a face that is unlisted is no longer on the pages", async () => {
    const shown = async (): Promise<boolean[]> => small(section((await getPage(worker, "/")).page, "end")).map((card) => card.includes(sha256(dark)));
    assert.deepEqual(await shown(), [false, true, false, true], "lily-night's and p-turtle-2's are the dark picture");
    assert.equal(await worker.faces.ban("p-turtle-2"), "done");
    // It leaves the row, and no default face in its place: the one dark picture left is lily-night's.
    assert.deepEqual(await shown(), [false, true, false]);
    const threads = (await getPage(worker, "/why")).page.split('<div class="thread">').slice(1);
    assert.ok(threads.every((t) => small(t).length > 0 && !t.includes(sha256(dark))), "p-turtle-2 is the default face there now");
    // Another of the row unlisted: the row is two cards.
    assert.equal(await worker.faces.ban("lily-night"), "done");
    assert.deepEqual(await shown(), [false, false]);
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
