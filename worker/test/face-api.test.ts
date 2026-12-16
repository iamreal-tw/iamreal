// The three endpoints a client choosing a face asks (docs/api/card-proof.md;
// #726): the list of faces, a preview of a card with another face, and what
// a card page says now. Through the Worker, with faces the tests list
// themselves (test/face-pictures.ts). That the short ID is never in the
// address, that neither request leaves anything behind (the connection log,
// the live log, the page and its link preview), and what each refuses.
// Their rate limits are test/rate-limit.test.ts.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { DRAWING } from "../src/pages/card-image.ts";
import { codeBlocks, copySection } from "./copy.ts";
import { DARK, darkPicture, lightPicture } from "./face-pictures.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { CARD_A, CARD_B, cardStarting, cardVersion, pagesWorld, r } from "./pages.ts";
import { readPng } from "./png.ts";
import { assertSameBytes } from "./same-bytes.ts";

let worker: TestWorker;
let dark: Uint8Array;
let light: Uint8Array;
/** A designer's account, as the list of faces says it (#919). */
const DESIGNER = "ds-7k2q9fm4";

const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const fields = (code: string, name: string, more: Record<string, unknown> = {}): Record<string, unknown> => ({ code, name, credit: "以 AI 繪製", creditUrl: "", ink: "light", shade: true, licence: "repository", designer: "official", ...more });
/** The version of the link preview of a card drawn with the face `face` (worker/README.md, 每一張島民證明的預覽圖). */
const versionOf = (face: string, account: string, checked: string, ordinal: number): string => createHash("sha256").update(`iamreal card image ${DRAWING}\nface ${face}\naccount ${account}\nchecked ${checked}\nordinal ${ordinal}\nover none\n`).digest("hex").slice(0, 12);

/** Cards: A (@alice, 2026-11-06), C (withdrawn from every account), B (@bob, two card proofs today). */
const SCOPED_A = cardStarting(CARD_A);
const SCOPED_B = cardStarting(CARD_B);
const CARD_C = "5QWERTYZ23";
const SCOPED_C = cardStarting(CARD_C);
const TODAY = "2026-11-20";
const NEW_LISTINGS_NAME = () => codeBlocks(copySection("faces.md", "分類「新上架」"))[0]![0]!;

before(async () => {
  worker = await startWorker();
  await worker.setVerifier("stand-in");
  [dark, light] = [await darkPicture(), await lightPicture()];
  // Faces here share two pictures, as codes could before #1688: the list and its pictures are read by hash.
  await worker.faces.sharePictures(true);
  await worker.setClock(new Date("2026-11-01T00:00:00Z"));
  assert.equal(await worker.faces.setCategory("glass", "海棠花玻璃", 1, []), "done");
  assert.equal(await worker.faces.setCategory("animals", "台灣的動物", 2, []), "done");
  for (const [f, categories, picture] of [
    [fields("glass-night", "海棠花玻璃・夜晚"), ["glass"], dark],
    [fields("glass-white", "海棠花玻璃・白", { ink: "dark", shade: false }), ["glass"], light],
    [fields("black-bear", "台灣黑熊", { credit: "島民證明", creditUrl: "https://example.com/bear", designer: DESIGNER }), ["animals", "glass"], dark],
    [fields("early", "千島醬", { maxOrdinal: 2 }), ["animals"], dark],
    [fields("gone", "下架的卡面"), ["animals"], dark],
  ] as const) assert.equal((await worker.faces.list(f, categories, picture)).listed, true, String(f.code));
  assert.equal(await worker.faces.setRow(["black-bear", "glass-white", "early", "gone"]), "done");
  assert.equal(await worker.faces.ban("gone"), "done");
  await pagesWorld(worker, TODAY, [r("2026-11-06", SCOPED_A, "threads:alice"), r("2026-11-07", SCOPED_C, "threads:carol"), r("2026-11-08", SCOPED_C), r(TODAY, SCOPED_B, "threads:bob"), r(TODAY, SCOPED_B, "threads:bob")], { dailyLimit: "3" });
});
after(() => worker.close());

const post = (path: string, body: unknown): Promise<Response> => worker.fetch(path, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });

describe("the list of faces", () => {
  test("the cacheable limited list has only offered limited faces", async () => {
    const response = await worker.fetch("/api/v1/limited-faces");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "public, max-age=300");
    assert.deepEqual(await response.json(), { faces: [{
      code: "early", name: "千島醬", credit: "以 AI 繪製", credit_url: null,
      thumbnail: `/face-img/${sha256(dark)}.360.png`, designer: "official", designer_sees_use: false, max_ordinal: 2,
    }] });
    assert.equal(await worker.faces.changeOffering("early", "stop"), "done");
    assert.deepEqual(await (await worker.fetch("/api/v1/limited-faces")).json(), { faces: [] });
    assert.equal(await worker.faces.changeOffering("early", "resume"), "done");
    assert.equal(await worker.faces.ban("early"), "done");
    assert.deepEqual(await (await worker.fetch("/api/v1/limited-faces")).json(), { faces: [] });
    assert.equal(await worker.faces.unban("early"), "done");
  });

  test("every listed face with its code, name, credit, thumbnail, designer; the categories in order with their faces; the row; nothing unlisted; the category of the server first; kept by a cache", async () => {
    const res = await worker.fetch("/api/v1/faces");
    assert.equal(res.status, 200);
    assert.deepEqual([res.headers.get("Content-Type"), res.headers.get("Cache-Control"), res.headers.get("X-Content-Type-Options")], ["application/json", "public, max-age=300", "nosniff"]);
    assert.match(res.headers.get("X-Request-Id") ?? "", /^[0-9a-f]{16}$/);
    const [d, l] = [sha256(dark), sha256(light)];
    // Exactly these keys, of the answer and of each face: an app that was built while the answer had more reads it without them (#913).
    assert.deepEqual(await res.json(), {
      faces: [
        { code: "black-bear", name: "台灣黑熊", credit: "島民證明", credit_url: "https://example.com/bear", thumbnail: `/face-img/${d}.360.png`, designer: DESIGNER, designer_sees_use: true },
        { code: "glass-night", name: "海棠花玻璃・夜晚", credit: "以 AI 繪製", credit_url: null, thumbnail: `/face-img/${d}.360.png`, designer: "official", designer_sees_use: false },
        { code: "glass-white", name: "海棠花玻璃・白", credit: "以 AI 繪製", credit_url: null, thumbnail: `/face-img/${l}.360.png`, designer: "official", designer_sees_use: false },
      ],
      categories: [
        { code: "popular", name: "熱門", faces: ["black-bear", "glass-night", "glass-white"] },
        { code: "new-listings", name: NEW_LISTINGS_NAME(), faces: ["black-bear", "glass-night", "glass-white"] },
        { code: "glass", name: "海棠花玻璃", faces: ["glass-night", "glass-white", "black-bear"] },
        { code: "animals", name: "台灣的動物", faces: ["black-bear"] },
      ],
      row: ["black-bear", "glass-white"],
    });
  });

  test("no `likes`, of the answer or of a face: the back end keeps none (#913)", async () => {
    const list = (await (await worker.fetch("/api/v1/faces")).json()) as { faces: Record<string, unknown>[] };
    assert.deepEqual(Object.keys(list), ["faces", "categories", "row"]);
    assert.ok(list.faces.length > 0);
    for (const face of list.faces) assert.equal(Object.hasOwn(face, "likes"), false, String(face.code));
  });

  test("a category appears only while it has a selectable face (#1865)", async () => {
    const category = async () => {
      const response = await worker.fetch("/api/v1/faces");
      assert.equal(response.status, 200);
      const { categories } = await response.json() as { categories: { code: string; faces: string[] }[] };
      return categories.find(c => c.code === "plan");
    };
    assert.equal(await worker.faces.makeCategory("plan", "題材規劃"), "done");
    try {
      assert.equal(await category(), undefined);
      assert.equal(await worker.faces.addFaces("plan", ["black-bear"]), "done");
      assert.deepEqual((await category())?.faces, ["black-bear"]);
      assert.equal(await worker.faces.changeOffering("black-bear", "stop"), "done");
      assert.equal(await category(), undefined);
      assert.equal(await worker.faces.changeOffering("black-bear", "resume"), "done");
      assert.deepEqual((await category())?.faces, ["black-bear"]);
      assert.equal(await worker.faces.dropFace("plan", "black-bear"), "done");
      assert.equal(await category(), undefined);
    } finally {
      await worker.faces.changeOffering("black-bear", "resume");
      await worker.faces.dropFace("plan", "black-bear");
      await worker.faces.removeCategory("plan");
    }
  });

  test("membership in politics takes a face out of both server categories until it is removed (#1054)", async () => {
    const list = async (): Promise<{ categories: { code: string; name: string; faces: string[] }[]; row: string[] }> => {
      const res = await worker.fetch("/api/v1/faces");
      assert.equal(res.status, 200);
      return await res.json();
    };
    const before = await list();
    assert.equal(await worker.faces.makeCategory("politics", "政治"), "done");
    assert.deepEqual(await list(), before, "an empty politics category is omitted");
    assert.equal(await worker.faces.addFaces("politics", ["black-bear"]), "done");
    try {
      const after = await list();
      assert.deepEqual(after.categories, [
        { code: "popular", name: "熱門", faces: ["glass-night", "glass-white"] },
        { code: "new-listings", name: NEW_LISTINGS_NAME(), faces: ["glass-night", "glass-white"] },
        ...before.categories.slice(2),
        { code: "politics", name: "政治", faces: ["black-bear"] },
      ]);
      assert.deepEqual(after.row, before.row);
    } finally {
      assert.equal(await worker.faces.dropFace("politics", "black-bear"), "done");
    }
    assert.deepEqual(await list(), before, "both server categories include the face again");
  });

  test("a thumbnail is the face's picture, 360 wide, a PNG cached for one day; one that is not there is the 404 page", async () => {
    const res = await worker.fetch(`/face-img/${sha256(dark)}.360.png`);
    assert.deepEqual([res.status, res.headers.get("Content-Type"), res.headers.get("Cache-Control")], [200, "image/png", "public, max-age=86400, must-revalidate"]);
    const image = readPng(new Uint8Array(await res.arrayBuffer()));
    assert.deepEqual([image.width, image.height], [360, 227]);
    assert.deepEqual([...image.rgb.subarray(0, 3)], [...DARK.field], "the picture's field at the top left");
    assert.equal((await worker.fetch(`/face-img/${"0".repeat(64)}.360.png`)).status, 404);
    assert.equal((await worker.fetch(`/face-img/${sha256(dark)}.361.png`)).status, 404);
    assert.equal((await worker.fetch(`/faces/${sha256(dark)}.360.png`)).status, 404, "the old address on this site");
  });
});

describe("a preview of a card with a face", () => {
  test("the short ID and the face's code in the body: the card's link preview as it would be with that face, and the page and its link preview are as they were", async () => {
    const page = await (await worker.fetch(`/p/${CARD_A}`)).text();
    const usual = cardVersion("alice", "2026-11-06", 1);
    assert.ok(page.includes(`card.png?v=${usual}`));
    const preview = await post("/api/v1/face-preview", { short_id: CARD_A, face: "black-bear" });
    assert.equal(preview.status, 200, await preview.clone().text());
    assert.deepEqual([preview.headers.get("Content-Type"), preview.headers.get("Cache-Control")], ["image/png", "no-store"]);
    const png = new Uint8Array(await preview.arrayBuffer());
    const image = readPng(png);
    assert.deepEqual([image.width, image.height], [1200, 630]);
    // A second time, the same image.
    assertSameBytes(await (await post("/api/v1/face-preview", { short_id: CARD_A, face: "black-bear" })).arrayBuffer(), png);
    // Nothing changed: the page, and the address of its link preview.
    assert.equal(await (await worker.fetch(`/p/${CARD_A}`)).text(), page);
    const old = await worker.fetch(`/p/${CARD_A}/card.png?v=${usual}`);
    assert.equal(old.status, 200);
    // Once the card has chosen the face, its link preview is the preview, pixel for pixel.
    await worker.faces.choose(SCOPED_A, "black-bear");
    try {
      const chosen = await worker.fetch(`/p/${CARD_A}/card.png?v=${versionOf("black-bear", "alice", "2026-11-06", 1)}`);
      assert.equal(chosen.status, 200);
      assertSameBytes(readPng(new Uint8Array(await chosen.arrayBuffer())).rgb, image.rgb, "the preview is the link preview with that face");
    } finally {
      await worker.faces.choose(SCOPED_A, null);
    }
  });

  test("a face with ink words, on another card", async () => {
    const res = await post("/api/v1/face-preview", { short_id: CARD_B, face: "glass-white" });
    assert.equal(res.status, 200);
    const image = readPng(new Uint8Array(await res.arrayBuffer()));
    assert.deepEqual([...image.rgb.subarray((343 * 1200 + 865) * 3, (343 * 1200 + 865) * 3 + 3)], [90, 150, 170], "the light picture's spot");
  });

  test("a short ID of no card, of a card with no account, of two cards; a face not in the list or unlisted: each its own error", async () => {
    const refused = async (body: unknown): Promise<[number, unknown]> => {
      const res = await post("/api/v1/face-preview", body);
      return [res.status, await res.json()];
    };
    assert.deepEqual(await refused({ short_id: "2222222222", face: "black-bear" }), [404, { error: "proof_unknown" }]);
    assert.deepEqual(await refused({ short_id: CARD_C, face: "black-bear" }), [404, { error: "proof_unknown" }], "withdrawn from every account");
    assert.deepEqual(await refused({ short_id: CARD_A, face: "nobody" }), [404, { error: "face_unknown" }]);
    assert.deepEqual(await refused({ short_id: CARD_A, face: "gone" }), [404, { error: "face_unknown" }], "unlisted");
    assert.deepEqual(await refused({ short_id: CARD_A, face: "island" }), [404, { error: "face_unknown" }]);
  });

  test("a request that is not well formed is malformed: the short ID in another spelling than its one, a key too many or too few", async () => {
    for (const body of ["{", "[]", { short_id: CARD_A }, { face: "black-bear" }, { short_id: CARD_A, face: "black-bear", more: 1 }, { short_id: CARD_A.toLowerCase(), face: "black-bear" }, { short_id: CARD_A, face: 3 }, { short_id: "7K2Q9FM4X", face: "black-bear" }]) {
      const res = await post("/api/v1/face-preview", body);
      assert.deepEqual([res.status, await res.json()], [400, { error: "malformed" }], JSON.stringify(body));
    }
    const get = await worker.fetch("/api/v1/face-preview");
    assert.deepEqual([get.status, get.headers.get("Allow")], [405, "POST"]);
  });
});

describe("what a card page says now", () => {
  test("the account, the ordinal, the last card proof, the face and the version of the link preview, and the card's records today out of the daily limit", async () => {
    const res = await post("/api/v1/card-page", { short_id: CARD_A });
    assert.deepEqual([res.status, res.headers.get("Cache-Control")], [200, "no-store"]);
    assert.deepEqual(await res.json(), { cards: [{ account: "alice", ordinal: 1, last_card_proof: "2026-11-06", face: null, card_image_version: cardVersion("alice", "2026-11-06", 1), proofs_today: 0 }], daily_limit: 3 });
    const b = await post("/api/v1/card-page", { short_id: CARD_B });
    assert.deepEqual(await b.json(), { cards: [{ account: "bob", ordinal: 3, last_card_proof: TODAY, face: null, card_image_version: cardVersion("bob", TODAY, 3), proofs_today: 2 }], daily_limit: 3 });
  });

  test("a card drawn with a face of the list: the face and the version with it; the default face for a card that chose none", async () => {
    await worker.faces.choose(SCOPED_A, "black-bear");
    try {
      const res = await post("/api/v1/card-page", { short_id: CARD_A });
      const body = (await res.json()) as { cards: Record<string, unknown>[] };
      assert.deepEqual(body.cards[0]!.face, { code: "black-bear", name: "台灣黑熊", credit: "島民證明", credit_url: "https://example.com/bear" });
      assert.equal(body.cards[0]!.card_image_version, versionOf("black-bear", "alice", "2026-11-06", 1));
    } finally {
      await worker.faces.choose(SCOPED_A, null);
    }
    assert.equal(await worker.faces.setDefault("glass-white"), "done");
    try {
      const body = (await (await post("/api/v1/card-page", { short_id: CARD_B })).json()) as { cards: Record<string, unknown>[] };
      assert.deepEqual(body.cards[0]!.face, { code: "glass-white", name: "海棠花玻璃・白", credit: "以 AI 繪製", credit_url: null });
      assert.equal(body.cards[0]!.card_image_version, versionOf("glass-white", "bob", TODAY, 3));
    } finally {
      assert.equal(await worker.faces.setDefault(null), "done");
    }
  });

  test("a short ID that resolves to no card with an account is its own error; one that is not well formed is malformed", async () => {
    for (const short of ["2222222222", CARD_C]) {
      const res = await post("/api/v1/card-page", { short_id: short });
      assert.deepEqual([res.status, await res.json()], [404, { error: "proof_unknown" }], short);
    }
    for (const body of ["{", { short_id: CARD_A, face: "x" }, { short_id: "7k2q9fm4xd" }, {}]) {
      const res = await post("/api/v1/card-page", body);
      assert.deepEqual([res.status, await res.json()], [400, { error: "malformed" }], JSON.stringify(body));
    }
    assert.equal((await worker.fetch(`/api/v1/card-page?short_id=${CARD_A}`)).status, 405, "never by its address");
  });
});

describe("the image of a card", () => {
  test("the short ID and the ordinal in the body: the card's link preview as it is now, pixel for pixel; again after it chose a face", async () => {
    const res = await post("/api/v1/card-image", { short_id: CARD_A, ordinal: 1 });
    assert.equal(res.status, 200, await res.clone().text());
    assert.deepEqual([res.headers.get("Content-Type"), res.headers.get("Cache-Control")], ["image/png", "no-store"]);
    const pixels = readPng(new Uint8Array(await res.arrayBuffer())).rgb;
    const link = await worker.fetch(`/p/${CARD_A}/card.png?v=${cardVersion("alice", "2026-11-06", 1)}`);
    assert.equal(link.status, 200);
    assertSameBytes(readPng(new Uint8Array(await link.arrayBuffer())).rgb, pixels);
    await worker.faces.choose(SCOPED_A, "black-bear");
    try {
      const chosen = readPng(new Uint8Array(await (await post("/api/v1/card-image", { short_id: CARD_A, ordinal: 1 })).arrayBuffer()));
      const preview = readPng(new Uint8Array(await (await post("/api/v1/face-preview", { short_id: CARD_A, face: "black-bear" })).arrayBuffer()));
      assertSameBytes(chosen.rgb, preview.rgb, "the face it chose");
    } finally {
      await worker.faces.choose(SCOPED_A, null);
    }
  });

  test("an ordinal no card of the short ID has, a short ID of no card or of a card with no account: proof_unknown; anything else malformed", async () => {
    for (const body of [{ short_id: CARD_A, ordinal: 3 }, { short_id: "2222222222", ordinal: 1 }, { short_id: CARD_C, ordinal: 2 }]) {
      const res = await post("/api/v1/card-image", body);
      assert.deepEqual([res.status, await res.json()], [404, { error: "proof_unknown" }], JSON.stringify(body));
    }
    for (const body of ["{", { short_id: CARD_A }, { short_id: CARD_A, ordinal: "1" }, { short_id: CARD_A, ordinal: 0 }, { short_id: CARD_A, ordinal: 1.5 }, { short_id: CARD_A.toLowerCase(), ordinal: 1 }, { short_id: CARD_A, ordinal: 1, face: "x" }]) {
      const res = await post("/api/v1/card-image", body);
      assert.deepEqual([res.status, await res.json()], [400, { error: "malformed" }], JSON.stringify(body));
    }
    const get = await worker.fetch("/api/v1/card-image");
    assert.deepEqual([get.status, get.headers.get("Allow")], [405, "POST"]);
  });
});

describe("what neither request leaves behind", () => {
  test("no entry in the connection log, and no line of the live log with the short ID", async () => {
    await worker.emptyConnectionLog();
    const lines = worker.logLines().length;
    for (const short of [CARD_A, CARD_B, "2222222222"]) {
      await post("/api/v1/face-preview", { short_id: short, face: "glass-night" });
      await post("/api/v1/card-page", { short_id: short });
      await post("/api/v1/card-image", { short_id: short, ordinal: 1 });
    }
    await worker.fetch("/api/v1/faces");
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.deepEqual(await worker.connectionLog(), []);
    const written = worker.logLines().slice(lines);
    for (const short of [CARD_A, CARD_B, "2222222222"]) assert.ok(!written.some((l) => l.includes(short)), written.join("\n"));
  });
});

// These tests change the shared fixtures after the other requests have used them.
describe("a short ID of two cards", () => {
  test("card-page lists each card with an account; card-image draws the one of the ordinal asked for", async () => {
    const m1 = cardStarting(`${CARD_A}3A`);
    const m2 = cardStarting(`${CARD_A}3B`);
    const m3 = cardStarting(`${CARD_A}3C`);
    await pagesWorld(worker, TODAY, [r("2026-11-01", m2, "threads:bob"), r("2026-11-03", m3, "threads:carol"), r("2026-11-04", m3), r("2026-11-06", m1, "threads:alice")], { dailyLimit: "3" });
    const res = await post("/api/v1/card-page", { short_id: CARD_A });
    assert.equal(res.status, 200);
    // In the order of their scoped IDs; the card withdrawn from every account is not among them.
    assert.deepEqual(await res.json(), {
      cards: [
        { account: "alice", ordinal: 3, last_card_proof: "2026-11-06", face: null, card_image_version: cardVersion("alice", "2026-11-06", 3), proofs_today: 0 },
        { account: "bob", ordinal: 1, last_card_proof: "2026-11-01", face: null, card_image_version: cardVersion("bob", "2026-11-01", 1), proofs_today: 0 },
      ],
      daily_limit: 3,
    });
    // The page of the short ID has no link preview of its own; each card's image is drawn all the same.
    const alice = await post("/api/v1/card-image", { short_id: CARD_A, ordinal: 3 });
    const aliceImage = Buffer.from(await alice.arrayBuffer());
    const bob = await post("/api/v1/card-image", { short_id: CARD_A, ordinal: 1 });
    assert.deepEqual([alice.status, bob.status], [200, 200]);
    assert.ok(!aliceImage.equals(Buffer.from(await bob.arrayBuffer())));
    assert.equal((await post("/api/v1/card-image", { short_id: CARD_A, ordinal: 2 })).status, 404, "the withdrawn card");
  });
});

describe("new listings", () => {
  const categories = async (): Promise<{ code: string; name: string; faces: string[] }[]> => {
    const res = await worker.fetch("/api/v1/faces");
    assert.equal(res.status, 200);
    return (await res.json() as { categories: { code: string; name: string; faces: string[] }[] }).categories;
  };

  test("includes the face listed exactly 30 days ago and disappears when the window passes it", async () => {
    await worker.setClock(new Date("2026-12-01T00:00:00Z"));
    assert.deepEqual((await categories())[1], {
      code: "new-listings", name: NEW_LISTINGS_NAME(), faces: ["black-bear", "glass-night", "glass-white"],
    });
    await worker.setClock(new Date("2026-12-01T00:00:00.001Z"));
    assert.deepEqual((await categories()).map((c) => c.code), ["popular", "glass", "animals"]);
  });

  test("lists at most the 30 newest faces, including a relisted face, regardless of category order", async () => {
    const codes = Array.from({ length: 31 }, (_, i) => `face-${String(i).padStart(2, "0")}`);
    for (const [i, code] of codes.entries()) {
      await worker.setClock(new Date(Date.UTC(2026, 11, 1, 0, i)));
      assert.equal((await worker.faces.list(fields(code, code), ["animals"], dark)).listed, true, code);
    }
    await worker.setClock(new Date("2026-12-01T01:00:00Z"));
    assert.equal(await worker.faces.unban("gone"), "done");
    assert.equal(await worker.faces.ban("face-30"), "done");
    assert.deepEqual((await categories())[1]!.faces, ["gone", ...codes.slice(1, 30).reverse()]);
  });
});
