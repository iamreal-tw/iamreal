// A designer's works (issue #769): uploading a face, what is taken and what
// is not, the check of its words, the card on it, and who can read any of
// it; through the Worker's HTTP in the local workerd (test/harness.ts). The
// pictures are drawn by the back end's own tests (worker/test/face-pictures.ts).
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { accessJwt, ADMIN, certsOf, maintainerClaims, signingKey } from "../../worker/test/access.ts";
import { DARK, darkPicture, encodePng, lightPicture, smallPicture, textChunk } from "../../worker/test/face-pictures.ts";
import { type BlockContrast, CHECK_ACCOUNTS, checkWords, contrastsOf, faceContrast } from "../../worker/src/face-check.ts";
import { pageCopyOf } from "../../worker/src/face-copies.ts";
import { FACE_HEIGHT, FACE_MOST_BYTES, FACE_WIDTH, PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH } from "../../worker/src/face-list.ts";
import { cardImagePng } from "../../worker/src/pages/card-image.ts";
import type { PictureFace } from "../../worker/src/pages/proof-card.ts";
import { readPng } from "../../worker/src/png-read.ts";
import { UPLOADS_AT_ONCE, UPLOAD_LONGEST, Uploads } from "../src/uploads.ts";
import { WORKS_MOST, WORKS_MOST_ALL, UPLOADS_PER_DAY } from "../src/work.ts";
import { WORK_PROBLEMS } from "../src/work-pages.ts";
import { ORIGIN, type TestStudio, startStudio } from "./harness.ts";

const COOKIE = "__Host-studio-session";
/** 2026-12-01 03:04:05 UTC. */
const START = new Date(Date.UTC(2026, 11, 1, 3, 4, 5));
const REVIEW = { team_domain: ADMIN.team_domain, aud: "ab".repeat(32), notify_to: "maintainer@example.com" };
const FACE: PictureFace = { name: "work", ink: "light", shade: true, sha256: "", listed: { name: "", credit: "", creditUrl: "" } };

let studio: TestStudio;
let key: Awaited<ReturnType<typeof signingKey>>;
let dark: Uint8Array;
let light: Uint8Array;

before(async () => {
  studio = await startStudio({ rateLimits: { RATE_STUDIO: 100000, RATE_STUDIO_CODES: 100000 } });
  key = await signingKey("test-key-1");
  await studio.setAccessCerts(certsOf(key));
  await studio.setSettings({ REVIEW, CODES_PER_DAY: "1000" });
  [dark, light] = [await darkPicture(), await lightPicture()];
});
after(() => studio.close());
beforeEach(async () => {
  await studio.setClock(START);
  await studio.empty();
  await studio.mails();
});

const SAME = { "Sec-Fetch-Site": "same-origin", Origin: ORIGIN };
const cookie = (token: string | null): Record<string, string> => (token === null ? {} : { Cookie: `${COOKIE}=${token}` });
const get = (path: string, token: string | null): Promise<Response> => studio.fetch(path, { headers: cookie(token) });
const post = (path: string, fields: Record<string, string> | [string, string][], token: string | null, headers: Record<string, string> = SAME): Promise<Response> =>
  studio.fetch(path, { method: "POST", headers: { ...headers, ...cookie(token), "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });

/** A form with a file, as a browser sends one. */
async function upload(path: string, file: Uint8Array | null, token: string | null, headers: Record<string, string> = SAME): Promise<Response> {
  const form = new FormData();
  form.set("picture", new File(file === null ? [] : [file as Uint8Array<ArrayBuffer>], file === null ? "" : "face.png", { type: "image/png" }));
  const sent = new Response(form);
  return studio.fetch(path, { method: "POST", headers: { ...headers, ...cookie(token), "Content-Type": sent.headers.get("Content-Type")! }, body: new Uint8Array(await sent.arrayBuffer()) });
}

const jwt = async (): Promise<Record<string, string>> => ({ "Cf-Access-Jwt-Assertion": await accessJwt(key, { ...maintainerClaims(START), aud: [REVIEW.aud] }) });

/** Signs `email` up and logs it in; the session's token. */
async function signUp(email: string): Promise<string> {
  const who = { email, name: "Alice", link: "@alice" };
  await studio.mails();
  assert.equal((await post("/signup", who, null)).status, 200);
  const code = /驗證碼是 ([0-9]{6})，/.exec((await studio.mails())[0]!.text)![1]!;
  const res = await post("/login/code", { ...who, code }, null);
  assert.equal(res.status, 303);
  return /=([A-Za-z0-9_-]{43});/.exec(res.headers.get("Set-Cookie")!)![1]!;
}

/** The same, approved by a maintainer. */
async function designer(email = "alice@example.com"): Promise<string> {
  const token = await signUp(email);
  assert.equal((await post("/admin/signups/approve", { email }, null, { ...SAME, ...(await jwt()) })).status, 303);
  return token;
}

/** Uploads a picture as a new work; the path of its page. */
async function add(token: string, file: Uint8Array): Promise<string> {
  const res = await upload("/works", file, token);
  assert.equal(res.status, 303, await res.text());
  const path = res.headers.get("Location")!;
  assert.match(path, /^\/works\/[0-9a-f]{32}$/);
  return path;
}

const bytesOf = async (res: Response): Promise<Uint8Array> => {
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "image/png");
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  return new Uint8Array(await res.arrayBuffer());
};
/** The chunks of a PNG, and how long it is said to be by them. */
function chunksOf(file: Uint8Array): string[] {
  const b = Buffer.from(file);
  const types: string[] = [];
  let at = 8;
  for (; at < b.length; at += 12 + b.readUInt32BE(at)) types.push(b.subarray(at + 4, at + 8).toString("latin1"));
  assert.equal(at, b.length, "nothing after the last chunk");
  return types;
}
/** Contrasts to a millionth: the last digits of what workerd and Node work out may differ. */
const rounded = (contrasts: readonly BlockContrast[]): unknown[] => contrasts.map((c) => [c.block, c.account, c.contrast.toFixed(6)]);
const READ = "卡上的字和記號都清楚，和後面的圖的對比都達到 3 以上。";
const NOT_READ = "下列的字或記號不清楚";

describe("a work", () => {
  test("uploaded by an approved account: its page says its words can be read and shows the two cards, each the one the back end draws", async () => {
    const alice = await designer();
    assert.match(await (await get("/", alice)).text(), /還沒上架的作品：0 件/);
    const path = await add(alice, dark);
    const page = await (await get(path, alice)).text();
    assert.ok(page.includes(READ) && !page.includes(NOT_READ), page);

    const pixels = await readPng(dark, FACE_WIDTH, FACE_HEIGHT);
    const copy = await readPng(await pageCopyOf(pixels), PAGE_COPY_WIDTH, PAGE_COPY_HEIGHT);
    for (const [i, which] of (["short", "long"] as const).entries()) {
      assert.ok(page.includes(`src="${path}/${which}.png?v=1"`));
      const card = await cardImagePng({ words: checkWords(CHECK_ACCOUNTS[i]!), face: FACE, over: "none", picture: copy });
      assert.ok(Buffer.from(await bytesOf(await get(`${path}/${which}.png`, alice))).equals(Buffer.from(card)), `${which}: pixel for pixel what the back end draws`);
    }
    // The designer's page lists it, with its thumbnail.
    const desk = await (await get("/", alice)).text();
    assert.ok(desk.includes("還沒上架的作品：1 件，最多 10 件。") && desk.includes(`href="${path}"`) && desk.includes("草稿，字和記號都清楚"));
    await bytesOf(await get(`${path}/thumbnail.png`, alice));
  });

  test("the words are measured as the list of faces measures them, and where they cannot be read the page says which and by how much, and the card has a frame there", async () => {
    const alice = await designer();
    const path = await add(alice, light);
    const page = await (await get(path, alice)).text();
    assert.ok(page.includes(NOT_READ) && !page.includes(READ));
    const pixels = await readPng(light, FACE_WIDTH, FACE_HEIGHT);
    const [kept] = (await studio.stored()).works;
    assert.deepEqual(rounded(JSON.parse(kept!.contrasts as string) as BlockContrast[]), rounded(contrastsOf(FACE, pixels)));
    // The words that fail are the ones the list of faces would not take, and the page has a line for each.
    const faint = faceContrast(FACE, pixels).filter((c) => c.contrast < 3);
    assert.ok(faint.length > 0);
    assert.equal(page.match(/後面的圖太亮，/g)!.length, faint.length);
    for (const c of faint) assert.ok(page.includes(`（對比 ${(Math.floor(c.contrast * 100) / 100).toFixed(2)}，要 3 以上）`), c.block);

    const copy = await readPng(await pageCopyOf(pixels), PAGE_COPY_WIDTH, PAGE_COPY_HEIGHT);
    const framed = await readPng(await bytesOf(await get(`${path}/short.png`, alice)), 1200, 630);
    const plain = await readPng(await cardImagePng({ words: checkWords(CHECK_ACCOUNTS[0]), face: FACE, over: "none", picture: copy }), 1200, 630);
    let red = 0;
    for (let i = 0; i < framed.rgb.length; i += 3) {
      const [r, g, b] = framed.rgb.subarray(i, i + 3);
      if (r === 0xbf && g === 0x21 && b === 0x50 && plain.rgb[i] !== r) red++;
    }
    assert.ok(red > 500, `a frame of the red of design/tokens.json: ${red} pixels`);
    assert.ok((await (await get("/", alice)).text()).includes("草稿，有字或記號不清楚"));
  });

  test("other words, or other shade: the check and the card follow; a name and subjects are kept as they are", async () => {
    const alice = await designer();
    const path = await add(alice, light);
    const before = Buffer.from(await bytesOf(await get(`${path}/short.png`, alice)));
    assert.equal((await post(path, [["name", "  海棠花玻璃・夜晚 "], ["ink", "dark"], ["shade", "yes"], ["subject", "plants"], ["subject", "taiwan"], ["subject", "official"], ["subject", "plants"]], alice)).status, 303);
    const page = await (await get(path, alice)).text();
    assert.ok(page.includes(READ), "ink words can be read on a light picture");
    assert.ok(page.includes("<h1>海棠花玻璃・夜晚</h1>") && page.includes('value="dark" checked') && page.includes('value="plants" checked') && page.includes('value="taiwan" checked') && !page.includes('value="food" checked'));
    assert.ok(!Buffer.from(await bytesOf(await get(`${path}/short.png`, alice))).equals(before));
    assert.equal((await studio.stored()).works[0]!.subjects, '["plants","taiwan"]', "each once, and none that is not a designer's to choose");

    // White words again, without the shade: less contrast than with it.
    const least = async (): Promise<number> => Math.min(...(JSON.parse((await studio.stored()).works[0]!.contrasts as string) as { contrast: number }[]).map((c) => c.contrast));
    await post(path, { name: "", ink: "light", shade: "yes" }, alice);
    const shaded = await least();
    await post(path, { name: "", ink: "light" }, alice);
    assert.ok((await least()) < shaded);
    assert.ok((await (await get(path, alice)).text()).includes("<h1>還沒有名稱的作品</h1>"));
  });

  test("a name of 41 characters, or no colour, changes nothing", async () => {
    const alice = await designer();
    const path = await add(alice, dark);
    const long = await post(path, { name: "字".repeat(41), ink: "dark", subject: "food" }, alice);
    assert.equal(long.status, 400);
    const page = await long.text();
    assert.ok(page.includes(WORK_PROBLEMS.name) && page.includes(`value="${"字".repeat(41)}"`));
    assert.ok(page.includes('value="dark" checked') && page.includes('value="food" checked') && !page.includes('value="yes" checked'), "the rest of what was typed is there to be sent again");
    assert.equal((await post(path, { name: "x" }, alice)).status, 400);
    const [kept] = (await studio.stored()).works;
    assert.deepEqual([kept!.name, kept!.ink, kept!.revision], ["", "light", 1]);
  });

  test("given another picture: the rest of it stays, and it is measured again", async () => {
    const alice = await designer();
    const path = await add(alice, light);
    await post(path, { name: "換圖", ink: "light", subject: "food" }, alice);
    assert.ok((await (await get(path, alice)).text()).includes(NOT_READ));
    assert.equal((await upload(`${path}/picture`, dark, alice)).status, 303);
    const page = await (await get(path, alice)).text();
    assert.ok(page.includes(READ) && page.includes("<h1>換圖</h1>") && page.includes('value="food" checked') && page.includes('src="' + path + '/short.png?v=3"'));
    assert.deepEqual((await studio.stored()).pictures.map((p) => p.work).filter((w) => w !== path.slice(7)), []);
    // One that is not taken leaves the work as it was.
    const small = await upload(`${path}/picture`, await smallPicture(), alice);
    assert.equal(small.status, 400);
    assert.ok((await small.text()).includes(WORK_PROBLEMS.size));
    assert.ok((await (await get(path, alice)).text()).includes(READ));
  });

  test("changed several times at once: what is kept of the contrast is of the picture and the words that are kept", async () => {
    const alice = await designer();
    const path = await add(alice, light);
    const changes = await Promise.all([
      upload(`${path}/picture`, dark, alice),
      post(path, { name: "a", ink: "dark" }, alice),
      upload(`${path}/picture`, light, alice),
      post(path, { name: "b", ink: "light" }, alice),
      post(path, { name: "c", ink: "light", shade: "yes" }, alice),
    ]);
    assert.deepEqual(changes.map((r) => r.status), [303, 303, 303, 303, 303]);
    const { works, pictures } = await studio.stored();
    const [kept] = works;
    assert.equal(kept!.revision, 6);
    const whole = Buffer.concat(pictures.filter((p) => p.kind === "whole").sort((a, b) => Number(a.part) - Number(b.part)).map((p) => Buffer.from(p.bytes as string, "base64")));
    const pixels = await readPng(new Uint8Array(whole), FACE_WIDTH, FACE_HEIGHT);
    assert.deepEqual(rounded(JSON.parse(kept!.contrasts as string) as BlockContrast[]), rounded(contrastsOf({ ...FACE, ink: kept!.ink as "dark" | "light", shade: kept!.shade === 1 }, pixels)));
  });

  test("deleted, once the box is ticked: nothing of it is kept", async () => {
    const alice = await designer();
    const path = await add(alice, dark);
    const unticked = await post(`${path}/delete`, {}, alice);
    assert.equal(unticked.status, 400);
    assert.ok((await unticked.text()).includes(WORK_PROBLEMS.confirm));
    assert.equal((await studio.stored()).works.length, 1);
    const res = await post(`${path}/delete`, { confirm: "yes" }, alice);
    assert.deepEqual([res.status, res.headers.get("Location")], [303, "/"]);
    const stored = await studio.stored();
    assert.deepEqual([stored.works, stored.pictures], [[], []]);
    assert.equal((await get(path, alice)).status, 404);
  });
});

describe("a file", () => {
  /** A picture of a face's size as a program writes it that says more than the pixels. */
  const rows = (channels: number, alpha = 255): Uint8Array[] => {
    const row = Uint8Array.from({ length: FACE_WIDTH * channels }, (_, i) => (channels === 4 && i % 4 === 3 ? alpha : DARK.field[(i % channels) % 3]!));
    return Array.from({ length: FACE_HEIGHT }, () => row);
  };

  test("is kept without what it says besides its pixels: text", async () => {
    const alice = await designer();
    const said = encodePng({ width: FACE_WIDTH, height: FACE_HEIGHT, colourType: 6, rows: rows(4), extra: [textChunk()] });
    assert.ok(Buffer.from(said).includes("a test"));
    await add(alice, said);
    const { pictures } = await studio.stored();
    const kinds = [...new Set(pictures.map((p) => p.kind))].sort();
    assert.deepEqual(kinds, ["copy", "thumbnail", "whole"]);
    for (const kind of kinds) {
      const file = Buffer.concat(pictures.filter((p) => p.kind === kind).sort((a, b) => Number(a.part) - Number(b.part)).map((p) => Buffer.from(p.bytes as string, "base64")));
      assert.deepEqual(chunksOf(file), ["IHDR", "IDAT", "IEND"], String(kind));
      assert.ok(!file.includes("a test"));
    }
    const whole = Buffer.concat(pictures.filter((p) => p.kind === "whole").map((p) => Buffer.from(p.bytes as string, "base64")));
    assert.deepEqual((await readPng(whole, FACE_WIDTH, FACE_HEIGHT)).rgb, (await readPng(said, FACE_WIDTH, FACE_HEIGHT)).rgb, "its pixels are the same");
  });

  test("larger than a part of the storage is put together again as it was", async () => {
    const alice = await designer();
    // Noise does not compress: the file is as large as any of its size.
    let x = 1;
    const noise = Array.from({ length: FACE_HEIGHT }, () => Uint8Array.from({ length: FACE_WIDTH * 3 }, () => (x = (x * 48271) % 2147483647) & 0xff));
    const file = encodePng({ width: FACE_WIDTH, height: FACE_HEIGHT, colourType: 2, rows: noise });
    const path = await add(alice, file);
    const whole = (await studio.stored()).pictures.filter((p) => p.kind === "whole");
    assert.equal(whole.length, 8, "7.7 MB in parts of 1 MiB");
    const size = whole.reduce((n, p) => n + Buffer.from(p.bytes as string, "base64").length, 0);
    assert.ok(size < FACE_MOST_BYTES, `${size} bytes: the back end takes what the studio keeps`);
    // It is read whole again to be measured of other words.
    assert.equal((await post(path, { name: "", ink: "dark" }, alice)).status, 303);
    await bytesOf(await get(`${path}/long.png`, alice));
  });

  test("that is not a face is not taken, and the page says why: not a PNG, another size, clear pixels, interlaced, damaged, none, too large", async () => {
    const alice = await designer();
    const cut = dark.slice(0, dark.length - 20);
    const damaged = dark.slice();
    damaged[dark.length >> 1]! ^= 0xff;
    const refused: [string, Uint8Array | null, number, string][] = [
      ["a JPEG called .png", Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, ...new Uint8Array(100)]), 400, WORK_PROBLEMS.not_png],
      ["cut short", cut, 400, WORK_PROBLEMS.not_png],
      ["something after its end", Uint8Array.from([...dark, 1]), 400, WORK_PROBLEMS.not_png],
      ["another size", await smallPicture(), 400, WORK_PROBLEMS.size],
      ["clear pixels", encodePng({ width: FACE_WIDTH, height: FACE_HEIGHT, colourType: 6, rows: rows(4, 254) }), 400, WORK_PROBLEMS.transparent],
      ["interlaced", encodePng({ width: FACE_WIDTH, height: FACE_HEIGHT, colourType: 2, interlace: 1, rows: rows(3) }), 400, WORK_PROBLEMS.format],
      ["damaged", damaged, 400, WORK_PROBLEMS.damaged],
      ["no file", null, 400, WORK_PROBLEMS.no_file],
      ["too large", new Uint8Array(FACE_MOST_BYTES + 1), 413, WORK_PROBLEMS.too_large],
    ];
    for (const [what, file, status, says] of refused) {
      const res = await upload("/works", file, alice);
      assert.equal(res.status, status, what);
      assert.ok((await res.text()).includes(says), what);
    }
    assert.equal((await post("/works", { picture: "x" }, alice)).status, 400, "a form without a file's");
    const stored = await studio.stored();
    assert.deepEqual([stored.works, stored.pictures], [[], []]);
  });
});

describe("who can", () => {
  test("an account that waits has nothing to upload with, and is refused", async () => {
    const bob = await signUp("bob@example.com");
    assert.ok(!(await (await get("/", bob)).text()).includes('type="file"'));
    assert.equal((await upload("/works", dark, bob)).status, 403);
    assert.deepEqual((await studio.stored()).works, []);
  });

  test("nobody but its designer reads or changes a work: not without a login, not after one, not another designer", async () => {
    const [alice, bob] = [await designer(), await designer("bob@example.com")];
    const path = await add(alice, dark);
    const reads = [path, `${path}/short.png`, `${path}/long.png`, `${path}/thumbnail.png`];
    const tries = async (token: string | null): Promise<Response[]> => [
      ...(await Promise.all(reads.map((p) => get(p, token)))),
      await post(path, { name: "x", ink: "dark" }, token),
      await upload(`${path}/picture`, light, token),
      await post(`${path}/delete`, { confirm: "yes" }, token),
    ];
    for (const res of await tries(null)) assert.deepEqual([res.status, res.headers.get("Location")], [303, "/login"]);
    const missing = `/works/${"0".repeat(32)}`;
    for (const res of await tries(bob)) {
      assert.equal(res.status, 404);
      assert.equal(await res.text(), await (await get(missing, bob)).text(), "the same as one that is not there");
    }
    assert.ok(!(await (await get("/", bob)).text()).includes(path));
    assert.equal((await studio.stored()).works[0]!.revision, 1);
    assert.equal((await post("/logout", {}, alice)).status, 303);
    for (const res of await tries(alice)) assert.deepEqual([res.status, res.headers.get("Location")], [303, "/login"]);
    assert.equal((await studio.stored()).works.length, 1);
  });

  test("another site cannot upload, change or delete with the designer's own login", async () => {
    const alice = await designer();
    const path = await add(alice, dark);
    for (const headers of [{ "Sec-Fetch-Site": "cross-site", Origin: "https://example.com" }, { "Sec-Fetch-Site": "same-site", Origin: "https://test.iamreal.tw" }, {}] as Record<string, string>[]) {
      assert.equal((await upload("/works", dark, alice, headers)).status, 403);
      assert.equal((await upload(`${path}/picture`, light, alice, headers)).status, 403);
      assert.equal((await post(path, { name: "x", ink: "dark" }, alice, headers)).status, 403);
      assert.equal((await post(`${path}/delete`, { confirm: "yes" }, alice, headers)).status, 403);
    }
    assert.equal((await studio.stored()).works[0]!.revision, 1);
  });

  test("disabling the account deletes its works and their pictures, and no other's", async () => {
    const [alice, bob] = [await designer(), await designer("bob@example.com")];
    await add(alice, dark);
    const kept = await add(bob, dark);
    assert.equal((await post("/admin/designers/disable", { email: "alice@example.com", confirm: "yes" }, null, { ...SAME, ...(await jwt()) })).status, 303);
    const stored = await studio.stored();
    assert.equal(stored.sends.filter((s) => String(s.key).startsWith("uploads:")).length, 1, "nor how many times it uploaded today");
    assert.deepEqual(stored.works.map((w) => `/works/${w.id}`), [kept]);
    assert.deepEqual([...new Set(stored.pictures.map((p) => `/works/${p.work}`))], [kept]);
  });
});

describe("how many", () => {
  test(`an account has ${WORKS_MOST} works at the most: no form for another, and one that is sent is refused; deleting one makes room`, async () => {
    const alice = await designer();
    const paths: string[] = [];
    for (let i = 0; i < WORKS_MOST; i++) paths.push(await add(alice, dark));
    const desk = await (await get("/", alice)).text();
    assert.ok(desk.includes(WORK_PROBLEMS.works) && !desk.includes('type="file"'));
    const more = await upload("/works", dark, alice);
    assert.equal(more.status, 409);
    assert.ok((await more.text()).includes(WORK_PROBLEMS.works));
    assert.equal((await studio.stored()).works.length, WORKS_MOST);
    // Another picture for one of them is no work more.
    assert.equal((await upload(`${paths[0]}/picture`, light, alice)).status, 303);
    await post(`${paths[0]}/delete`, { confirm: "yes" }, alice);
    await add(alice, dark);
  });

  test("of two uploads at once for the last place one is taken", async () => {
    const alice = await designer();
    for (let i = 0; i < WORKS_MOST - 1; i++) await add(alice, dark);
    const both = await Promise.all([upload("/works", dark, alice), upload("/works", dark, alice)]);
    assert.deepEqual(both.map((r) => r.status).sort(), [303, 409]);
    assert.equal((await studio.stored()).works.length, WORKS_MOST);
  });

  test(`${UPLOADS_AT_ONCE} uploads are worked on at once, and one more is to be tried again; one that never ended counts for two minutes`, () => {
    const uploads = new Uploads();
    const first = uploads.start(0)!;
    assert.ok(uploads.start(1000) !== null);
    assert.equal(uploads.start(1000), null);
    first();
    assert.ok(uploads.start(2000) !== null);
    assert.equal(uploads.start(UPLOAD_LONGEST + 999), null);
    assert.ok(uploads.start(UPLOAD_LONGEST + 1000) !== null);
  });

  test("of many uploads at once each is taken or is told to try again, and the ones that are not taken are not counted", async () => {
    const alice = await designer();
    const all = await Promise.all(Array.from({ length: 6 }, () => upload("/works", dark, alice)));
    const taken = all.filter((r) => r.status === 303).length;
    for (const res of all) if (res.status !== 303) assert.ok(res.status === 503 && (await res.text()).includes(WORK_PROBLEMS.busy));
    assert.ok(taken >= 1);
    const stored = await studio.stored();
    assert.equal(stored.works.length, taken);
    assert.equal(stored.sends.find((s) => String(s.key).startsWith("uploads:"))!.n, taken);
  });

  test("when the studio has as many as it keeps in all, the page says so, and what is there can still be changed", async () => {
    const alice = await designer();
    const path = await add(alice, dark);
    await studio.fillWorks(WORKS_MOST_ALL);
    const res = await upload("/works", dark, alice);
    assert.equal(res.status, 503);
    assert.match(await res.text(), /空間已經滿了，目前無法上傳新的作品。請寫信到<a href="https:\/\/[a-z.]+\/privacy">隱私權說明<\/a>/);
    assert.equal((await upload(`${path}/picture`, light, alice)).status, 303);
    assert.equal((await post(`${path}/delete`, { confirm: "yes" }, alice)).status, 303);
    await add(alice, dark);
  });

  test(`${UPLOADS_PER_DAY} uploads a day, the ones that are not taken too; the next day in Taiwan they start again`, async () => {
    const [alice, bob] = [await designer(), await designer("bob@example.com")];
    const path = await add(alice, dark);
    for (let i = 1; i < UPLOADS_PER_DAY; i++) assert.equal((await upload("/works", Uint8Array.from([1, 2, 3]), alice)).status, 400);
    const over = await upload("/works", dark, alice);
    assert.equal(over.status, 429);
    assert.ok((await over.text()).includes(WORK_PROBLEMS.uploads));
    assert.equal((await upload(`${path}/picture`, dark, alice)).status, 429);
    await add(bob, dark);
    // 16:00 UTC is midnight in Taiwan.
    await studio.setClock(new Date(Date.UTC(2026, 11, 1, 15, 59, 59)));
    assert.equal((await upload("/works", dark, alice)).status, 429);
    await studio.setClock(new Date(Date.UTC(2026, 11, 1, 16, 0, 0)));
    await add(alice, dark);
  });
});
