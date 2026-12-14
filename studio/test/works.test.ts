// A designer's works (issues #769, #770): uploading a face, what is taken and
// what is not, the check of its words, the card on it, who can read any of
// it, submitting it and what a maintainer makes of it; through the Worker's HTTP in the local workerd (test/harness.ts). The
// pictures are drawn by the back end's own tests (worker/test/face-pictures.ts).
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { block } from "../../worker/test/copy.ts";
import { accessJwt, ADMIN, certsOf, maintainerClaims, signingKey } from "../../worker/test/access.ts";
import { DARK, darkPicture, encodePng, lightPicture, smallPicture, textChunk } from "../../worker/test/face-pictures.ts";
import { type BlockContrast, CHECK_ACCOUNTS, checkWords, contrastsOf, faceContrast } from "../../worker/src/face-check.ts";
import { pageCopyOf } from "../../worker/src/face-copies.ts";
import { FACE_HEIGHT, FACE_MOST_BYTES, FACE_WIDTH, PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH } from "../../worker/src/face-list.ts";
import { cardImagePng } from "../../worker/src/pages/card-image.ts";
import type { PictureFace } from "../../worker/src/pages/proof-card.ts";
import { readPng } from "../../worker/src/png-read.ts";
import { png } from "../../worker/src/raster.ts";
import { UPLOADS_AT_ONCE, UPLOAD_LONGEST, Uploads } from "../src/uploads.ts";
import { TERMS_SHA256 } from "../src/terms.ts";
import { REASON_MOST, WORKS_MOST, WORKS_MOST_ALL, UPLOADS_PER_DAY } from "../src/work.ts";
import { WORK_PROBLEMS } from "../src/work-pages.ts";
import { disableFields, confirmRegistration } from "./registration.ts";
import { mailedCode, ORIGIN, type TestStudio, startStudio } from "./harness.ts";
import { AGREED, type WorkSettings, uploadFile, workInReview } from "./work-forms.ts";

const COOKIE = "__Host-studio-session";
/** 2026-12-01 03:04:05 UTC. */
const START = new Date(Date.UTC(2026, 11, 1, 3, 4, 5));
const REVIEW = { team_domain: ADMIN.team_domain, aud: "ab".repeat(32), notify_to: "maintainer@example.com" };
const FACE: PictureFace = { name: "work", ink: "light", shade: "standard", sha256: "", listed: { name: "", credit: "", designer: null } };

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

const upload = (path: string, file: Uint8Array | null, token: string | null, headers: Record<string, string> = SAME): Promise<Response> => uploadFile(studio, path, file, { ...headers, ...cookie(token) });

const jwt = async (): Promise<Record<string, string>> => ({ "Cf-Access-Jwt-Assertion": await accessJwt(key, { ...maintainerClaims(START), aud: [REVIEW.aud] }) });

/** Signs `email` up and logs it in; the session's token. */
async function signUp(email: string): Promise<string> {
  const who = { email, threads: email.split("@")[0]! };
  await studio.mails();
  assert.equal((await post("/signup", who, null)).status, 200);
  const code = await mailedCode(studio, who.email);
  const res = await post("/login/code", { contact_notice: "shown", ...who, code }, null);
  assert.equal(res.status, 303);
  const token = /=([A-Za-z0-9_-]{43});/.exec(res.headers.get("Set-Cookie")!)![1]!;
  await confirmRegistration(studio, `${COOKIE}=${token}`, await jwt());
  await studio.mails();
  return token;
}

const designer = (email = "alice@example.com"): Promise<string> => signUp(email);

/** Uploads a picture as a new work; the path of its page. */
async function add(token: string, file: Uint8Array): Promise<string> {
  const res = await upload("/works", file, token);
  assert.equal(res.status, 303, await res.text());
  const path = res.headers.get("Location")!;
  assert.match(path, /^\/works\/[0-9a-f]{32}$/);
  return path;
}

/** A bright top behind the date and a black bottom behind the account. */
function splitPicture(top: number): Promise<Uint8Array> {
  const rgb = new Uint8Array(FACE_WIDTH * FACE_HEIGHT * 3);
  rgb.fill(top, 0, rgb.length / 2);
  return png({ width: FACE_WIDTH, height: FACE_HEIGHT, rgb });
}

async function selectStandard(path: string, token: string): Promise<void> {
  assert.equal((await post(path, { name: "", appearance: "standard", revision: "1" }, token)).status, 303);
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
const selectedAppearance = (page: string): string | undefined =>
  /name="appearance" value="([^"]+)" form="work-editor" checked/.exec(page)?.[1];

describe("a work", () => {
  test("first upload saves the least shade needed for both the first view and reload", async () => {
    const alice = await designer();
    for (const [picture, expected] of [
      [light, "ink"], [dark, "none"],
      [await splitPicture(165), "light"], [await splitPicture(175), "standard"], [await splitPicture(185), "deep"],
    ] as const) {
      const path = await add(alice, picture);
      for (const view of ["first view", "reload"]) {
        const page = await (await get(path, alice)).text();
        assert.equal(selectedAppearance(page), expected, view);
        assert.ok(page.includes(READ));
      }
    }
  });

  test("after a lost upload response, the works list recovers the choice and a retry leaves the edited draft alone", async () => {
    const alice = await designer();
    await upload("/works", light, alice); // Discard the redirect as if the connection dropped.
    const desk = await (await get("/", alice)).text();
    const path = /href="(\/works\/[0-9a-f]{32})"/.exec(desk)?.[1];
    assert.ok(path);
    assert.equal(selectedAppearance(await (await get(path, alice)).text()), "ink");
    await selectStandard(path, alice);
    const retry = await add(alice, light);
    assert.equal(selectedAppearance(await (await get(retry, alice)).text()), "ink");
    assert.equal(selectedAppearance(await (await get(path, alice)).text()), "standard");
  });

  test("when all five fail, the best draft identifies the faint date, stays editable and cannot be submitted", async () => {
    const alice = await designer();
    const original = await splitPicture(200);
    const path = await add(alice, original);
    const page = await (await get(path, alice)).text();
    assert.equal(selectedAppearance(page), "deep");
    const [, fail] = block("studio.md", "組合的對比");
    const results = [...page.matchAll(/class="appearance-result">([^<]+)</g)].map(([, text]) => text!.replace(/\d+\.\d+/, "N"));
    assert.deepEqual(results, Array(5).fill(fail));
    const [warning, date] = block("studio.md", "一件作品", 1);
    assert.ok(page.includes(warning!) && page.includes(date!.replace("2.41", "2.85")));
    assert.deepEqual(await bytesOf(await get(`${path}/original.png?picture=1`, alice)), original);
    assert.equal((await post(path, { name: "夜晚", subject: "nature", appearance: "deep", revision: "1" }, alice)).status, 303);
    assert.equal((await get(`${path}/submit`, alice)).status, 200);
    assert.equal((await send(path, AGREED, alice)).status, 409);
    assert.match(await (await get(path, alice)).text(), /<h1>夜晚<\/h1>/);
    assert.deepEqual(await studio.askedOfBackEnd(), []);
  });

  test("upload and replacement show all five measured appearances", async () => {
    const alice = await designer();
    const path = await add(alice, light);
    const [pass, fail] = block("studio.md", "組合的對比");
    async function checkPicture(file: Uint8Array) {
      const page = await (await get(path, alice)).text();
      assert.equal(selectedAppearance(page), "ink");
      const pixels = await readPng(file, FACE_WIDTH, FACE_HEIGHT);
      const choices = [...page.matchAll(/name="appearance" value="([^"]+)"[^>]*>[\s\S]*?<span class="appearance-result">([^<]+)<\/span>/g)];
      assert.deepEqual(choices.map(([, choice]) => choice), ["none", "light", "standard", "deep", "ink"]);
      for (const [, choice, result] of choices) {
        const face = { ...FACE, ink: choice === "ink" ? "dark" : "light", shade: choice === "ink" ? "none" : choice } as PictureFace;
        const least = Math.min(...contrastsOf(face, pixels).map(({ contrast }) => contrast));
        assert.equal(result, (least >= 3 ? pass! : fail!).replace("N", (Math.floor(least * 100) / 100).toFixed(2)));
      }
    }
    await checkPicture(light);
    assert.equal((await get(`${path}/copy.png?picture=1`, alice)).status, 200);
    assert.equal((await upload(`${path}/picture?revision=1`, dark, alice)).status, 303);
    await checkPicture(dark);
    const fields = { name: "百合", subject: "plants" };
    assert.equal((await get(`${path}/copy.png?picture=1`, alice)).status, 404, "an old comparison cannot load the replacement");
    assert.equal((await post(path, { ...fields, appearance: "ink", revision: "1" }, alice)).status, 409);
    assert.equal((await post(path, { ...fields, appearance: "ink", revision: "2" }, alice)).status, 303);
    assert.match(await (await get(`${path}/submit`, alice)).text(), /disabled>送審/, "ink fails on the dark picture");
    assert.equal((await post(path, { ...fields, appearance: "standard", revision: "3" }, alice)).status, 303);
    assert.equal((await get(`${path}/submit`, alice)).status, 200, "white with standard shade can be submitted");
    assert.equal((await get(`${path}/copy.png?picture=2`, alice)).status, 200, "settings do not change the picture version");
  });

  test("autosave returns the saved contrast, frames, and revision and rejects an older editor", async () => {
    const alice = await designer();
    const path = await add(alice, light);
    const editorResponse = await get(path, alice);
    const csp = editorResponse.headers.get("Content-Security-Policy") ?? "";
    assert.match(csp, /; script-src 'self'; connect-src 'self'$/);
    assert.doesNotMatch(csp, /unsafe-/);
    const initial = await editorResponse.text();
    assert.match(initial, /id="work-save-status"[^>]*>已儲存<\/p>/);
    assert.match(initial, /<button type="submit">下一步<\/button>/);
    const save = (revision: number, fields: Record<string, string>) =>
      post(path, { revision: String(revision), ...fields }, alice, { ...SAME, Accept: "application/json" });
    const first = await save(1, { name: "百合", ink: "light", shade: "none" });
    assert.equal(first.status, 200);
    assert.match(first.headers.get("Content-Type") ?? "", /^application\/json/);
    const faint = await first.json() as { revision: number; contrast: string; frames: { short: string; long: string } };
    assert.equal(faint.revision, 2);
    assert.ok(faint.contrast.includes(NOT_READ));
    assert.doesNotMatch(faint.contrast, /送審後由人審查/);
    assert.match(faint.frames.short, /<rect x="[^"]+" y="[^"]+" width="[^"]+" height="[^"]+"/);
    assert.match(faint.frames.long, /<rect /);
    const stale = await save(1, { name: "舊分頁", ink: "dark" });
    assert.equal(stale.status, 409);
    assert.deepEqual(await stale.json(), { message: block("studio.md", "作品的錯誤訊息")[16] });
    const next = await save(2, { name: "百合", ink: "dark", shade: "light", subject: "plants" });
    assert.equal(next.status, 200);
    const clear = await next.json() as typeof faint;
    assert.equal(clear.revision, 3);
    assert.ok(clear.contrast.includes(READ) && !clear.contrast.includes(NOT_READ));
    assert.deepEqual(clear.frames, { short: "", long: "" });
    const editor = await (await get(path, alice)).text();
    assert.match(editor, /<h1>百合<\/h1>/);
    assert.match(editor, /name="appearance" value="ink" form="work-editor" checked/);
    assert.doesNotMatch(editor, />儲存<|舊分頁/);
    const tooLong = "花".repeat(41);
    const refused = await post(path, { name: tooLong, ink: "dark", subject: "plants" }, alice, SAME);
    assert.equal(refused.status, 400);
    const uncommitted = await refused.text();
    assert.ok(uncommitted.includes(`value="${tooLong}"`));
    assert.match(uncommitted, /id="work-save-status"[^>]*>儲存失敗<\/p>/);
    assert.match(uncommitted, /<button type="submit" disabled>送審<\/button>/);
  });

  test("uploaded by an approved account: its page says its words can be read and shows the two cards, each the one the back end draws", async () => {
    const alice = await designer();
    assert.match(await (await get("/", alice)).text(), /還沒上架的作品：0 件/);
    const path = await add(alice, dark);
    await selectStandard(path, alice);
    const page = await (await get(path, alice)).text();
    assert.ok(page.includes(READ) && !page.includes(NOT_READ), page);

    const pixels = await readPng(dark, FACE_WIDTH, FACE_HEIGHT);
    const copy = await readPng(await pageCopyOf(pixels), PAGE_COPY_WIDTH, PAGE_COPY_HEIGHT);
    for (const [i, which] of (["short", "long"] as const).entries()) {
      assert.ok(page.includes(`class="preview-${which}"`) && page.includes(`src="${path}/copy.png?picture=1"`));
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
    await selectStandard(path, alice);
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

  test("the four saved shade levels draw like the back end, and ink keeps the last level for white words", async () => {
    const alice = await designer();
    const path = await add(alice, dark);
    const copy = await readPng(await pageCopyOf(await readPng(dark, FACE_WIDTH, FACE_HEIGHT)), PAGE_COPY_WIDTH, PAGE_COPY_HEIGHT);
    for (const shade of ["none", "light", "standard", "deep"] as const) {
      assert.equal((await post(path, { name: "", ink: "light", shade }, alice)).status, 303);
      assert.match(await (await get(path, alice)).text(), new RegExp(`name="appearance" value="${shade}" form="work-editor" checked`));
      const expected = await cardImagePng({ words: checkWords(CHECK_ACCOUNTS[0]), face: { ...FACE, shade }, over: "none", picture: copy });
      assert.deepEqual(await bytesOf(await get(`${path}/short.png`, alice)), expected, shade);
    }
    assert.equal((await post(path, { name: "", ink: "dark", shade: "light" }, alice)).status, 303);
    const ink = await (await get(path, alice)).text();
    assert.match(ink, /name="appearance" value="ink" form="work-editor" checked/);
    assert.doesNotMatch(ink, /name="appearance" value="deep" form="work-editor" checked/);
    assert.equal((await post(path, { name: "", ink: "light" }, alice)).status, 303);
    assert.match(await (await get(path, alice)).text(), /name="appearance" value="deep" form="work-editor" checked/);
  });

  test("clearing the last visible topic still saves an empty draft when the service then goes away", async () => {
    const alice = await designer();
    const path = await add(alice, dark);
    const settings = { REVIEW, CODES_PER_DAY: "1000" };
    const save = (fields: Record<string, string>) => post(path, { appearance: "none", ...fields }, alice, { ...SAME, Accept: "application/json" });
    assert.equal((await save({ revision: "1", subject: "plants" })).status, 200);
    assert.match(await (await get(path + "/submit", alice)).text(), /value="plants" checked/);
    await studio.setSettings({ ...settings, TEST_TOPICS_UNAVAILABLE: true });
    try {
      const cleared = await save({ revision: "2" });
      assert.equal(cleared.status, 200);
      assert.ok((await cleared.json() as { subjects: string }).subjects.includes(block("studio-topics.md", "分類提示")[0]!));
      assert.doesNotMatch((await studio.stored()).works[0]!.subjects as string, /plants/);
    } finally {
      await studio.setSettings(settings);
    }
    const restored = await save({ revision: "3", "keep-subjects": "yes" });
    assert.match((await restored.json() as { subjects: string }).subjects, /value="plants">/);
  });

  test("an outage or empty list never clears saved topics and cannot authorize submission", async () => {
    const alice = await designer();
    const path = await add(alice, dark);
    const settings = { REVIEW, CODES_PER_DAY: "1000" };
    const [unavailable, empty] = block("studio-topics.md", "分類提示");
    assert.equal((await post(path, { name: "百合", ink: "light", subject: "plants" }, alice)).status, 303);
    let revision = 2;
    for (const [failure, message] of [[{ TEST_TOPICS_UNAVAILABLE: true }, unavailable], [{ TEST_TOPICS: "empty" }, empty]] as const) {
      await studio.setSettings({ ...settings, ...failure });
      try {
        const html = await (await get(path + "/submit", alice)).text();
        assert.ok(html.includes(message!) && html.includes('name="keep-subjects"'));
        assert.doesNotMatch(html, /name="subject"/);
        const saved = await post(path, { name: "百合二", appearance: "deep", revision: String(revision), "keep-subjects": "yes" }, alice, { ...SAME, Accept: "application/json" });
        assert.equal(saved.status, 200);
        assert.equal((await saved.json() as { canSubmit: boolean }).canSubmit, false);
        revision++;
        assert.equal((await post(path + "/submit", { ...AGREED, revision: String(revision) }, alice)).status, 409);
      } finally {
        await studio.setSettings(settings);
      }
      const restored = await (await get(path + "/submit", alice)).text();
      assert.match(restored, /value="plants" checked/);
      assert.match(restored, /value="百合二"/);

      // A second tab still shows the form from the outage. An unrelated error
      // must redisplay the saved selection now that the choices are back.
      const form = { appearance: "deep", revision: String(revision), "keep-subjects": "yes" };
      const failed = await post(path, { ...form, name: "花".repeat(41) }, alice);
      assert.equal(failed.status, 400);
      const corrected = await failed.text();
      assert.match(corrected, /name="subject" value="plants" checked/);
      assert.doesNotMatch(corrected, /name="keep-subjects"/);
      assert.equal((await post(path, { appearance: "deep", revision: String(revision), name: "百合二", subject: "plants" }, alice)).status, 303);
      revision++;
    }
  });

  test("other words, or other shade: the check and the card follow; a name and subjects are kept as they are", async () => {
    const alice = await designer();
    const path = await add(alice, light);
    await selectStandard(path, alice);
    const before = Buffer.from(await bytesOf(await get(`${path}/short.png`, alice)));
    for (const invalid of ["plants", "official", "politics", "popular", "new-listings", "default", "curated", ""]) {
      assert.equal((await post(path, [["ink", "dark"], ["subject", "plants"], ["subject", invalid]], alice)).status, 400);
    }
    assert.equal((await post(path, [["name", "  海棠花玻璃・夜晚 "], ["ink", "dark"], ["shade", "yes"], ["subject", "plants"], ["subject", "taiwan"]], alice)).status, 303);
    const page = await (await get(path, alice)).text();
    assert.ok(page.includes(READ), "ink words can be read on a light picture");
    assert.ok(page.includes("<h1>海棠花玻璃・夜晚</h1>") && page.includes('value="ink" form="work-editor" checked'));
    const details = await (await get(path + "/submit", alice)).text();
    assert.ok(details.includes('value="plants" checked') && details.includes('value="taiwan" checked') && !details.includes('value="food" checked'));
    assert.ok(!Buffer.from(await bytesOf(await get(`${path}/short.png`, alice))).equals(before));
    assert.equal((await studio.stored()).works[0]!.subjects, '["plants","taiwan"]', "each once, and none that is not a designer's to choose");

    // White words again, without the shade: less contrast than with it.
    const least = async (): Promise<number> => Math.min(...(JSON.parse((await studio.stored()).works[0]!.contrasts as string) as { contrast: number }[]).map((c) => c.contrast));
    await post(path, { name: "", ink: "light", shade: "yes" }, alice);
    const shaded = await least();
    await post(path, { name: "", ink: "light", shade: "none" }, alice);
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
    assert.ok(page.includes('name="appearance" value="ink"') && page.includes('value="food" checked'), "the rest of what was typed is there to be sent again");
    assert.equal((await post(path, { name: "x" }, alice)).status, 400);
    const [kept] = (await studio.stored()).works;
    assert.deepEqual([kept!.name, kept!.ink, kept!.revision], ["", "light", 1]);
  });

  test("given another picture: the rest of it stays, and it is measured again", async () => {
    const alice = await designer();
    const path = await add(alice, light);
    await post(path, { name: "換圖", ink: "light", subject: "food" }, alice);
    assert.ok((await (await get(path, alice)).text()).includes(NOT_READ));
    assert.equal((await upload(`${path}/picture?revision=2`, dark, alice)).status, 303);
    const page = await (await get(path, alice)).text();
    assert.ok(page.includes(READ) && page.includes("<h1>換圖</h1>") && (await (await get(path + "/submit", alice)).text()).includes('value="food" checked') && page.includes('src="' + path + '/copy.png?picture=2"'));
    assert.deepEqual((await studio.stored()).pictures.map((p) => p.work).filter((w) => w !== path.slice(7)), []);
    // One that is not taken leaves the work as it was.
    const small = await upload(`${path}/picture?revision=3`, await smallPicture(), alice);
    assert.equal(small.status, 400);
    assert.ok((await small.text()).includes(WORK_PROBLEMS.size));
    assert.ok((await (await get(path, alice)).text()).includes(READ));
  });

  test("plain replacement requires the revision shown and refuses a replay without counting another upload", async () => {
    const alice = await designer();
    const path = await add(alice, light);
    const target = `${path}/picture?revision=1`;
    assert.ok((await (await get(path, alice)).text()).includes(`action="${target}"`));
    assert.equal((await upload(target, dark, alice)).status, 303);
    for (const stale of [target, `${path}/picture`]) {
      const conflict = await upload(stale, light, alice);
      assert.equal(conflict.status, 409);
      assert.ok((await conflict.text()).includes(WORK_PROBLEMS.save_changed));
    }
    const { works, pictures, sends } = await studio.stored();
    assert.deepEqual(works.map(w => w.revision), [2]);
    assert.equal(sends.find(s => String(s.key).startsWith("uploads:"))!.n, 2);
    assert.deepEqual(pictures.map(p => p.kind).sort(), ["copy", "thumbnail", "whole"]);
    assert.equal((await get(`${path}/original.png?picture=1`, alice)).status, 404);
  });

  test("interactive replacement refuses invalid files and stale revisions without changing the saved picture or settings", async () => {
    const alice = await designer();
    const path = await add(alice, light);
    const fields = { name: "百合", appearance: "deep", subject: "food", series: "new", series_name: "花", revision: "1" };
    assert.equal((await post(path, fields, alice)).status, 303);
    const original = `${path}/original.png?picture=1`;
    const before = await bytesOf(await get(original, alice));
    const headers = { ...SAME, Accept: "application/json" };
    for (const [revision, file, status, message] of [
      [2, await smallPicture(), 400, WORK_PROBLEMS.size],
      [2, Uint8Array.of(255, 216, 255, 224), 400, WORK_PROBLEMS.not_png],
      [2, new Uint8Array(FACE_MOST_BYTES + 1), 413, WORK_PROBLEMS.too_large],
      [1, dark, 409, WORK_PROBLEMS.save_changed],
    ] as const) {
      const refused = await upload(`${path}/picture?revision=${revision}`, file, alice, headers);
      assert.equal(refused.status, status);
      assert.deepEqual(await refused.json(), { message });
      assert.deepEqual(await bytesOf(await get(original, alice)), before);
    }
    const replaced = await upload(`${path}/picture?revision=2`, dark, alice, headers);
    assert.equal(replaced.status, 200);
    const result = await replaced.json() as { revision: number; pictureVersion: number; appearances: Record<string, string> };
    assert.equal(result.revision, 3);
    assert.equal(Object.keys(result.appearances).length, 5);
    assert.equal((await get(original, alice)).status, 404);
    const page = await (await get(path, alice)).text();
    assert.match(page, /value="deep" form="work-editor" checked/);
    const details = await (await get(path + "/submit", alice)).text();
    assert.match(details, /value="food" checked/);
    assert.match(page, /<h1>百合<\/h1>/);
    assert.match(details, /name="series" value="[^"]+" required checked> 花<\/label>/);
    const restored = await upload(`${path}/picture?revision=3`, before, alice, headers);
    assert.equal(restored.status, 200);
    const restoredVersion = (await restored.json() as typeof result).pictureVersion;
    assert.deepEqual(await bytesOf(await get(`${path}/original.png?picture=${restoredVersion}`, alice)), before);
  });

  test("changed several times at once: what is kept of the contrast is of the picture and the words that are kept", async () => {
    const alice = await designer();
    const path = await add(alice, light);
    const changes = await Promise.all([
      upload(`${path}/picture?revision=1`, dark, alice),
      post(path, { name: "a", ink: "dark" }, alice),
      upload(`${path}/picture?revision=1`, light, alice),
      post(path, { name: "b", ink: "light", shade: "standard" }, alice),
      post(path, { name: "c", ink: "light", shade: "yes" }, alice),
    ]);
    const [first, a, second, b, c] = changes;
    assert.deepEqual([a.status, b.status, c.status], [303, 303, 303]);
    assert.ok([first, second].every(r => r.status === 303 || r.status === 409));
    assert.ok(first.status === 409 || second.status === 409, "at most one picture can replace revision 1");
    const { works, pictures } = await studio.stored();
    const [kept] = works;
    assert.equal(kept!.revision, 1 + changes.filter(r => r.status === 303).length);
    const whole = Buffer.concat(pictures.filter((p) => p.kind === "whole").sort((a, b) => Number(a.part) - Number(b.part)).map((p) => Buffer.from(p.bytes as string, "base64")));
    const pixels = await readPng(new Uint8Array(whole), FACE_WIDTH, FACE_HEIGHT);
    assert.deepEqual(rounded(JSON.parse(kept!.contrasts as string) as BlockContrast[]), rounded(contrastsOf({ ...FACE, ink: kept!.ink as "dark" | "light" }, pixels)));
  });

  test("the wall deletes only the confirmed revision, restores room and returns to the same filter", async () => {
    const alice = await designer();
    const path = await add(alice, dark);
    const home = await (await get("/?state=draft", alice)).text();
    const form = home.split(`action="${path}/delete">`)[1]!.split("</form>")[0]!;
    const fields = Object.fromEntries([...form.matchAll(/name="(revision|state)" value="([^"]+)"/g)].map(m => [m[1]!, m[2]!]));
    assert.deepEqual(fields, { revision: "1", state: "draft" });
    assert.equal((await post(`${path}/delete`, fields, alice)).status, 400);
    assert.equal((await post(path, { name: "百合", ink: "light", subject: "plants" }, alice)).status, 303);
    const remove = (revision: string) => post(`${path}/delete`, { ...fields, revision, confirm: "yes" }, alice);
    const stale = await remove("1");
    assert.equal(stale.status, 409);
    assert.ok((await stale.text()).includes(WORK_PROBLEMS.delete_changed));
    assert.equal((await send(path, AGREED, alice)).status, 303);
    assert.doesNotMatch(await (await get("/?state=draft", alice)).text(), /thumbnail.png/);
    assert.equal((await remove("2")).status, 409);
    assert.equal((await post(`${path}/withdraw`, { revision: "3" }, alice)).status, 303);
    assert.equal((await remove("2")).status, 409);
    const result = await remove("4");
    assert.deepEqual([result.status, result.headers.get("Location")], [303, "/?state=draft#quota"]);
    const back = await (await get(result.headers.get("Location")!, alice)).text();
    assert.match(back, /還沒上架的作品：0 件，最多 10 件。/);
    assert.match(back, /沒有符合篩選條件的作品。/);
    assert.equal((await remove("4")).status, 404);
  });

  test("a delete form from an expired session leaves the work intact", async () => {
    const alice = await designer();
    const path = await add(alice, dark);
    await studio.setClock(new Date(START.getTime() + 31 * 86400000));
    const expired = await post(`${path}/delete`, { confirm: "yes", revision: "1" }, alice);
    assert.equal(expired.headers.get("Location"), "/login");
    await studio.setClock(START);
    assert.equal((await get(path, alice)).status, 200);
  });

  test("deleted, once the box is ticked: nothing of it is kept", async () => {
    const alice = await designer();
    const path = await add(alice, dark);
    const unticked = await post(`${path}/delete`, {}, alice);
    assert.equal(unticked.status, 400);
    assert.ok((await unticked.text()).includes(WORK_PROBLEMS.confirm));
    assert.equal((await studio.stored()).works.length, 1);
    const res = await post(`${path}/delete`, { confirm: "yes", revision: "1" }, alice);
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
  test("an existing designer completing Threads cannot access even their own draft until confirmation", async () => {
    const alice = await designer();
    const path = await add(alice, dark);
    const original = await bytesOf(await get(`${path}/original.png?picture=1`, alice));
    await studio.asLegacyAccount("alice@example.com", true);
    const blocked = async () => {
      for (const res of [
        await get(path, alice),
        await get(`${path}/original.png?picture=1`, alice),
        await get(`${path}/thumbnail.png`, alice),
        await upload("/works", light, alice),
        await upload(`${path}/picture`, light, alice),
        await post(path, { name: "百合", ink: "light", subject: "plants" }, alice),
        await post(`${path}/submit`, { revision: "1", ...AGREED }, alice),
        await post(`${path}/delete`, { confirm: "yes", revision: "1" }, alice),
      ]) assert.deepEqual([res.status, res.headers.get("Location")], [303, "/"]);
      assert.ok(!(await (await get("/", alice)).text()).includes(path));
    };
    await blocked();
    assert.equal((await post("/threads", { threads: "@alice" }, alice)).status, 303);
    await blocked();
    await confirmRegistration(studio, `${COOKIE}=${alice}`, await jwt());
    assert.deepEqual(await bytesOf(await get(`${path}/original.png?picture=1`, alice)), original);
    assert.ok((await (await get("/", alice)).text()).includes(path));
  });

  test("nobody but its designer reads or changes a work: not without a login, not after one, not another designer", async () => {
    const [alice, bob] = [await designer(), await designer("bob@example.com")];
    const path = await add(alice, dark);
    const reads = [path, `${path}/original.png?picture=1`, `${path}/short.png`, `${path}/long.png`, `${path}/copy.png`, `${path}/thumbnail.png`];
    const read = async (request: Promise<Response>) => {
      const res = await request;
      return { status: res.status, headers: res.headers, text: await res.text() };
    };
    const tries = async (token: string | null) => [
      ...(await Promise.all(reads.map((p) => read(get(p, token))))),
      await read(post(path, { name: "x", ink: "dark" }, token)),
      await read(upload(`${path}/picture`, light, token)),
      await read(post(`${path}/delete`, { confirm: "yes", revision: "1" }, token)),
    ];
    for (const res of await tries(null)) assert.deepEqual([res.status, res.headers.get("Location")], [303, "/login"]);
    const missing = `/works/${"0".repeat(32)}`;
    for (const res of await tries(bob)) {
      assert.equal(res.status, 404);
      assert.equal(res.text, await (await get(missing, bob)).text(), "the same as one that is not there");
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
      assert.equal((await post(`${path}/delete`, { confirm: "yes", revision: "1" }, alice, headers)).status, 403);
    }
    assert.equal((await studio.stored()).works[0]!.revision, 1);
  });

  test("disabling the account deletes its works and their pictures, and no other's", async () => {
    const [alice, bob] = [await designer(), await designer("bob@example.com")];
    await add(alice, dark);
    const kept = await add(bob, dark);
    assert.equal((await post("/admin/designers/disable", await disableFields(studio, await jwt()), null, { ...SAME, ...(await jwt()) })).status, 303);
    const stored = await studio.stored();
    assert.equal(stored.sends.filter((s) => String(s.key).startsWith("uploads:")).length, 1, "nor how many times it uploaded today");
    assert.deepEqual(stored.works.map((w) => `/works/${w.id}`), [kept]);
    assert.deepEqual([...new Set(stored.pictures.map((p) => `/works/${p.work}`))], [kept]);
  });
});

describe("how many", () => {
  test("a draft upload can be found and replayed by its designer even after the last place was taken", async () => {
    const alice = await designer();
    const bob = await designer("bob@example.com");
    const operation = "344d6425-1872-4f83-814d-c43217706221";
    const query = `/works/upload?operation=${operation}`;
    const send = `/works?operation=${operation}`;
    const headers = { ...SAME, Accept: "application/json" };
    for (let i = 0; i < WORKS_MOST - 1; i++) await add(alice, dark);
    assert.deepEqual(await (await get(query, alice)).json(), { drafts: 1, today: 21, result: null });
    const first = await upload(send, light, alice, headers);
    assert.equal(first.status, 201);
    const found = await (await get(query, alice)).json() as { drafts: number; today: number; result: { id: string } };
    assert.equal(found.drafts, 0);
    assert.equal(found.today, 20);
    const { id } = found.result;
    assert.match(id, /^[0-9a-f]{32}$/);
    assert.equal(selectedAppearance(await (await get(`/works/${id}`, alice)).text()), "ink");
    assert.deepEqual(await (await get(query, bob)).json(), { drafts: 10, today: 30, result: null });
    assert.equal((await get(query, null)).headers.get("Location"), "/login");
    assert.equal((await upload(send, dark, alice, { ...headers, Origin: "https://example.com" })).status, 403);
    assert.deepEqual(await (await upload(send, dark, alice, headers)).json(), { id });
    assert.deepEqual(await (await get(query, alice)).json(), found);
    assert.equal((await post(`/works/${id}/delete`, { confirm: "yes", revision: "1" }, alice)).status, 303);
    assert.deepEqual(await (await get(query, alice)).json(), { drafts: 1, today: 20, result: { deleted: true } });
    assert.deepEqual(await (await upload(send, light, alice, headers)).json(), { deleted: true });
  });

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
    assert.equal((await upload(`${paths[0]}/picture?revision=1`, light, alice)).status, 303);
    await post(`${paths[0]}/delete`, { confirm: "yes", revision: "2" }, alice);
    await add(alice, dark);
  });

  test("of two uploads at once for the last place one is taken", async () => {
    const alice = await designer();
    for (let i = 0; i < WORKS_MOST - 1; i++) await add(alice, dark);
    const operations = [crypto.randomUUID(), crypto.randomUUID()];
    const both = await Promise.all(operations.map(operation => upload(`/works?operation=${operation}`, dark, alice)));
    assert.deepEqual(both.map((r) => r.status).sort(), [201, 409]);
    for (const [index, operation] of operations.entries()) {
      const result = await (await get(`/works/upload?operation=${operation}`, alice)).json();
      assert.equal(result.drafts, 0);
      assert.equal(Boolean(result.result?.id), both[index]?.status === 201);
    }
    assert.equal((await studio.stored()).works.length, WORKS_MOST);
  });

  test("two simultaneous requests for the same upload have one draft result", async () => {
    const alice = await designer();
    const operation = crypto.randomUUID();
    const path = `/works?operation=${operation}`;
    const sendUpload = async () => {
      const response = await upload(path, dark, alice);
      assert.ok(response.status === 200 || response.status === 201);
      return response.json();
    };
    const results = await Promise.all([sendUpload(), sendUpload()]);
    assert.deepEqual(results[0], results[1]);
    const wall = await (await get("/", alice)).text();
    assert.deepEqual([...wall.matchAll(/href="\/works\/([0-9a-f]{32})"/g)].map(match => match[1]), [results[0].id]);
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
    // Consume each stream as soon as its upload returns, while the others are still in flight.
    const statuses = await Promise.all(Array.from({ length: 6 }, async () => {
      const res = await upload(`/works?operation=${crypto.randomUUID()}`, dark, alice);
      const body = await res.json();
      if (res.status !== 201) {
        assert.equal(res.status, 503);
        assert.deepEqual(body, { problem: "busy", message: WORK_PROBLEMS.busy });
      }
      return res.status;
    }));
    const taken = statuses.filter(status => status === 201).length;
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
    assert.equal((await upload(`${path}/picture?revision=1`, light, alice)).status, 303);
    assert.equal((await post(`${path}/delete`, { confirm: "yes", revision: "2" }, alice)).status, 303);
    await add(alice, dark);
  });

  test(`${UPLOADS_PER_DAY} uploads a day, the ones that are not taken too; the next day in Taiwan they start again`, async () => {
    const [alice, bob] = [await designer(), await designer("bob@example.com")];
    const path = await add(alice, dark);
    for (let i = 1; i < UPLOADS_PER_DAY; i++) assert.equal((await upload("/works", Uint8Array.from([1, 2, 3]), alice)).status, 400);
    const over = await upload("/works", dark, alice);
    assert.equal(over.status, 429);
    assert.ok((await over.text()).includes(WORK_PROBLEMS.uploads));
    assert.equal((await upload(`${path}/picture?revision=1`, dark, alice)).status, 429);
    assert.deepEqual(await (await get("/works/upload", alice)).json(), { drafts: 9, today: 0, result: null });
    await add(bob, dark);
    // 16:00 UTC is midnight in Taiwan.
    await studio.setClock(new Date(Date.UTC(2026, 11, 1, 15, 59, 59)));
    assert.equal((await upload("/works", dark, alice)).status, 429);
    await studio.setClock(new Date(Date.UTC(2026, 11, 1, 16, 0, 0)));
    await add(alice, dark);
  });
});

/** A request of a maintainer's to the review pages. */
const review = async (path: string, fields?: Record<string, string> | [string, string][]): Promise<Response> =>
  fields === undefined ? studio.fetch(path, { headers: await jwt() }) : post(path, fields, null, { ...SAME, ...(await jwt()) });
/** The one work that is kept, as it is stored. */
const stored = async (): Promise<Record<string, unknown>> => (await studio.stored()).works[0]!;
/** The form that submits the work at `path`, sent from its page as it is now. */
const send = async (path: string, fields: Record<string, string>, token: string | null, headers: Record<string, string> = SAME): Promise<Response> =>
  post(`${path}/submit`, { revision: String((await studio.stored()).works.find((w) => `/works/${w.id}` === path)?.revision), ...fields }, token, headers);
/** A work of `token`'s in review; its path on the designer's side, and on the review pages. */
async function submitted(token: string, fields: WorkSettings = {}): Promise<{ path: string; at: string }> {
  const id = await workInReview(studio, dark, { ...SAME, ...cookie(token) }, fields);
  return { path: `/works/${id}`, at: `/admin/works/${id}` };
}
const PASS = { revision: "3", subject: "plants", code: "" };

test("incomplete measurements block a direct submission even with both consents", async () => {
  const alice = await designer();
  const path = await add(alice, dark);
  assert.equal((await post(path, { name: "百合", ink: "light", subject: "plants" }, alice)).status, 303);
  await studio.incompleteMeasurements(path.slice("/works/".length), []);
  assert.equal((await send(path, AGREED, alice)).status, 409);
  assert.equal((await stored()).state, "draft");
});

test("saving remeasures incomplete measurements even for an unselected appearance", async () => {
  const alice = await designer();
  const path = await add(alice, dark);
  const before = await stored();
  await studio.incompleteMeasurements(String(before.id), []);
  assert.equal((await post(path, { name: "百合", appearance: "none", revision: "1" }, alice)).status, 303);
  const saved = await stored();
  assert.equal(saved.appearance_contrasts, before.appearance_contrasts);
  assert.equal(saved.contrasts, before.contrasts);
});

test("incomplete measurements disable approval and block a direct request before listing", async () => {
  const alice = await designer();
  const { path, at } = await submitted(alice);
  const readings = JSON.parse(String((await stored()).contrasts));
  readings[0] = null;
  await studio.incompleteMeasurements(path.slice("/works/".length), readings);
  const page = await (await review(at)).text();
  const warning = block("studio-contrast.md", "固定帳號的對比")[9]!;
  assert.ok(page.includes(warning));
  const form = /<form [^>]*action="[^"]+\/approve">([\s\S]*?)<\/form>/.exec(page);
  assert.match(form?.[1] ?? "", /<button type="submit" disabled>/);
  const refused = await review(at + "/approve", PASS);
  assert.equal(refused.status, 409);
  assert.ok((await refused.text()).includes(warning));
  assert.equal((await stored()).state, "in_review");
  assert.deepEqual(await studio.askedOfBackEnd(), []);
});

test("withdraws a submission without deleting anything the designer needs to edit and submit again", async () => {
  const alice = await designer();
  const { path, at } = await submitted(alice, { series: "new", series_name: "海棠花玻璃" });
  const before = await bytesOf(await get(`${path}/short.png`, alice));
  await studio.mails();

  const withdrew = await post(`${path}/withdraw`, { revision: "3" }, alice);
  assert.deepEqual([withdrew.status, withdrew.headers.get("Location")], [303, path]);
  assert.match(await (await get("/", alice)).text(), /草稿，字和記號都清楚/);
  const draft = await (await get(path, alice)).text();
  assert.match(draft, /<h1>海棠花玻璃・夜晚<\/h1>/);
  assert.match(draft, /name="appearance" value="standard" form="work-editor" checked/);
  assert.match(await (await get(path + "/submit", alice)).text(), /name="subject" value="plants" checked/);
  assert.deepEqual(await bytesOf(await get(`${path}/short.png`, alice)), before);
  assert.ok(!(await (await review("/admin/works")).text()).includes(at));
  await studio.scheduled();
  assert.deepEqual(await studio.mails(), []);

  assert.equal((await post(path, { name: "百合", ink: "light", shade: "yes", subject: "plants" }, alice)).status, 303);
  const form = await (await get(path + "/submit", alice)).text();
  const series = /name="series" value="([0-9a-f]+)" required checked> 海棠花玻璃/.exec(form)?.[1];
  assert.ok(series);
  assert.equal((await send(path, AGREED, alice)).status, 303);
  assert.match(await (await review(at)).text(), /<h1>百合<\/h1>/);
});

test("a work submitted under earlier terms cannot be approved until the designer agrees again", async () => {
  const alice = await designer();
  const { path, at } = await submitted(alice);
  await studio.earlierTerms(path.slice("/works/".length));
  const [warning] = block("studio.md", "審核頁", 8);
  const page = await (await review(at)).text();
  assert.ok(page.includes(warning!));
  const form = /<form [^>]*action="[^"]+\/approve">([\s\S]*?)<\/form>/.exec(page);
  assert.match(form?.[1] ?? "", /<button type="submit" disabled>/);
  const refused = await review(at + "/approve", PASS);
  assert.equal(refused.status, 409);
  assert.ok((await refused.text()).includes(warning!));
  assert.equal((await stored()).state, "in_review");
  assert.deepEqual(await studio.askedOfBackEnd(), []);
  assert.equal((await review(`${at}/return`, { revision: PASS.revision, reason: "條款已更新。" })).status, 303);
  assert.equal((await send(path, AGREED, alice)).status, 303);
  assert.equal((await stored()).terms, TERMS_SHA256);
  assert.equal((await review(`${at}/approve`, { ...PASS, revision: "5" })).status, 303);
});

test("a withdrawn submission cannot be approved or returned, including after it is submitted again", async () => {
  const alice = await designer();
  const { path, at } = await submitted(alice);
  const approve = () => review(`${at}/approve`, PASS);
  const sendBack = () => review(`${at}/return`, { revision: PASS.revision, reason: "花太密。" });
  assert.equal((await review(at)).status, 200);
  await studio.mails();
  assert.equal((await post(`${path}/withdraw`, { revision: PASS.revision }, alice)).status, 303);
  for (const action of [approve, sendBack]) {
    const response = await action();
    assert.equal(response.status, 409);
    assert.match(await response.text(), /設計師已經撤回這件作品/);
  }
  assert.equal((await review(at)).status, 404);
  assert.equal((await send(path, AGREED, alice)).status, 303);
  assert.equal((await post(`${path}/withdraw`, { revision: PASS.revision }, alice)).status, 409);
  for (const action of [approve, sendBack]) {
    const response = await action();
    assert.equal(response.status, 409);
    assert.match(await response.text(), /打開這件作品的頁面之後，作品有了變動。/);
  }
  assert.equal((await review(at)).status, 200);
  assert.deepEqual(await studio.mails(), []);
});

test("only the designer can withdraw the current submission, and only while it is in review", async () => {
  const alice = await designer();
  const bob = await designer("bob@example.com");
  const draft = await add(alice, dark);
  assert.equal((await post(`${draft}/withdraw`, { revision: "1" }, alice)).status, 409);

  const { path, at } = await submitted(alice);
  const withdraw = (revision: string, token = alice, headers = SAME) => post(`${path}/withdraw`, { revision }, token, headers);
  assert.equal((await withdraw("3", bob)).status, 404);
  assert.equal((await withdraw("3", alice, { "Sec-Fetch-Site": "cross-site", Origin: "https://example.com" })).status, 403);
  assert.equal((await withdraw("2")).status, 409);
  assert.equal((await review(`${at}/return`, { revision: "3", reason: "花太密。" })).status, 303);
  assert.equal((await withdraw("4")).status, 409);

  assert.equal((await send(path, AGREED, alice)).status, 303);
  await studio.setBackEnd("throws");
  try {
    assert.equal((await review(`${at}/approve`, { ...PASS, revision: "5" })).status, 502);
    assert.equal((await withdraw("6")).status, 409);
  } finally {
    await studio.setBackEnd(null);
  }
  assert.equal((await review(`${at}/list`, {})).status, 303);
  assert.equal((await withdraw("7")).status, 409);
  assert.match(await (await get(path, alice)).text(), /這件作品已經在 .* 上架。/);
});

test("canvas and details round-trip independently, and an older details tab cannot overwrite or submit", async () => {
  const alice = await designer();
  const path = await add(alice, dark);
  const details = path + "/submit";
  const first = await get(details, alice);
  assert.equal(first.status, 200);
  assert.ok((await first.text()).includes("署名：@alice"));
  const fields = { step: "details", revision: "1", appearance: "none", name: "百合", series: "new", series_name: "花", subject: "plants" };
  const saved = await post(path, fields, alice);
  assert.equal(saved.headers.get("Location"), details);
  const canvas = await post(path, { step: "canvas", appearance: "deep", revision: "2" }, alice);
  assert.equal(canvas.status, 303);
  const reopened = await (await get(details, alice)).text();
  for (const field of ['value="百合"', 'checked> 花</label>', 'value="plants" checked', 'name="appearance" value="deep"']) {
    assert.ok(reopened.includes(field), field);
  }
  assert.equal((await post(path, { ...fields, revision: "2" }, alice, { ...SAME, Accept: "application/json" })).status, 409);
  const stale = await post(details, { ...AGREED, revision: "2" }, alice);
  assert.equal(stale.status, 409);
  const page = await stale.text();
  assert.ok(page.includes(WORK_PROBLEMS.changed) && page.includes('id="work-confirm"'));
  assert.doesNotMatch(page, /name="(?:agree|rights)"[^>]* checked/);
});

describe("submitting a work", () => {
  test("a return for curation alone is shown as text on both designer pages", async () => {
    const alice = await designer();
    const { path, at } = await submitted(alice);
    const option = /<input type="checkbox" name="rule" value="curation-direction"/;
    const invalid = await review(`${at}/return`, { revision: "3", rule: "curation-direction", reason: "字".repeat(REASON_MOST + 1) });
    assert.equal(invalid.status, 400);
    assert.match(await invalid.text(), new RegExp(option.source + " checked"));
    assert.equal((await review(`${at}/return`, { revision: "3", rule: "curation-direction" })).status, 303);
    const [, sentence] = block("studio.md", "退回時引用的規範");
    assert.ok(sentence);
    for (const url of ["/", path]) {
      const page = await (await get(url, alice)).text();
      const reasons = [...page.matchAll(/<p class="reason">([\s\S]*?)<\/p>/g)].map(([, content]) => content);
      assert.deepEqual(reasons, [sentence]);
    }
  });

  test("a return can cite guidelines and show their links with the written reason", async () => {
    const alice = await designer();
    const { path, at } = await submitted(alice, { series: "new", series_name: "海棠花玻璃" });
    const reviewPage = await (await review(at)).text();
    assert.deepEqual([...reviewPage.matchAll(/name="rule" value="([^"]+)"/g)].map((match) => match[1]), [
      "account-neutrality", "impersonation", "implied-assurance", "account-stance",
      "targeted-attacks", "wording", "china-symbols", "public-names", "submission-conduct", "text-contrast", "mark-visibility",
      "artwork-only", "curation-direction",
    ]);
    assert.match(reviewPage, /<h1>海棠花玻璃・夜晚<\/h1>\s*<dl>\s*<dt>系列<\/dt>\s*<dd>海棠花玻璃<\/dd>/);
    assert.equal((await review(`${at}/return`, { revision: "3", reason: " " })).status, 400);
    for (const rule of ["retired-rule", "face-text", "canvas", "submission-rights", "subjects"]) {
      assert.equal((await review(`${at}/return`, { revision: "3", rule })).status, 400, rule);
    }
    assert.deepEqual(await studio.mails(), []);

    const reason = "帳號後面的花太密。\n請留出空間。";
    const [, curation] = block("studio.md", "退回時引用的規範");
    assert.ok(curation);
    const returned = await review(`${at}/return`, [["revision", "3"], ["rule", "mark-visibility"], ["rule", "text-contrast"], ["rule", "public-names"], ["rule", "account-stance"], ["rule", "curation-direction"], ["reason", reason]]);
    assert.equal(returned.status, 303);
    const links = [
      '<p class="reason"><a href="/guidelines#account-stance">',
      '<p class="reason"><a href="/guidelines#public-names">',
      '<p class="reason"><a href="/guidelines#text-contrast">',
      '<p class="reason"><a href="/guidelines#mark-visibility">',
    ];
    for (const url of ["/", path]) {
      const page = await (await get(url, alice)).text();
      assert.ok(page.includes(`<p class="reason">${curation}</p>`));
      assert.ok(links.every((link) => page.includes(link) && page.indexOf(link) < page.indexOf(curation)));
      assert.ok(page.indexOf(curation) < page.indexOf(reason));
    }
    const guidelines = await get("/guidelines", null);
    assert.equal(guidelines.status, 200);
    const guidelinePage = await guidelines.text();
    assert.match(guidelinePage, /符合規範不保證上架/);
    assert.doesNotMatch(guidelinePage, /id="curation-direction"/);
    for (const id of ["account-stance", "public-names", "text-contrast", "mark-visibility", "canvas"]) {
      assert.ok(guidelinePage.includes(`id="${id}"`), id);
    }
    const [mail, ...more] = await studio.mails();
    assert.equal(more.length, 0);
    assert.equal(mail?.subject, "你送審的一件作品被退回");
    assert.doesNotMatch(mail?.text ?? "", /guidelines#|字讀得清楚|花太密/);
    assert.ok(!mail?.text.includes(curation));

    assert.equal((await send(path, AGREED, alice)).status, 303);
    assert.equal((await review(`${at}/return`, { revision: "5", rule: "public-names" })).status, 303);
    const again = await (await get(path, alice)).text();
    assert.match(again, /class="reason"><a href="\/guidelines#public-names">/);
    assert.doesNotMatch(again, /class="reason"><a href="\/guidelines#text-contrast"|花太密/);
    assert.ok(!again.includes(curation));
  });

  test("submitted, returned with why and a mail, changed, submitted again and approved: what the designer and the maintainer see at each step", async () => {
    const alice = await designer();
    await studio.mails();
    const path = await add(alice, dark);
    assert.equal((await post(path, { name: "百合", ink: "light", shade: "yes", subject: "plants" }, alice)).status, 303);
    assert.ok((await (await get(path, alice)).text()).includes(`action="${path}/submit"`));
    const form = await (await get(`${path}/submit`, alice)).text();
    assert.ok(form.includes("<h1>送審：百合</h1>") && form.includes(`value="${TERMS_SHA256}"`) && !/name="(?:agree|rights)"[^>]* checked/.test(form));
    const sent = await send(path, AGREED, alice);
    assert.deepEqual([sent.status, sent.headers.get("Location")], [303, path]);
    const kept = await stored();
    assert.deepEqual([kept.state, kept.submitted, kept.terms, kept.series], ["in_review", START.getTime(), TERMS_SHA256, null], "when the terms were agreed to, and which");
    assert.ok((await (await get("/", alice)).text()).includes("送審中"));
    assert.ok((await (await get(path, alice)).text()).includes("這件作品正在等待審核。"));
    assert.deepEqual(await studio.mails(), [], "no mail at once: the hourly one tells the maintainers");

    const at = `/admin${path}`;
    const list = await (await review("/admin/works")).text();
    assert.ok(list.includes("1 件作品等待審核。") && list.includes(`href="${at}"`) && list.includes("署名：@alice") && list.includes("2026-12-01 11:04 送審"));
    const shown = await (await review(at)).text();
    assert.ok(shown.includes("alice@example.com") && shown.includes("<dd>@alice</dd>") && shown.includes(READ) && shown.includes("不屬於任何系列") && shown.includes('value="plants" checked'));
    for (const which of ["short", "long", "thumbnail"]) assert.ok(Buffer.from(await bytesOf(await review(`${at}/${which}.png`))).equals(Buffer.from(await bytesOf(await get(`${path}/${which}.png`, alice)))), which);
    assert.deepEqual((await readPng(await bytesOf(await review(`${at}/picture.png`)), FACE_WIDTH, FACE_HEIGHT)).rgb, (await readPng(dark, FACE_WIDTH, FACE_HEIGHT)).rgb);

    const why = "右上角的花太密。\n請讓「第 N 張」後面乾淨一點 <b>。";
    const returned = await review(`${at}/return`, { revision: "3", reason: `  ${why.replace("\n", "\r\n")}\r\n` });
    assert.equal(returned.status, 303);
    const returnedList = await (await review(returned.headers.get("Location")!)).text();
    assert.match(returnedList, /「百合」已退回。/);
    assert.doesNotMatch(list, /「百合」已退回。/);
    const [mail, ...more] = await studio.mails();
    assert.deepEqual([mail!.to, mail!.subject, more.length], ["alice@example.com", "你送審的一件作品被退回", 0]);
    assert.ok(!mail!.text.includes("百合") && !mail!.text.includes("右上角"), "the mail has neither the work nor why");
    assert.ok((await (await review("/admin/works")).text()).includes("現在沒有等待審核的作品。"));
    assert.ok((await (await get("/", alice)).text()).includes(why.replace("<b>", "&lt;b&gt;")));
    assert.ok((await (await get(path, alice)).text()).includes(`<p class="reason">${why.replace("<b>", "&lt;b&gt;")}</p>`), "with its line breaks, as text");

    // It can be changed again, and is submitted with the box ticked again.
    await studio.setClock(new Date(START.getTime() + 3_600_000));
    assert.equal((await upload(`${path}/picture?revision=4`, dark, alice)).status, 303);
    assert.equal((await post(path, { name: "百合二", ink: "light", shade: "yes", subject: "plants" }, alice)).status, 303);
    assert.ok((await (await get(path, alice)).text()).includes(">被退回</p>"), "still returned until it is submitted");
    assert.equal((await send(path, { ...AGREED, agree: "" }, alice)).status, 400);
    assert.equal((await send(path, AGREED, alice)).status, 303);
    const again = await stored();
    assert.deepEqual([again.state, again.submitted, again.reason], ["in_review", START.getTime() + 3_600_000, null]);

    const approved = await review(`${at}/approve`, [["revision", String(again.revision)], ["subject", "plants"], ["subject", "taiwan"], ["code", ""]]);
    assert.equal(approved.status, 303);
    const listedList = await (await review(approved.headers.get("Location")!)).text();
    assert.match(listedList, /「百合二」已上架。/);
    assert.match(listedList, /href="https:\/\/test.iamreal.tw\/faces\/d-standin0">查看公開卡面<\/a>/);
    assert.doesNotMatch(await (await review(returned.headers.get("Location")!)).text(), /已退回。/);
    const last = await stored();
    assert.deepEqual([last.state, last.subjects, last.code], ["listed", '["plants","taiwan"]', "d-standin0"]);
    assert.ok((await (await get("/", alice)).text()).includes("已上架的作品"));
    assert.ok((await (await get(path, alice)).text()).includes("<dd>植物、台灣</dd>"), "the subjects the maintainer chose");
  });

  test("not without both boxes, not of other terms than these, and not a work that lacks a name, a subject or words that can be read", async () => {
    const alice = await designer();
    const path = await add(alice, dark);
    const lacks = async (): Promise<string> => /送審之前，還需要：<\/p>([\s\S]*?)<\/ul>/.exec(await (await get(path + "/submit", alice)).text())?.[1]?.replace(/<[^>]*>|\s/g, "") ?? "";
    assert.equal(await lacks(), "填寫名稱勾選至少一個分類");
    assert.equal((await get(`${path}/submit`, alice)).status, 200);
    const no = await send(path, AGREED, alice);
    assert.equal(no.status, 409);
    assert.ok((await no.text()).includes(WORK_PROBLEMS.missing));

    await post(path, { name: "百合", ink: "dark", subject: "plants" }, alice);
    assert.equal(await lacks(), block("studio.md", "一件作品", 3).at(-1), "ink words on a dark picture");
    assert.equal((await send(path, AGREED, alice)).status, 409);

    await post(path, { name: "百合", ink: "light", shade: "yes", subject: "plants" }, alice);
    assert.equal(await lacks(), "");
    for (const [fields, says] of [
      [{ terms: TERMS_SHA256, agree: "yes" }, WORK_PROBLEMS.rights],
      [{ ...AGREED, rights: "no" }, WORK_PROBLEMS.rights],
      [{ terms: TERMS_SHA256, rights: "yes" }, WORK_PROBLEMS.agree],
      [{ ...AGREED, agree: "no" }, WORK_PROBLEMS.agree],
      [{ ...AGREED, terms: "0".repeat(64) }, WORK_PROBLEMS.terms],
      [{ ...AGREED, terms: "" }, WORK_PROBLEMS.terms],
    ] as const) {
      const res = await send(path, fields, alice);
      assert.equal(res.status, 400);
      const page = await res.text();
      assert.ok(page.includes(says) && !/name="(?:agree|rights)"[^>]* checked/.test(page), says);
    }
    assert.equal((await send(path, { ...AGREED, series: "none" }, alice)).status, 409, "an old submit form must be reopened");
    assert.deepEqual([(await stored()).state, (await stored()).terms], ["draft", null]);
  });

  test("once submitted it is as it was seen: no change, no other picture, not submitted twice; an earlier delete form cannot take it back", async () => {
    const alice = await designer();
    const { path, at } = await submitted(alice);
    const before = await studio.stored();
    const uploads = before.sends;
    const changes = [
      () => post(path, { name: "x", ink: "dark" }, alice),
      () => upload(`${path}/picture`, light, alice),
      () => send(path, AGREED, alice),
    ];
    for (const change of changes) {
      const res = await change();
      assert.equal(res.status, 409);
      assert.ok((await res.text()).includes(WORK_PROBLEMS.locked));
    }
    assert.equal((await get(`${path}/submit`, alice)).status, 303);
    const after = await studio.stored();
    assert.deepEqual([after.works, after.pictures, after.sends], [before.works, before.pictures, uploads]);
    const page = await (await get(path, alice)).text();
    assert.ok(!page.includes('id="picture-form"') && !page.includes('name="appearance"') && !page.includes(`action="${path}/delete"`));
    for (const revision of ["2", "3"]) {
      assert.equal((await post(`${path}/delete`, { confirm: "yes", revision }, alice)).status, 409);
    }
    assert.equal((await review(at)).status, 200);
  });

  test("only as its page showed it: not from a page opened before it was returned, or before it was changed", async () => {
    const alice = await designer();
    const { path, at } = await submitted(alice);
    assert.equal((await review(`${at}/return`, { revision: "3", reason: "花太密。" })).status, 303);
    for (const fields of [AGREED, { ...AGREED, agree: "" }]) {
      const old = await post(`${path}/submit`, { ...fields, revision: "2" }, alice);
      assert.equal(old.status, 409);
      const page = await old.text();
      assert.ok(page.includes(WORK_PROBLEMS.changed) && page.includes("花太密。"), "the page has why it was returned");
    }
    assert.equal((await post(`${path}/submit`, AGREED, alice)).status, 409, "no revision said");
    assert.deepEqual([(await stored()).state, (await stored()).reason], ["returned", "花太密。"]);
    assert.ok((await (await get(`${path}/submit`, alice)).text()).includes('name="revision" value="4"'));
    assert.equal((await post(`${path}/submit`, { ...AGREED, revision: "4" }, alice)).status, 303);
  });

  test("submitted while it is being changed: what is in review has the contrast of its own picture, and every change is made before it or refused", async () => {
    const alice = await designer();
    const path = await add(alice, dark);
    await post(path, { name: "百合", ink: "light", shade: "yes", subject: "plants" }, alice);
    const [picture, words, sent] = await Promise.all([upload(`${path}/picture?revision=2`, light, alice), post(path, { name: "b", ink: "dark", subject: "plants" }, alice), send(path, AGREED, alice)]);
    assert.ok([picture, words, sent].every((r) => r.status === 303 || r.status === 409), [picture, words, sent].map((r) => r.status).join(" "));
    const { works, pictures } = await studio.stored();
    const kept = works[0]!;
    assert.equal(kept.state, sent.status === 303 ? "in_review" : "draft");
    const whole = Buffer.concat(pictures.filter((p) => p.kind === "whole").sort((a, b) => Number(a.part) - Number(b.part)).map((p) => Buffer.from(p.bytes as string, "base64")));
    const measured = contrastsOf({ ...FACE, ink: kept.ink as "dark" | "light" }, await readPng(new Uint8Array(whole), FACE_WIDTH, FACE_HEIGHT));
    assert.deepEqual(rounded(JSON.parse(kept.contrasts as string) as BlockContrast[]), rounded(measured));
    if (kept.state === "in_review") assert.ok(measured.every((c) => c.contrast >= 3));
  });

  test("nobody but its designer submits a work, and the review pages have no draft", async () => {
    const [alice, bob] = [await designer(), await designer("bob@example.com")];
    const path = await add(alice, dark);
    await post(path, { name: "百合", ink: "light", shade: "yes", subject: "plants" }, alice);
    for (const res of [await get(`${path}/submit`, bob), await send(path, AGREED, bob)]) assert.equal(res.status, 404);
    for (const res of [await get(`${path}/submit`, null), await send(path, AGREED, null)]) assert.deepEqual([res.status, res.headers.get("Location")], [303, "/login"]);
    assert.equal((await send(path, AGREED, alice, { "Sec-Fetch-Site": "cross-site", Origin: "https://example.com" })).status, 403);
    assert.equal((await stored()).state, "draft");
    for (const what of ["", "/picture.png", "/short.png", "/long.png", "/thumbnail.png"]) assert.equal((await review(`/admin${path}${what}`)).status, 404, what);
    assert.equal((await review(`/admin${path}/approve`, { ...PASS, revision: "2" })).status, 404);
    assert.equal((await review(`/admin${path}/return`, { revision: "2", reason: "x" })).status, 404);
  });
});

describe("a series", () => {
  test("several uploads keep one private series, including a retry after part of the batch failed", async () => {
    await studio.askedOfBackEnd();
    const alice = await designer();
    const bob = await designer("bob@example.com");
    const send = (operation: string, file: Uint8Array, fields: Record<string, string>, token = alice) =>
      uploadFile(studio, `/works?operation=${operation}`, file, { ...SAME, ...cookie(token) }, fields);
    const operations = Array.from({ length: 3 }, () => crypto.randomUUID());
    const series = { series: "new", series_name: "夜色" };
    const bad = await smallPicture();
    const tooLong = await send(operations[2]!, dark, { series: "new", series_name: "夜".repeat(4097) });
    assert.equal(tooLong.status, 400);
    assert.deepEqual(await tooLong.json(), { problem: "series_name", message: WORK_PROBLEMS.series_name });
    assert.equal((await send(operations[2]!, bad, series)).status, 400);
    assert.deepEqual((await studio.stored()).series, [], "an unsuccessful upload never creates a series");
    const paths = [];
    for (const operation of operations.slice(0, 2)) {
      const added = await send(operation!, dark, series);
      assert.equal(added.status, 201);
      paths.push(`/works/${(await added.json()).id}`);
    }
    assert.equal((await send(operations[2]!, bad, series)).status, 400);
    const [kept] = (await studio.stored()).series;
    assert.ok(kept, "both drafts keep the requested private series");
    assert.equal(kept.name, "夜色");
    const pick = `/?series=${kept.id}#work-upload`;
    const selected = new RegExp(`<option value="${kept.id}" selected>夜色</option>`);
    assert.match(await (await get(pick, alice)).text(), selected);
    assert.doesNotMatch(await (await get(pick, bob)).text(), selected);
    const forbidden = await send(crypto.randomUUID(), dark, { series: String(kept.id) }, bob);
    assert.deepEqual(await forbidden.json(), { problem: "series", message: WORK_PROBLEMS.series });
    assert.doesNotMatch(await (await get("/", bob)).text(), /夜色/);
    assert.deepEqual(await (await send(operations[0]!, dark, { series: "new", series_name: "其他系列" })).json(),
      { id: paths[0]!.split("/").at(-1) });
    const retry = await send(operations[2]!, dark, series);
    assert.equal(retry.status, 201);
    const wall = await (await get("/", alice)).text();
    assert.equal([...wall.matchAll(/<h3>夜色<\/h3>/g)].length, 1);
    assert.equal((await studio.stored()).works.filter(w => w.series === kept.id && w.name === "").length, 3);
    assert.equal((await post(paths[0]!, { name: "", appearance: "none", series: "none", revision: "1" }, alice)).status, 303);
    assert.equal((await studio.stored()).works.filter(w => w.series === kept.id).length, 2);
    assert.equal((await studio.stored()).series.length, 1);
    const existing = await send(crypto.randomUUID(), dark, { series: String(kept.id) });
    const joined = await existing.json();
    const without = await send(crypto.randomUUID(), dark, { series: "none" });
    const ungrouped = await without.json();
    assert.deepEqual([existing.status, without.status], [201, 201]);
    const drafts = (await studio.stored()).works;
    assert.equal(drafts.find(work => work.id === joined.id)?.series, kept.id);
    assert.equal(drafts.find(work => work.id === ungrouped.id)?.series, null);
    assert.deepEqual(await studio.askedOfBackEnd(), []);
  });

  test("is saved with the draft, then submitted without any series fields", async () => {
    const alice = await designer();
    const path = await add(alice, dark);
    const edit = await (await get(path + "/submit", alice)).text();
    assert.match(edit, /name="series" value="new"/);
    assert.equal((await post(path, { name: "百合", ink: "light", shade: "deep", subject: "plants", series: "new", series_name: "夜晚" }, alice)).status, 303);
    assert.match(await (await get(path + "/submit", alice)).text(), /required checked> 夜晚/);
    const reviewForm = await (await get(`${path}/submit`, alice)).text();
    assert.doesNotMatch(reviewForm.split('<form id="work-confirm"')[1]!, /name="series(_name)?"/);
    assert.equal((await send(path, AGREED, alice)).status, 303);
    assert.match(await (await get(path, alice)).text(), /<dd>夜晚<\/dd>/);
  });

  test("is made when a work is saved into it, is there for the designer's next one, and of one name there is one", async () => {
    const [alice, bob] = [await designer(), await designer("bob@example.com")];
    const first = await submitted(alice, { series: "new", series_name: " 海棠花玻璃 " });
    const [made] = (await studio.stored()).series;
    assert.deepEqual([made!.name, (await stored()).series], ["海棠花玻璃", made!.id]);
    assert.ok((await (await get(first.path, alice)).text()).includes("<dd>海棠花玻璃</dd>"));
    assert.ok((await (await review(first.at)).text()).includes("<dd>海棠花玻璃</dd>"));
    await submitted(alice, { series: String(made!.id) });
    await submitted(alice, { series: "new", series_name: "海棠花玻璃" });
    assert.equal((await studio.stored()).series.length, 1);
    assert.ok((await studio.stored()).works.every((w) => w.series === made!.id));

    // Another designer has none of it, not by its ID either; their own of that name is another.
    const path = await add(bob, dark);
    await post(path, { name: "百合", ink: "light", shade: "yes", subject: "plants" }, bob);
    assert.ok(!(await (await get(path + "/submit", bob)).text()).includes("海棠花玻璃"));
    const theirs = await post(path, { name: "百合", ink: "light", subject: "plants", series: String(made!.id) }, bob);
    assert.equal(theirs.status, 400);
    assert.ok((await theirs.text()).includes(WORK_PROBLEMS.series));
    assert.equal((await post(path, { name: "百合", ink: "light", subject: "plants", series: "new", series_name: "海棠花玻璃" }, bob)).status, 303);
    assert.equal((await studio.stored()).series.length, 2);
  });

  test("of a returned work is chosen already, and is gone with its last work", async () => {
    const alice = await designer();
    const { path, at } = await submitted(alice, { series: "new", series_name: "海棠花玻璃" });
    assert.equal((await review(`${at}/return`, { revision: "3", reason: "花太密。" })).status, 303);
    const [made] = (await studio.stored()).series;
    assert.ok((await (await get(path + "/submit", alice)).text()).includes(`value="${String(made!.id)}" required checked`));
    assert.equal((await post(path, { name: "百合", ink: "light", subject: "plants", series: "new", series_name: "夜晚" }, alice)).status, 303);
    assert.equal((await send(path, AGREED, alice)).status, 303);
    assert.deepEqual((await studio.stored()).series.map((s) => s.name), ["夜晚"]);
    assert.equal((await post(`${path}/withdraw`, { revision: "6" }, alice)).status, 303);
    assert.equal((await post(`${path}/delete`, { confirm: "yes", revision: "7" }, alice)).status, 303);
    assert.deepEqual((await studio.stored()).series, []);
  });

  test("a new one has a name, and a name that was typed is not passed over: it can never be given later", async () => {
    const alice = await designer();
    const path = await add(alice, dark);
    await post(path, { name: "百合", ink: "light", shade: "yes", subject: "plants" }, alice);
    for (const [fields, says] of [
      [{ series: "new", series_name: " " }, WORK_PROBLEMS.series_name],
      [{ series: "new", series_name: "字".repeat(41) }, WORK_PROBLEMS.series_name],
      [{ series: "none", series_name: "夜晚" }, WORK_PROBLEMS.series_unclear],
    ] as const) {
      const res = await post(path, { name: "百合", ink: "light", subject: "plants", ...fields }, alice);
      assert.equal(res.status, 400);
      const page = await res.text();
      assert.ok(page.includes(says) && page.includes(`value="${fields.series}" required checked`) && page.includes(`value="${fields.series_name.trim()}"`), says);
    }
    assert.deepEqual([(await studio.stored()).series, (await stored()).state], [[], "draft"]);
  });

  test("goes with the account when it is disabled, and no other's does", async () => {
    const [alice, bob] = [await designer(), await designer("bob@example.com")];
    await submitted(alice, { series: "new", series_name: "海棠花玻璃" });
    await submitted(bob, { series: "new", series_name: "夜晚" });
    assert.equal((await review("/admin/designers/disable", await disableFields(studio, await jwt()))).status, 303);
    const left = await studio.stored();
    assert.deepEqual([left.series.map((s) => s.name), left.works.length], [["夜晚"], 1]);
    assert.ok((await (await review("/admin/works")).text()).includes("1 件作品等待審核。"));
  });
});

describe("a maintainer", () => {
  test("approves with one subject or more; a code may be given and appears only in the designer's public face link", async () => {
    const alice = await designer();
    const { path, at } = await submitted(alice);
    assert.doesNotMatch(await (await review(at)).text(), /是不是政治類|name="political"/);
    for (const invalid of ["plants", "politics", "official", "popular", "new-listings", "curated", "default", ""]) {
      assert.equal((await review(`${at}/approve`, [["revision", "3"], ["subject", "plants"], ["subject", invalid]])).status, 409);
    }
    for (const [fields, says] of [
      [{ revision: "3", code: "" }, "請勾選至少一個分類。"],
      [{ ...PASS, code: "Night" }, "代號的格式不對"],
      [{ ...PASS, code: "a-code-too-long" }, "代號的格式不對"],
      [{ ...PASS, code: "island" }, "代號的格式不對"],
    ] as const) {
      const res = await review(`${at}/approve`, fields);
      assert.equal(res.status, 400);
      const page = await res.text();
      assert.ok(page.includes(says) && page.includes(`name="code" type="text" autocomplete="off" value="${fields.code}"`), says);
    }
    assert.equal((await stored()).state, "in_review");
    assert.equal((await review(`${at}/approve`, { ...PASS, code: "qx-night" })).status, 303);
    const kept = await stored();
    assert.deepEqual([kept.state, kept.code], ["listed", "qx-night"]);
    const home = await (await get("/", alice)).text();
    const work = await (await get(path, alice)).text();
    const faceLink = 'href="https://test.iamreal.tw/faces/qx-night"';
    assert.ok(work.includes(faceLink));
    for (const text of [home, work.replace(faceLink, "")]) assert.doesNotMatch(text, /qx-night|代號|政治/);
    assert.equal((await post(path, { name: "x", ink: "light" }, alice)).status, 409);
  });

  test("returns only with a reason", async () => {
    const alice = await designer();
    const { at } = await submitted(alice);
    await studio.mails();
    for (const reason of ["", " \r\n ", "字".repeat(REASON_MOST + 1), "字".repeat(5 * REASON_MOST), "a\u0000b"]) {
      const res = await review(`${at}/return`, { revision: "3", reason });
      assert.equal(res.status, 400);
      const [, , problem] = block("studio.md", "審核頁", 7);
      assert.ok(problem && (await res.text()).includes(problem));
    }
    assert.deepEqual([(await stored()).state, await studio.mails()], ["in_review", []]);
    assert.equal((await review(`${at}/return`, { revision: "3", reason: "😀".repeat(REASON_MOST) })).status, 303, "the longest there is fits the form");
  });

  test("approves and returns what they saw: a page of an earlier revision does neither, and of two presses one does", async () => {
    const alice = await designer();
    const { path, at } = await submitted(alice);
    assert.equal((await review(`${at}/return`, { revision: "3", reason: "花太密。" })).status, 303);
    assert.equal((await upload(`${path}/picture?revision=4`, dark, alice)).status, 303);
    assert.equal((await send(path, AGREED, alice)).status, 303);
    // One with something wrong in it too: it does not come back as a page of the work as it is now.
    const staleReviews = [
      ["approve", PASS],
      ["approve", { ...PASS, code: "BAD" }],
      ["return", { revision: "3", reason: "x" }],
      ["return", { revision: "3", reason: "" }],
      ["approve", { ...PASS, revision: "" }],
    ] as const;
    // Read each body before the next request. Miniflare wraps Undici's stream,
    // which Undici can cancel when its original response is garbage-collected.
    for (const [action, fields] of staleReviews) {
      const res = await review(`${at}/${action}`, fields);
      assert.equal(res.status, 409);
      assert.ok((await res.text()).includes("打開這件作品的頁面之後，作品有了變動。"));
    }
    const revision = String((await stored()).revision);
    const both = await Promise.all([review(`${at}/approve`, { ...PASS, revision }), review(`${at}/return`, { revision, reason: "花太密。" })]);
    assert.equal(both.filter((r) => r.status === 303).length, 1);
  });

  test("is told when the mail of a return did not go: the work is returned all the same", async () => {
    const alice = await designer();
    const { path, at } = await submitted(alice);
    await studio.failMail(true);
    try {
      const res = await review(`${at}/return`, { revision: "3", reason: "花太密。" });
      assert.equal(res.status, 502);
      const warning = await res.text();
      assert.ok(warning.includes("作品已經退回，但通知信沒有寄出。"));
      const back = /<a href="([^"]+)">回到清單<\/a>/.exec(warning)![1]!;
      assert.match(await (await review(back)).text(), /「海棠花玻璃・夜晚」已退回。/);
    } finally {
      await studio.failMail(false);
    }
    assert.ok((await (await get(path, alice)).text()).includes("花太密。"));
  });

  test("gets one mail an hour of the works submitted, with nothing of a designer or a work in it; one submitted again counts again", async () => {
    const alice = await designer();
    const { path, at } = await submitted(alice, { series: "new", series_name: "夜晚的系列" });
    await submitted(alice);
    await studio.scheduled();
    await studio.mails();
    const hour = async (n: number): Promise<string[]> => {
      await studio.setClock(new Date(START.getTime() + n * 3_600_000));
      await studio.scheduled();
      const mails = await studio.mails();
      assert.ok(mails.every((m) => m.to === REVIEW.notify_to));
      return mails.map((m) => `${m.subject}\n${m.text}`);
    };
    assert.deepEqual(await hour(1), [], "both were told of");
    assert.equal((await review(`${at}/return`, { revision: "3", reason: "花太密。" })).status, 303);
    await studio.mails();
    assert.deepEqual(await hour(2), [], "a returned one is not waiting");
    assert.equal((await send(path, AGREED, alice)).status, 303);
    const [mail, ...more] = await hour(3);
    assert.equal(mail, `設計師後台有 1 件新送審的作品\n設計師後台（test-studio.iamreal.tw）有 1 件新送審的作品還沒通知過，等待審核。\n\n審核頁：${ORIGIN}/admin/works\n`);
    assert.deepEqual(more, []);
  });
});

test("a work made before works were submitted is a draft, with all that was kept of it", async () => {
  const alice = await designer();
  const path = await add(alice, dark);
  await selectStandard(path, alice);
  const before = await stored();
  const card = await bytesOf(await get(`${path}/short.png`, alice));
  await studio.beforeSubmissions();
  assert.deepEqual(await stored(), before);
  assert.match(await (await get(path, alice)).text(), /name="appearance" value="standard" form="work-editor" checked/);
  assert.deepEqual(await bytesOf(await get(`${path}/short.png`, alice)), card);
  await post(path, { name: "百合", ink: "light", shade: "standard", subject: "plants" }, alice);
  assert.equal((await send(path, AGREED, alice)).status, 303);
});
