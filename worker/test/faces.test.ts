// The list of faces (src/faces.ts; README.md, "卡面的清單"), through the
// Worker: listing a face and what is refused, the picture and the public
// list file in the data bucket, the page of a card and its link preview
// drawn with a face, unlisting and listing again, the default face, and that
// the list is no part of the proof log. The pictures are the tests' own
// (test/face-pictures.ts). The card and its drawing by themselves are
// test/face-card.test.ts; the admin's page of faces is test/admin.test.ts.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, describe, test, type TestContext } from "node:test";
import { CHECK_ACCOUNTS, CONTRAST_LEAST } from "../src/face-check.ts";
import { FACES_CACHE, FACES_KEY, FACES_TYPE, FACE_CACHE, FACE_HEIGHT, FACE_MOST_BYTES, FACE_WIDTH, type FaceFields, archivedFaceKey, PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH, faceKey, facePageCopyKey, facesOfLines } from "../src/face-list.ts";
import { DRAWING } from "../src/pages/card-image.ts";
import { readPng as readFace } from "../src/png-read.ts";
import { DARK, darkPicture, encodePng, lightPicture, smallPicture } from "./face-pictures.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { CARD_A, cardStarting, cardVersion, getPage, pagesWorld, r } from "./pages.ts";
import { block, copyLines, copySection, notOnPage, wantLines } from "./copy.ts";
import { readPng } from "./png.ts";
import { freshProofLog } from "./records.ts";
import { assertSameBytes } from "./same-bytes.ts";
import { REVIEW_TERMS_SHA256 } from "../src/studio-listing.ts";

let worker: TestWorker;
let dark: Uint8Array;
let light: Uint8Array;
before(async () => {
  worker = await startWorker();
  await worker.setVerifier("stand-in");
  [dark, light] = [await darkPicture(), await lightPicture()];
  // The suites below list many faces of these two pictures, as codes could
  // before #1688; that a new code cannot take a picture is tested on workers of their own.
  await worker.faces.sharePictures(true);
  assert.equal(await worker.faces.setCategory("animals", "動物", 1, []), "done");
  assert.equal(await worker.faces.setCategory("plants", "植物", 2, []), "done");
});
after(() => worker.close());

const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const fields = (code: string, more: Partial<Record<keyof FaceFields, unknown>> = {}): Record<string, unknown> => ({ code, name: "測試的卡面", credit: "島民證明提供", creditUrl: "", ink: "light", shade: true, licence: "repository", designer: "official", series: null, ...more });
const faceFiles = async (): Promise<string[]> => (await worker.files("faces/")).map((f) => f.key);
const listFile = async (from = worker): Promise<string> => new TextDecoder().decode((await from.files(FACES_KEY))[0]?.bytes ?? new Uint8Array());
/** The version of the link preview of a card drawn with the face `face`. */
const versionOf = (face: string, account: string, checked: string, ordinal: number): string => createHash("sha256").update(`iamreal card image ${DRAWING}\nface ${face}\naccount ${account}\nchecked ${checked}\nordinal ${ordinal}\nover none\n`).digest("hex").slice(0, 12);

test("an update cannot change the original picture, appearance, designer or licence, even on relisting", () => {
  const code = "d-7k2q9fm4";
  const list = { time: "2026-12-02T00:00:00Z", action: "list", code, name: "甲", series: null,
    designer: "ds-7k2q9fm4", licence: "face-terms", sha256: "1".repeat(64), ink: "light", shade: true };
  const update = { time: "2026-12-03T00:00:00Z", action: "update", code, name: "乙", series: null };
  const relist = { ...list, time: "2026-12-04T00:00:00Z", shade: "standard" };
  const first = JSON.stringify(list) + "\n";
  const updated = first + JSON.stringify(update) + "\n";
  const [face] = facesOfLines(first);
  assert.deepEqual(facesOfLines(updated), [{ ...face, name: "乙" }]);
  assert.deepEqual(facesOfLines(updated + JSON.stringify(relist)), [{ ...face, name: "乙", listedAt: relist.time }]);

  for (const change of [{ sha256: "2".repeat(64) }, { ink: "dark" }, { shade: "deep" }, { designer: "ds-0000zzzz" }, { licence: "repository" }]) {
    assert.throws(() => facesOfLines(updated + JSON.stringify({ ...relist, ...change })), /line 3.*other fields/, JSON.stringify(change));
    assert.throws(() => facesOfLines(first + JSON.stringify({ ...update, ...change })), /line 2.*update/, JSON.stringify(change));
  }
  assert.throws(() => facesOfLines(updated + JSON.stringify({ ...relist, name: "乙" })), /line 3.*other fields/);
  for (const invalid of [{ name: "" }, { name: "甲".repeat(41) }, { name: undefined }, { series: undefined }, { time: undefined }, { credit: "@alice" }]) {
    assert.throws(() => facesOfLines(first + JSON.stringify({ ...update, ...invalid })), /line 2/);
  }
});

test("a failed measurement refuses a studio listing without publishing anything", async t => {
  const own = await startWorker();
  t.after(() => own.close());
  await own.faces.setCategory("animals", "動物", 1, []);
  assert.equal((await own.fetch("/__test/faces/fail-measurement", { method: "PUT" })).status, 204);
  const result = await own.faces.listForStudio({
    id: "1".repeat(32), code: null, name: "黑熊", threads: "alice", ink: "light", shade: true,
    designer: "ds-7k2q9fm4", categories: ["animals"], terms: REVIEW_TERMS_SHA256, picture: dark,
  });
  assert.deepEqual(result, { came: "refused", why: "contrast" });
  assert.deepEqual(await own.files("faces/"), []);
});

async function listedBear(t: TestContext): Promise<TestWorker> {
  const own = await startWorker();
  t.after(() => own.close());
  await own.faces.setCategory("animals", "動物", 1, []);
  assert.equal((await own.faces.list(fields("bear"), ["animals"], dark)).listed, true);
  return own;
}

test("a failed measurement keeps an unlisted face and its files private", async t => {
  const own = await listedBear(t);
  assert.equal(await own.faces.ban("bear"), "done");
  const history = await own.files(FACES_KEY);
  assert.equal((await own.fetch("/__test/faces/fail-measurement", { method: "PUT" })).status, 204);
  assert.deepEqual(await own.faces.unban("bear"), { why: "contrast" });
  assert.deepEqual(await own.files("faces/"), history, "only the unchanged listing history is public");
});

/** Use unfiltered rows instead of the Worker's Sub filter, optionally changing one channel of one pixel. */
function legacyCopy(bytes: Uint8Array, { changePixel = false } = {}): Uint8Array {
  const { width, height, rgb } = readPng(bytes);
  if (changePixel) rgb[0] = rgb[0]! ^ 1;
  const rows = Array.from({ length: height }, (_, y) => rgb.subarray(y * width * 3, (y + 1) * width * 3));
  return encodePng({ width, height, colourType: 2, rows });
}

async function installLegacyCopy(own: TestWorker) {
  const sha = sha256(dark);
  const key = facePageCopyKey(sha);
  const page = (await own.files(key))[0]!;
  const old = legacyCopy(page.bytes);
  assert.notEqual(sha256(old), sha256(page.bytes));
  assert.equal(page.cacheControl, FACE_CACHE);
  await own.putFile(key, old, page.cacheControl, page.contentType);
  return { sha, key, page, old };
}

test("a differently encoded page copy permits unlisting and relisting the original face", async t => {
  const own = await listedBear(t);
  const { sha, key, page, old } = await installLegacyCopy(own);
  const codes = async () => {
    const list = await (await own.fetch("/api/v1/faces")).json() as { faces: { code: string }[] };
    return list.faces.map(f => f.code);
  };
  const before = await listFile(own);
  assert.ok(before.length > 0);
  assert.deepEqual(await codes(), ["bear"]);
  assert.equal(await own.faces.ban("bear"), "done");
  const after = await listFile(own);
  assert.ok(after.startsWith(before));
  assert.deepEqual(JSON.parse(after.slice(before.length)), { action: "unlist", code: "bear", time: facesOfLines(after)[0]!.unlistedAt });
  assert.deepEqual(await codes(), []);
  assert.deepEqual(await own.files("faces/" + sha), []);
  assert.equal((await own.fetch("/face-img/" + sha + ".png")).status, 404);
  const archive = await own.connectionLog();
  assertSameBytes(archive.find(f => f.key === archivedFaceKey(faceKey(sha)))?.bytes, dark);
  assertSameBytes(archive.find(f => f.key === archivedFaceKey(key))?.bytes, page.bytes);

  // The encoder can also change while the face is unlisted.
  await own.putInConnectionLogBucket(archivedFaceKey(key), old, "image/png");
  assert.equal(await own.faces.unban("bear"), "done");
  assert.deepEqual(await codes(), ["bear"]);
  assertSameBytes((await own.files(faceKey(sha)))[0]!.bytes, dark);
  assertSameBytes((await own.files(key))[0]!.bytes, page.bytes);
});

test("relisting a shared face refreshes a differently encoded public copy even with current cache headers", async t => {
  const own = await listedBear(t);
  await own.faces.sharePictures(true); // Two codes that shared a picture before #1688.
  assert.equal((await own.faces.list(fields("owl"), ["animals"], dark)).listed, true);
  await own.faces.sharePictures(false);
  const { sha, key, page, old } = await installLegacyCopy(own);
  assert.equal(await own.faces.ban("bear"), "done");
  assert.equal(sha256((await own.files(key))[0]!.bytes), sha256(old), "owl still uses the public copy");
  assert.equal(await own.faces.unban("bear"), "done");
  assert.equal(sha256((await own.files(key))[0]!.bytes), sha256(page.bytes));
  assert.equal(sha256((await own.files(faceKey(sha)))[0]!.bytes), sha);
});

test("missing cache and content type metadata do not prevent unlisting", async t => {
  const own = await listedBear(t);
  const prefix = "faces/" + sha256(dark);
  for (const file of await own.files(prefix)) await own.putFile(file.key, file.bytes);
  assert.equal(await own.faces.ban("bear"), "done");
  assert.deepEqual(await own.files(prefix), []);
  assert.equal(await own.faces.unban("bear"), "done");
  for (const file of await own.files(prefix)) assert.equal(file.cacheControl, FACE_CACHE);
});

test("a missing or wrong original and a one-pixel page mismatch stop unlisting before any write", async t => {
  const own = await listedBear(t);
  const sha = sha256(dark);
  const original = faceKey(sha);
  const page = facePageCopyKey(sha);
  const copy = (await own.files(page))[0]!.bytes;
  const wrong = legacyCopy(copy, { changePixel: true });
  const refused = async (key: string, reason: string) => {
    const before = await own.files("faces/");
    const privateFiles = await own.connectionLog();
    const start = own.logLines().length;
    assert.equal(await own.faces.ban("bear"), "picture_not_moved");
    assert.deepEqual(await own.files("faces/"), before);
    assert.deepEqual(await own.connectionLog(), privateFiles);
    const logs = own.logLines().slice(start).filter(line => line.includes("face_picture_not_moved"));
    assert.ok(logs.some(line => line.includes(key) && line.includes(reason)), logs.join("\n"));
  };
  await own.deleteFile(original);
  await refused(original, "missing_original");
  await own.putFile(original, legacyCopy(dark));
  await refused(original, "hash_mismatch");
  await own.putFile(original, dark);
  await own.putFile(page, "not a PNG");
  await refused(page, "decode_page");
  await own.putFile(page, wrong);
  await refused(page, "pixel_mismatch");
  await own.putFile(page, copy);
  await own.putInConnectionLogBucket(archivedFaceKey(original), light, "image/png");
  await refused(archivedFaceKey(original), "hash_mismatch");
  await own.deleteInConnectionLogBucket(archivedFaceKey(original));
  await own.putInConnectionLogBucket(archivedFaceKey(page), wrong, "image/png");
  await refused(archivedFaceKey(page), "pixel_mismatch");
});

test("a new code cannot take a picture another face has, listed or not, nor two codes one picture at once; its own code comes back (#1688)", async () => {
  const own = await startWorker();
  try {
    await own.faces.setCategory("animals", "動物", 1, []);
    const picture = await darkPicture();
    assert.equal((await own.faces.list(fields("first"), ["animals"], picture)).listed, true);
    const before = await listFile(own);
    const files = (await own.files("faces/")).map(f => f.key);
    for (const more of [{}, { name: "別的名字" }, { shade: false }, { code: "" }]) {
      assert.deepEqual(await own.faces.list(fields("second", more), ["animals"], picture), { listed: false, why: "picture_taken" }, JSON.stringify(more));
    }
    assert.equal(await listFile(own), before);
    assert.deepEqual((await own.files("faces/")).map(f => f.key), files);
    assert.equal(await own.faces.ban("first"), "done");
    assert.deepEqual(await own.faces.list(fields("second"), ["animals"], picture), { listed: false, why: "picture_taken" }, "an unlisted face keeps its picture");
    assert.equal(await own.faces.unban("first"), "done");
    const other = await darkPicture();
    const results = await Promise.all(["third", "fourth"].map(code => own.faces.list(fields(code), ["animals"], other)));
    assert.equal(results.filter(r => r.listed).length, 1, "two codes listing one picture at once get one face");
    assert.deepEqual(results.find(r => !r.listed), { listed: false, why: "picture_taken" });

    // Broken off after the line was appended and before the row was written: the line holds the picture for its own code.
    const interrupted = await darkPicture();
    await own.faces.failWrites("unconfirmed");
    try {
      assert.equal((await own.faces.list(fields("fifth"), ["animals"], interrupted)).listed, false);
    } finally {
      await own.faces.failWrites(false);
    }
    assert.ok(!(await own.faces.now()).faces.some(f => f.code === "fifth") && (await listFile(own)).includes('"code":"fifth"'), "a line without its row");
    assert.deepEqual(await own.faces.list(fields("sixth"), ["animals"], interrupted), { listed: false, why: "picture_taken" });
    assert.equal((await own.faces.list(fields("fifth"), ["animals"], interrupted)).listed, true, "its own code, asked again, is listed");
  } finally {
    await own.close();
  }
});

test("the last unlisting of a shared picture removes all of its public URLs; relisting restores the same bytes", async () => {
  const own = await startWorker();
  try {
    await own.faces.setCategory("animals", "動物", 1, []);
    const codes = ["first", "second"];
    // Two codes that shared a picture before #1688.
    await own.faces.sharePictures(true);
    for (const code of codes) assert.equal((await own.faces.list(fields(code), ["animals"], dark)).listed, true);
    await own.faces.sharePictures(false);
    const sha = sha256(dark);
    const keys = [faceKey(sha), facePageCopyKey(sha)];
    const paths = [`/face-img/${sha}.png`, `/face-img/${sha}.360.png`, `/face-img/${sha}.small.png`];
    const before = await own.files(`faces/${sha}`);
    for (const path of paths) {
      const response = await own.fetch(path);
      assert.equal(response.status, 200, path);
      await response.arrayBuffer();
    }
    assert.equal(await own.faces.ban(codes[0]!), "done");
    assert.equal((await own.files(`faces/${sha}`)).length, 2);
    await own.faces.failWrites("unconfirmed");
    assert.equal(await own.faces.ban(codes[1]!), "not_written");
    const history = (await own.files(FACES_KEY))[0]!.bytes;
    assert.match(new TextDecoder().decode(history), /"action":"unlist","code":"second"/);
    await own.faces.failWrites("delete");
    assert.equal(await own.faces.ban(codes[1]!), "picture_not_moved", "the retry recovers the committed unlisting");
    assert.ok(own.logLines().some(line => line.includes("delete_public") && line.includes(sha)));
    for (const path of paths) assert.equal((await own.fetch(path)).status, 404, path);
    assert.equal((await own.files(`faces/${sha}`)).length, 2);
    await own.faces.failWrites(false);
    assert.equal(await own.faces.ban(codes[1]!), "done");
    assert.deepEqual((await own.files(FACES_KEY))[0]!.bytes, history, "a retry does not duplicate the unlist line");
    assert.equal((await own.files(`faces/${sha}`)).length, 0);
    const archived = await own.connectionLog();
    for (const key of keys) {
      assertSameBytes(archived.find((file) => file.key === archivedFaceKey(key))?.bytes, before.find((file) => file.key === key)?.bytes, key);
    }
    for (const path of paths) assert.equal((await own.fetch(path)).status, 404, path);
    assert.equal(await own.faces.unban(codes[0]!), "done");
    for (const key of keys) {
      const [restored] = await own.files(key);
      assertSameBytes(restored?.bytes, before.find((file) => file.key === key)?.bytes, key);
    }
    assert.equal(sha256((await own.files(keys[0]))[0]!.bytes), sha);
    for (const path of paths) assert.equal((await own.fetch(path)).status, 200, path);
  } finally {
    await own.close();
  }
});

test("the hourly schedule withdraws previously unlisted pictures and updates the cache metadata of listed ones", async () => {
  const own = await startWorker();
  try {
    await own.faces.setCategory("animals", "動物", 1, []);
    const old = "public, max-age=31536000, immutable";
    const listed = sha256(light);
    const withdrawn = sha256(dark);
    assert.equal((await own.faces.list(fields("withdrawn"), ["animals"], dark)).listed, true);
    assert.equal((await own.faces.list(fields("listed", { ink: "dark", shade: false }), ["animals"], light)).listed, true);
    const pictures = await own.files("faces/");
    assert.equal(await own.faces.ban("withdrawn"), "done");
    for (const file of pictures) {
      if (file.contentType === "image/png") await own.putFile(file.key, file.bytes, old, file.contentType);
    }
    assert.equal((await own.fetch(`/face-img/${withdrawn}.png`)).status, 404, "the site checks the listing before the bucket");
    await own.runSchedule();
    assert.equal((await own.files(`faces/${withdrawn}`)).length, 0, own.logLines().join("\n"));
    const publicPictures = await own.files(`faces/${listed}`);
    assert.equal(publicPictures.length, 2);
    for (const picture of publicPictures) {
      assert.equal(picture.cacheControl, "public, max-age=86400, must-revalidate");
      assertSameBytes(picture.bytes, pictures.find((file) => file.key === picture.key)?.bytes, picture.key);
    }
  } finally {
    await own.close();
  }
});

describe("listing a face", () => {
  test("a face that passes is listed: its picture in the data bucket under its SHA-256, byte for byte, the copy the pages show beside it, a line in the public list file, and the list the lines come to is the list", async () => {
    await worker.setClock(new Date("2026-12-02T03:04:05.678Z"));
    const listing = await worker.faces.list(fields("black-bear", { name: "台灣黑熊", creditUrl: "https://example.com/bear" }), ["animals"], dark);
    const sha = sha256(dark);
    assert.deepEqual(listing, { listed: true, face: { code: "black-bear", name: "台灣黑熊", credit: "島民證明提供", creditUrl: "https://example.com/bear", ink: "light", shade: "standard", licence: "repository", designer: "official", series: null, sha256: sha, listedAt: "2026-12-02T03:04:05Z", unlistedAt: null } });
    const files = await worker.files("faces/");
    assert.deepEqual(files.map((f) => f.key).sort(), [faceKey(sha), facePageCopyKey(sha), FACES_KEY].sort());
    const original = files.find((f) => f.key === faceKey(sha))!;
    assert.equal(faceKey(sha), `faces/${sha}.png`);
    assertSameBytes(original.bytes, dark, "the picture as it was uploaded");
    assert.deepEqual([original.cacheControl, original.contentType], [FACE_CACHE, "image/png"]);
    const copy = files.find((f) => f.key === facePageCopyKey(sha))!;
    const read = await readFace(copy.bytes, PAGE_COPY_WIDTH, PAGE_COPY_HEIGHT);
    assert.deepEqual([read.width, read.height], [1200, 757]);
    assert.deepEqual([...read.rgb.subarray(0, 3)], [...DARK.field], "the copy is the picture, smaller");
    const file = files.find((f) => f.key === FACES_KEY)!;
    assert.deepEqual([file.cacheControl, file.contentType], [FACES_CACHE, FACES_TYPE]);
    assert.equal(new TextDecoder().decode(file.bytes), `${JSON.stringify({ time: "2026-12-02T03:04:05Z", action: "list", code: "black-bear", name: "台灣黑熊", credit: "島民證明提供", credit_url: "https://example.com/bear", ink: "light", shade: "standard", sha256: sha, licence: "repository", designer: "official", series: null })}\n`);
    const now = await worker.faces.now();
    assert.deepEqual(facesOfLines(await listFile()), now.faces);
    assert.deepEqual(now.categories, [{ code: "animals", name: "動物", description: "", position: 1, faces: ["black-bear"] }, { code: "plants", name: "植物", description: "", position: 2, faces: [] }]);
  });

  test("what does not pass is not listed, and the answer says which check: the fields, the code, the categories, the picture", async () => {
    const [filesBefore, linesBefore, facesBefore] = [await faceFiles(), await listFile(), (await worker.faces.now()).faces];
    const refused = async (f: Record<string, unknown>, categories: string[], picture: Uint8Array): Promise<string> => {
      const listing = await worker.faces.list(f, categories, picture);
      assert.equal(listing.listed, false);
      return listing.listed ? "" : listing.why;
    };
    const without = (key: string): Record<string, unknown> => Object.fromEntries(Object.entries(fields("fresh")).filter(([k]) => k !== key));
    // The fields: each must be there, in its form.
    for (const code of ["Bear", "a b", "-a", "ds-", "x".repeat(12), "island"]) assert.equal(await refused(fields(code), ["animals"], dark), "code", JSON.stringify(code));
    assert.equal(await refused(fields("fresh", { name: "" }), ["animals"], dark), "name");
    assert.equal(await refused(fields("fresh", { name: "字".repeat(41) }), ["animals"], dark), "name");
    assert.equal(await refused(fields("fresh", { name: "兩\n行" }), ["animals"], dark), "name");
    assert.equal(await refused(fields("fresh", { credit: " " }), ["animals"], dark), "credit");
    for (const url of ["http://example.com/", "https://user:pass@example.com/", "javascript:alert(1)", "example.com"]) assert.equal(await refused(fields("fresh", { creditUrl: url }), ["animals"], dark), "credit_url", url);
    assert.equal(await refused(fields("fresh", { ink: "white" }), ["animals"], dark), "ink");
    assert.equal(await refused(fields("fresh", { shade: "yes" }), ["animals"], dark), "shade");
    assert.equal(await refused(without("licence"), ["animals"], dark), "licence", "no licence");
    assert.equal(await refused(fields("fresh", { licence: "cc0" }), ["animals"], dark), "licence");
    // The code and the categories.
    assert.equal(await refused(fields("black-bear"), ["animals"], light), "code_taken");
    assert.equal(await refused(fields("fresh"), [], dark), "categories", "in no category");
    assert.equal(await refused(fields("fresh"), ["animals", "nowhere"], dark), "categories", "a category that is not there");
    // The picture.
    assert.equal(await refused(fields("fresh"), ["animals"], new Uint8Array(FACE_MOST_BYTES + 1)), "too_large");
    assert.equal(await refused(fields("fresh"), ["animals"], new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Uint8Array(64)])), "not_png");
    assert.equal(await refused(fields("fresh"), ["animals"], await smallPicture()), "size", "1712 by 1080");
    assert.deepEqual([FACE_WIDTH, FACE_HEIGHT], [2022, 1276]);
    // The words' contrast: white words on a light picture with no shade, and what was measured.
    const faint = await worker.faces.list(fields("fresh", { shade: false }), ["animals"], light);
    assert.ok(!faint.listed && faint.why === "contrast");
    assert.deepEqual(faint.contrasts!.map((c) => c.block), ["mark", "name", "ordinal", "signed", "say", "account"]);
    assert.ok(faint.contrasts!.every((c) => c.contrast < CONTRAST_LEAST && (CHECK_ACCOUNTS as readonly string[]).includes(c.account)));
    assert.deepEqual([await faceFiles(), await listFile(), (await worker.faces.now()).faces], [filesBefore, linesBefore, facesBefore], "nothing was stored, written or listed");
  });

  test("ink words on a light picture; a second face of a picture that is there already keeps the file as it was; each of the three licences is in the face's line as it was given", async () => {
    const uploaded = (await worker.files(faceKey(sha256(dark))))[0]!.uploaded;
    assert.equal((await worker.faces.list(fields("sika-deer", { ink: "dark", shade: false, licence: "face-terms" }), ["animals", "plants"], light)).listed, true);
    // A face this project provides, its picture for this service's use only (#943).
    assert.equal((await worker.faces.list(fields("black-deer", { licence: "iamreal-only" }), ["plants"], dark)).listed, true);
    assert.deepEqual((await worker.files(faceKey(sha256(dark))))[0]!.uploaded, uploaded, "the file of a picture is written once");
    const now = await worker.faces.now();
    assert.deepEqual(now.categories.map((c) => [c.code, c.faces]), [["animals", ["black-bear", "sika-deer"]], ["plants", ["sika-deer", "black-deer"]]]);
    assert.deepEqual(facesOfLines(await listFile()), now.faces);
    assert.deepEqual(now.faces.map((f) => [f.code, f.licence]), [["black-bear", "repository"], ["black-deer", "iamreal-only"], ["sika-deer", "face-terms"]]);
    assert.ok((await listFile()).includes('"code":"black-deer"') && (await listFile()).split("\n").find((l) => l.includes('"code":"black-deer"'))!.includes('"licence":"iamreal-only"'));
    assert.deepEqual(now.faces.find((f) => f.code === "sika-deer"), { ...fields("sika-deer", { ink: "dark", shade: "none", licence: "face-terms" }), sha256: sha256(light), listedAt: "2026-12-02T03:04:05Z", unlistedAt: null });
  });

  test("the line is written first: a face whose line cannot be written is not listed; one whose line was written although the write failed is", async () => {
    const before = await listFile();
    await worker.faces.failWrites("before");
    try {
      assert.deepEqual(await worker.faces.list(fields("not-written"), ["animals"], dark), { listed: false, why: "not_written" });
      assert.equal(await worker.faces.ban("black-deer"), "not_written");
    } finally {
      await worker.faces.failWrites(false);
    }
    assert.equal(await listFile(), before);
    assert.equal((await worker.faces.now()).faces.find((f) => f.code === "black-deer")!.unlistedAt, null);
    await worker.faces.failWrites("after");
    try {
      assert.equal((await worker.faces.list(fields("written"), ["animals"], dark)).listed, true);
    } finally {
      await worker.faces.failWrites(false);
    }
    assert.deepEqual(facesOfLines(await listFile()), (await worker.faces.now()).faces);
  });

  test("a line that is in the file although its face is not in the list holds its code: the same face lists it, another is refused", async () => {
    const phantom = { time: "2026-12-02T03:00:00Z", action: "list", code: "phantom", name: "測試的卡面", credit: "島民證明提供", credit_url: "", ink: "light", shade: true, sha256: sha256(dark), licence: "repository", designer: "official", series: null };
    await worker.putFile(FACES_KEY, `${await listFile()}${JSON.stringify(phantom)}\n`, FACES_CACHE, FACES_TYPE);
    const published = await listFile();
    assert.deepEqual(await worker.faces.list(fields("phantom", { name: "另一個名稱" }), ["animals"], dark), { listed: false, why: "code_taken" });
    assert.deepEqual(await worker.faces.list(fields("phantom", { ink: "dark", shade: false }), ["animals"], light), { listed: false, why: "code_taken" });
    assert.equal((await worker.faces.list(fields("phantom"), ["animals"], dark)).listed, true);
    assert.equal(await listFile(), published, "recovering the official listing does not append a second line");
    assert.deepEqual(facesOfLines(await listFile()), (await worker.faces.now()).faces);
  });

  test("the settings beside the list: every listed face stays in a category, and a setting names only faces of the list", async () => {
    assert.equal(await worker.faces.removeCategory("animals"), "face_without_category", "black-bear is in no other");
    assert.equal(await worker.faces.setCategory("animals", "動物", 1, ["sika-deer"]), "face_without_category");
    assert.equal(await worker.faces.setCategory("animals", "動物", 1, ["nobody"]), "unknown_face");
    assert.equal(await worker.faces.makeCategory("Animals", "動物"), "code");
    assert.equal(await worker.faces.makeCategory("popular", "熱門"), "code", "熱門 is the server's");
    assert.equal(await worker.faces.makeCategory("birds", ""), "name");
    assert.equal(await worker.faces.makeCategory("animals", "鳥"), "code_taken");
    assert.equal(await worker.faces.nameCategory("animals", ""), "name");
    assert.equal(await worker.faces.nameCategory("birds", "鳥"), "unknown_category");
    assert.equal(await worker.faces.setRow(["black-bear", "nobody"]), "unknown_face");
    assert.equal(await worker.faces.setDefault("nobody"), "unknown_face");
    assert.equal(await worker.faces.setRow(["sika-deer", "black-bear"]), "done");
    assert.equal(await worker.faces.setCategory("animals", "台灣的動物", 5, ["sika-deer", "black-bear", "written", "phantom"]), "done");
    const now = await worker.faces.now();
    assert.deepEqual(now.row, ["sika-deer", "black-bear"]);
    assert.deepEqual(now.categories.map((c) => [c.code, c.name, c.position, c.faces]), [["plants", "植物", 2, ["sika-deer", "black-deer"]], ["animals", "台灣的動物", 5, ["sika-deer", "black-bear", "written", "phantom"]]]);
    assert.deepEqual(facesOfLines(await listFile()), now.faces, "no setting is a line, and none changed a face");
  });
});

describe("the settings, a step at a time", () => {
  // A world of its own: its faces are no one else's.
  let own: TestWorker;
  const HERS = "ds-7k2q9fm4";
  const inCategory = async (code: string): Promise<readonly string[] | undefined> => (await own.faces.now()).categories.find((c) => c.code === code)?.faces;
  const categories = async (): Promise<string[]> => (await own.faces.now()).categories.map((c) => c.code);
  before(async () => {
    own = await startWorker();
    await own.faces.sharePictures(true); // As the shared worker's: faces of one picture.
    for (const [code, name] of [["animals", "動物"], ["plants", "植物"], ["official", "島民證明提供"]] as const) assert.equal(await own.faces.makeCategory(code, name), "done");
    for (const code of ["one", "two", "three", "four"]) assert.equal((await own.faces.list(fields(code), ["animals"], dark)).listed, true);
  });
  after(() => own.close());

  test("a category is made after the others and moves one step at a time; made, moved to the end it is at, or taken away twice, nothing more happens", async () => {
    assert.deepEqual(await categories(), ["animals", "plants", "official"]);
    assert.equal(await own.faces.makeCategory("plants", "植物"), "done", "the form sent twice");
    assert.equal(await own.faces.moveCategory("official", { before: "plants" }), "done");
    assert.deepEqual(await categories(), ["animals", "official", "plants"]);
    assert.equal(await own.faces.moveCategory("official", { before: "plants" }), "done", "the button pressed twice is one step");
    assert.equal(await own.faces.moveCategory("plants", { after: "animals" }), "done");
    assert.equal(await own.faces.moveCategory("nowhere", { after: "animals" }), "done");
    assert.deepEqual(await categories(), ["animals", "official", "plants"]);
    assert.equal(await own.faces.nameCategory("official", "我們畫的"), "done", "its name is the maintainer's");
    assert.equal(await own.faces.makeCategory("short", "短的"), "done");
    for (let i = 0; i < 2; i++) assert.equal(await own.faces.removeCategory("short"), "done");
    assert.deepEqual(await categories(), ["animals", "official", "plants"]);
  });

  test("a face moves past the listed one next to it, and an unlisted one holds no place; a step that cannot be taken is none, in a category and in the row", async () => {
    assert.equal(await own.faces.ban("two"), "done");
    assert.equal(await own.faces.moveFace("animals", "three", { before: "one" }), "done");
    assert.deepEqual(await inCategory("animals"), ["three", "two", "one", "four"]);
    for (const [face, step] of [["three", { before: "one" }], ["four", { before: "three" }], ["four", { after: "one" }], ["one", { before: "two" }], ["nobody", { before: "one" }], ["one", { before: "nobody" }]] as const) assert.equal(await own.faces.moveFace("animals", face, step), "done");
    assert.equal(await own.faces.moveFace("nowhere", "three", { before: "one" }), "done");
    assert.deepEqual(await inCategory("animals"), ["three", "two", "one", "four"]);
    assert.equal(await own.faces.unban("two"), "done");

    assert.equal(await own.faces.addFaces(null, ["one", "two"]), "done");
    assert.equal(await own.faces.addFaces(null, ["two", "three"]), "done", "one that is there stays where it is");
    assert.deepEqual((await own.faces.now()).row, ["one", "two", "three"]);
    assert.equal(await own.faces.moveFace(null, "three", { before: "two" }), "done");
    for (let i = 0; i < 2; i++) assert.equal(await own.faces.dropFace(null, "one"), "done");
    assert.deepEqual((await own.faces.now()).row, ["three", "two"]);
    assert.equal(await own.faces.addFaces(null, ["nobody"]), "unknown_face");
    assert.equal(await own.faces.addFaces("nowhere", ["one"]), "unknown_category");
  });

  test("a listed face stays in its last category; one with no listed face is taken away, with its unlisted faces, and such a face is listed again only into a category", async () => {
    assert.equal(await own.faces.dropFace("animals", "one"), "face_without_category");
    assert.equal(await own.faces.removeCategory("animals"), "face_without_category");
    assert.equal(await own.faces.addFaces("plants", ["one"]), "done");
    assert.equal(await own.faces.dropFace("animals", "one"), "done", "it is in another");
    assert.equal(await own.faces.ban("one"), "done");
    assert.equal(await own.faces.setDefault("one"), "unlisted_face", "the default is chosen from the listed ones");
    assert.equal(await own.faces.removeCategory("plants"), "done");
    const [before, lines] = [await own.faces.now(), (await own.files(FACES_KEY))[0]!.bytes];
    assert.ok(before.categories.every((c) => !c.faces.includes("one")));
    assert.equal(await own.faces.unban("one"), "no_category");
    assert.equal(await own.faces.unban("one", ["plants"]), "unknown_category");
    assert.deepEqual([await own.faces.now(), (await own.files(FACES_KEY))[0]!.bytes], [before, lines], "refused before the line is written");
    assert.equal(await own.faces.unban("one", ["animals"]), "done");
    assert.deepEqual(await inCategory("animals"), ["three", "two", "four", "one"]);
    assert.equal(await own.faces.makeCategory("plants", "植物"), "done");
    assert.deepEqual(await inCategory("plants"), [], "a category made again has none of the faces it had");
  });

  test("a designer's face is in the category of this project's faces by no way there is, and this project's are", async () => {
    assert.deepEqual(await own.faces.list(fields("hers", { designer: HERS }), ["animals", "official"], dark), { listed: false, why: "official_only" });
    assert.equal((await own.faces.list(fields("hers", { designer: HERS }), ["animals"], dark)).listed, true);
    assert.equal(await own.faces.addFaces("official", ["one", "hers"]), "official_only");
    assert.deepEqual(await inCategory("official"), [], "none of those sent with it");
    assert.equal(await own.faces.addFaces("official", ["one"]), "done");
    assert.equal(await own.faces.takedown("hers"), "done");
    assert.equal(await own.faces.unban("hers", ["official"]), "official_only");
    assert.equal(await own.faces.unban("hers"), "authorization_required");
    assert.equal((await own.faces.list(fields("ours"), ["official"], dark)).listed, true);
  });

  test("a face listed before designers were written down is this project's, and may be in its category", async () => {
    await own.faces.beforeDesigners();
    assert.equal((await own.faces.now()).faces.find((f) => f.code === "two")!.designer, null);
    assert.equal(await own.faces.addFaces("official", ["two"]), "done");
  });
});

describe("a card drawn with a face", () => {
  const SCOPED = cardStarting(CARD_A);
  const OTHER = cardStarting("3M8T1RZ6WA");
  let proofLogFiles: unknown;
  before(async () => {
    await pagesWorld(worker, "2026-11-20", [r("2026-11-06", SCOPED, "threads:alice"), r("2026-11-07", OTHER, "threads:bob")]);
    proofLogFiles = (await worker.files("proof-log/")).map((f) => [f.key, sha256(f.bytes)]);
    // The tests move the clock past dates the proof log has not published: its alarm, if the object set it again, would publish them in the middle of a test (#1765).
    await worker.proofLog.holdAlarm(true);
  });
  const cardOf = (page: string): string => /<div class="proof-card.*?\n<\/div>\n<\/div>/s.exec(page)![0];
  /** The line under the card that names its face and credits it (proof-page.md, section 1, 署名), or null for none. */
  const creditOf = (page: string): string | null => /(<p class="face-credit">.*?<\/p>)<\/section>/.exec(page)?.[1] ?? null;
  /** proof-page.md section 1, 署名: the one line, with the name and the credit of a face in place of the example's. */
  const creditLine = (name: string, credit: string): string[] => {
    const b = block("proof-page.md", "1. ", 3);
    assert.equal(b.length, 1, "署名 is one line");
    assert.match(b[0]!, /^卡面：台灣黑熊　繪：島民證明提供$/, "the example values the test replaces");
    return copyLines(b, "台灣黑熊", name, "島民證明提供", credit);
  };

  const officialCredit = (code: string, name: string): string => {
    const [line] = block("proof-page.md", "1. ", 3);
    return `<p class="face-credit">${line!.replace("台灣黑熊", `<a href="/faces/${code}">${name}</a>`).replace("島民證明提供", '<a href="/designers/official">島民證明提供</a>')}</p>`;
  };

  test("clearing the proof log left the list as it was", async () => {
    assert.deepEqual((await worker.faces.now()).faces.map((f) => f.code), ["black-bear", "black-deer", "phantom", "sika-deer", "written"]);
  });

  test("a card that chose a face: its page shows the card with the picture, from this site, and the words of the default card; its link preview is drawn with the picture, at another version", async () => {
    const usual = await getPage(worker, `/p/${CARD_A}`);
    assert.match(cardOf(usual.page), /^<div class="proof-card face-island ink-dark">/);
    assert.equal(creditOf(usual.page), null, "the face the Worker draws has no name and no credit: no line, and no room for it");
    notOnPage(usual.page, "卡面：");
    assert.ok(usual.page.includes(`card.png?v=${cardVersion("alice", "2026-11-06", 1)}`));
    await worker.faces.choose(SCOPED, "black-bear");
    const { page } = await getPage(worker, `/p/${CARD_A}`);
    const sha = sha256(dark);
    const card = cardOf(page);
    assert.ok(card.startsWith(`<div class="proof-card face-picture ink-light">\n<img class="face" src="/face-img/${sha}.png" alt="">\n<div class="shade"></div>\n`), card.slice(0, 200));
    const words = (c: string): string => c.slice(c.indexOf("<h1"));
    assert.equal(words(card), words(cardOf(usual.page)), "the words, the mark and their order are the default card's");
    // The picture, from this site: the copy the pages show, cached for one day.
    const picture = await worker.fetch(`/face-img/${sha}.png`);
    assert.deepEqual([picture.status, picture.headers.get("Content-Type"), picture.headers.get("Cache-Control")], [200, "image/png", "public, max-age=86400, must-revalidate"]);
    assertSameBytes(await picture.arrayBuffer(), (await worker.files(facePageCopyKey(sha)))[0]!.bytes);
    assert.equal((await worker.fetch(`/face-img/${"0".repeat(64)}.png`)).status, 404, "a picture that is not there");
    assert.equal((await worker.fetch(`/face-img/${sha.toUpperCase()}.png`)).status, 404);
    // Not under the data domain's directory of the same name: the rate limit of the whole zone leaves `/faces/` out (README.md, "維護者的說明").
    assert.equal((await worker.fetch(`/faces/${sha}.png`)).status, 404, "the old address on this site");
    // The link preview: the version has the face's code, and the image has the picture and white words.
    const version = versionOf("black-bear", "alice", "2026-11-06", 1);
    assert.ok(page.includes(`<meta property="og:image" content="https://test.iamreal.tw/p/${CARD_A}/card.png?v=${version}">`));
    const old = await worker.fetch(`/p/${CARD_A}/card.png?v=${cardVersion("alice", "2026-11-06", 1)}`, { redirect: "manual" });
    assert.deepEqual([old.status, old.headers.get("Location")], [302, `/p/${CARD_A}/card.png?v=${version}`], "the default card's address leads to the card as it is now");
    const res = await worker.fetch(`/p/${CARD_A}/card.png?v=${version}`);
    assert.equal(res.status, 200);
    const image = readPng(new Uint8Array(await res.arrayBuffer()));
    const at = (x: number, y: number): number[] => [...image.rgb.subarray((y * image.width + x) * 3, (y * image.width + x) * 3 + 3)];
    assert.deepEqual(at(865, 343), [...DARK.spots], "the picture's largest spot, at the right of the card");
    assert.deepEqual(at(1000, 520), [...DARK.field], "the picture's field, where there is no shade");
    assert.deepEqual(at(5, 5), [255, 255, 255]);
    // The whole image, of a picture that went the way a listed one does (uploaded, made smaller, read back, drawn): its pixels are the ones they were.
    assert.equal(sha256(image.rgb), "207ba8b38e056d69c2b8142f16ff76949c90baa1765ff1abd55505f758b857f3", "the drawing changed: raise DRAWING in src/pages/card-image.ts, then write this here");
    // The other card is as it was.
    assert.match(cardOf((await getPage(worker, "/p/3M8T1RZ6WA")).page), /^<div class="proof-card face-island ink-dark">/);
  });

  test("the line under the card links to the face and its official portfolio; another face, another line", async () => {
    const { page } = await getPage(worker, `/p/${CARD_A}`);
    assert.equal(creditOf(page), officialCredit("black-bear", "台灣黑熊"));
    wantLines(page, creditLine("台灣黑熊", "島民證明提供"));
    assert.ok(!page.includes("https://example.com/bear"));
    // Another face: its line. sika-deer has no address.
    await worker.faces.choose(SCOPED, "sika-deer");
    const other = await getPage(worker, `/p/${CARD_A}`);
    assert.equal(creditOf(other.page), officialCredit("sika-deer", "測試的卡面"));
    wantLines(other.page, creditLine("測試的卡面", "島民證明提供"));
    notOnPage(other.page, "台灣黑熊");
    await worker.faces.choose(SCOPED, "black-bear");
    assert.equal(creditOf((await getPage(worker, `/p/${CARD_A}`)).page), creditOf(page));
    // A card that chose none, with the default the Worker draws: no line.
    assert.equal(creditOf((await getPage(worker, "/p/3M8T1RZ6WA")).page), null);
  });

  test("unlisted, the card shows the default face; listed again, the face it chose", async () => {
    await worker.setClock(new Date("2026-12-03T00:00:00Z"));
    assert.equal(await worker.faces.ban("black-bear"), "done");
    assert.equal(await worker.faces.ban("black-bear"), "unchanged");
    assert.equal(await worker.faces.ban("nobody"), "unknown");
    const off = await getPage(worker, `/p/${CARD_A}`);
    assert.match(cardOf(off.page), /^<div class="proof-card face-island ink-dark">/);
    assert.equal(creditOf(off.page), null, "the line goes with the face");
    assert.ok(off.page.includes(`card.png?v=${cardVersion("alice", "2026-11-06", 1)}`));
    assert.equal((await worker.fetch(`/face-img/${sha256(dark)}.png`)).status, 200, "another listed face shares the picture");
    const unlisted = (await worker.faces.now()).faces.find((f) => f.code === "black-bear")!;
    assert.deepEqual([unlisted.listedAt, unlisted.unlistedAt], ["2026-12-02T03:04:05Z", "2026-12-03T00:00:00Z"]);
    assert.deepEqual(facesOfLines(await listFile()), (await worker.faces.now()).faces);
    // A code that was listed is not another face's, unlisted or not.
    assert.deepEqual(await worker.faces.list(fields("black-bear"), ["animals"], light), { listed: false, why: "code_taken" });
    await worker.setClock(new Date("2026-12-04T00:00:00Z"));
    assert.equal(await worker.faces.unban("black-bear"), "done");
    assert.equal(await worker.faces.unban("black-bear"), "unchanged");
    assert.match(cardOf((await getPage(worker, `/p/${CARD_A}`)).page), /^<div class="proof-card face-picture ink-light">/);
    const again = (await worker.faces.now()).faces.find((f) => f.code === "black-bear")!;
    assert.deepEqual([again.listedAt, again.unlistedAt, again.sha256], ["2026-12-04T00:00:00Z", null, sha256(dark)]);
    assert.deepEqual(facesOfLines(await listFile()), (await worker.faces.now()).faces);
    assert.equal((await listFile()).trim().split("\n").length, 7, "five initial listings, an unlisting and a relisting");
    // Of two unlistings in a row (the first a line whose change did not happen), the later is when it was unlisted.
    const twice = facesOfLines(`${await listFile()}${JSON.stringify({ time: "2026-12-05T00:00:00Z", action: "unlist", code: "black-bear" })}\n${JSON.stringify({ time: "2026-12-06T00:00:00Z", action: "unlist", code: "black-bear" })}\n`);
    assert.equal(twice.find((f) => f.code === "black-bear")!.unlistedAt, "2026-12-06T00:00:00Z");
    assert.throws(() => facesOfLines(`${JSON.stringify({ time: "2026-12-05T00:00:00Z", action: "unlist", code: "never" })}\n`), /never listed/);
    const first = (await listFile()).split("\n")[0]!;
    assert.throws(() => facesOfLines(`${first}\n${first.replace("台灣黑熊", "另一個名稱")}\n`), /other fields/);
  });

  test("the default face: a card that chose none shows it while it is listed, and the one the Worker draws while it is not", async () => {
    assert.equal(await worker.faces.setDefault("sika-deer"), "done");
    assert.equal((await worker.faces.now()).defaultFace, "sika-deer");
    const bob = await getPage(worker, "/p/3M8T1RZ6WA");
    assert.ok(cardOf(bob.page).startsWith(`<div class="proof-card face-picture ink-dark">\n<img class="face" src="/face-img/${sha256(light)}.png" alt="">\n<h1`), "ink words, no shade");
    assert.ok(bob.page.includes(`card.png?v=${versionOf("sika-deer", "bob", "2026-11-07", 2)}`));
    assert.equal(creditOf(bob.page), officialCredit("sika-deer", "測試的卡面"), "a default face of the list is credited as any face of it");
    assert.match(cardOf((await getPage(worker, `/p/${CARD_A}`)).page), /^<div class="proof-card face-picture ink-light">/, "a card that chose a face keeps it");
    // A card whose face is unlisted shows the default one, which is this one now.
    assert.equal(await worker.faces.ban("black-bear"), "done");
    assert.ok(cardOf((await getPage(worker, `/p/${CARD_A}`)).page).includes(`/face-img/${sha256(light)}.png`));
    assert.equal(await worker.faces.unban("black-bear"), "done");
    assert.equal(await worker.faces.ban("sika-deer"), "done");
    assert.match(cardOf((await getPage(worker, "/p/3M8T1RZ6WA")).page), /^<div class="proof-card face-island ink-dark">/);
    assert.equal(await worker.faces.unban("sika-deer"), "done");
    assert.equal(await worker.faces.setDefault(null), "done");
    assert.match(cardOf((await getPage(worker, "/p/3M8T1RZ6WA")).page), /^<div class="proof-card face-island ink-dark">/);
  });

  test("nothing of the proof log changed with any of it", async () => {
    assert.deepEqual((await worker.files("proof-log/")).map((f) => [f.key, sha256(f.bytes)]), proofLogFiles);
  });

  test("a rebuild from the proof log leaves the list, and the card the face it chose", async () => {
    const before = await worker.faces.now();
    await worker.proofLog.holdAlarm(true);
    assert.equal(await worker.proofLog.beginRebuild("with-faces"), true);
    for (let steps = 0; (await worker.proofLog.rebuildStatus())!.status === "running"; steps++) {
      assert.ok(steps < 20, "the rebuild ends");
      await worker.proofLog.runAlarm();
    }
    assert.equal((await worker.proofLog.rebuildStatus())!.status, "swapped");
    await worker.proofLog.holdAlarm(false);
    assert.deepEqual(await worker.faces.now(), before);
    assert.match(cardOf((await getPage(worker, `/p/${CARD_A}`)).page), /^<div class="proof-card face-picture ink-light">/);
  });

  test("clearing the proof log again leaves the list and the pictures", async () => {
    const [faces, files] = [await worker.faces.now(), await faceFiles()];
    await freshProofLog(worker);
    assert.deepEqual([await worker.faces.now(), await faceFiles()], [faces, files]);
  });
});

describe("a face listed with no code", () => {
  test("the server makes one: `d-` and 8 lowercase letters or digits, no face's of the list, and the answer gives it", async () => {
    const before = (await worker.faces.now()).faces.map((f) => f.code);
    const without = Object.fromEntries(Object.entries(fields("")).filter(([k]) => k !== "code"));
    const made: string[] = [];
    for (const f of [without, fields("")]) {
      const listing = await worker.faces.list(f, ["plants"], dark);
      assert.ok(listing.listed, JSON.stringify(listing));
      assert.match(listing.face.code, /^d-[a-z0-9]{8}$/);
      made.push(listing.face.code);
    }
    assert.notEqual(made[0], made[1]);
    assert.ok(made.every((code) => !before.includes(code)));
    const now = await worker.faces.now();
    assert.deepEqual(now.faces.map((f) => f.code).sort(), [...before, ...made].sort());
    assert.deepEqual(now.categories.find((c) => c.code === "plants")!.faces.slice(-2), made);
    assert.deepEqual(facesOfLines(await listFile()), now.faces, "the line has the code that was made");
  });

  test("a code that was made is used as any other: unlisted, it is no other face's", async () => {
    const listing = await worker.faces.list(fields(""), ["plants"], dark);
    assert.ok(listing.listed);
    assert.equal(await worker.faces.ban(listing.face.code), "done");
    assert.deepEqual(await worker.faces.list(fields(listing.face.code, { name: "另一張" }), ["plants"], light), { listed: false, why: "code_taken" });
  });
});
