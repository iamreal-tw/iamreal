// The requests of the screens of faces (src/api.ts; docs/api/card-proof.md:
// faces, card-page, face-preview, card-face): what is read of each answer,
// and that the short ID is in a request's body, never in its address.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { type Fetch, ServerError, chooseFace, requestCardImage, requestCardPage, requestFacePreview, requestFaces } from "../src/api.ts";

const SHORT = "7K2Q9FM4XD";

/** A server answering every request with `res`, recording what was asked. */
function server(res: () => Response): { fetch: Fetch; asked: { path: string; method: string; body: string | undefined }[] } {
  const asked: { path: string; method: string; body: string | undefined }[] = [];
  const fetch: Fetch = async (path, init) => {
    asked.push({ path, method: init?.method ?? "GET", body: init?.body });
    return res();
  };
  return { fetch, asked };
}

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const png = (): Response => new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), { status: 200, headers: { "Content-Type": "image/png" } });

const face = (code: string, o: Record<string, unknown> = {}) => ({ code, name: `n-${code}`, credit: "島民證明提供", credit_url: null, thumbnail: `/faces/${"a".repeat(64)}.360.png`, ...o });

describe("the list of faces (GET /api/v1/faces)", () => {
  test("the faces, the categories and the row, as given", async () => {
    const s = server(() => json(200, { faces: [face("black-bear"), face("glass-white", { credit_url: "https://example.org/a" })], categories: [{ code: "animals", name: "台灣的動物", faces: ["black-bear"] }, { code: "glass", name: "海棠花玻璃", faces: ["glass-white"] }], row: ["glass-white", "black-bear"] }));
    const list = await requestFaces(s.fetch);
    assert.deepEqual(s.asked, [{ path: "/api/v1/faces", method: "GET", body: undefined }]);
    assert.deepEqual(
      list.faces.map((f) => [f.code, f.creditUrl]),
      [
        ["black-bear", null],
        ["glass-white", "https://example.org/a"],
      ],
    );
    assert.deepEqual(list.categories, [
      { code: "animals", name: "台灣的動物", faces: ["black-bear"] },
      { code: "glass", name: "海棠花玻璃", faces: ["glass-white"] },
    ]);
    assert.deepEqual(list.row, ["glass-white", "black-bear"]);
  });

  test("a face that cannot be read is left out, and so is a code that is not one of the faces; a field not known is ignored", async () => {
    const s = server(() =>
      json(200, {
        faces: [face("ok", { votes: 3 }), face("Bad Code"), face("no-thumb", { thumbnail: "https://elsewhere.example/x.png" }), face("slashes", { thumbnail: "//elsewhere.example/x.png" }), { code: "no-name", credit: "x", thumbnail: "/faces/x.png" }],
        categories: [{ code: "a", name: "A", faces: ["ok", "gone"] }, { code: "empty", name: "E", faces: ["gone"] }],
        row: ["gone", "ok", "ok"],
        hot: ["ok"],
      }),
    );
    const list = await requestFaces(s.fetch);
    assert.deepEqual(
      list.faces.map((f) => f.code),
      ["ok"],
    );
    assert.deepEqual(list.categories, [{ code: "a", name: "A", faces: ["ok"] }]);
    assert.deepEqual(list.row, ["ok"]);
  });

  test("a credit's link that is not https: is no link", async () => {
    const s = server(() => json(200, { faces: [face("a", { credit_url: "javascript:alert(1)" }), face("b", { credit_url: "http://example.org" })], categories: [], row: [] }));
    assert.deepEqual(
      (await requestFaces(s.fetch)).faces.map((f) => f.creditUrl),
      [null, null],
    );
  });

  test("an answer with no list is malformed; an error is the server's code", async () => {
    await assert.rejects(requestFaces(server(() => json(200, { faces: [] })).fetch), (e) => e instanceof ServerError && e.code === "malformed_response");
    await assert.rejects(requestFaces(server(() => json(429, { error: "rate_limited" })).fetch), (e) => e instanceof ServerError && e.code === "rate_limited");
  });
});

describe("the short ID goes in the body, never in the address (#736, 定了的, 25)", () => {
  test("card-page: the face the card has, and the version", async () => {
    const s = server(() => json(200, { account: "alice", ordinal: 128, last_card_proof: "2026-11-16", face: { code: "black-bear", name: "台灣黑熊", credit: "島民證明提供", credit_url: null }, card_image_version: "0123456789ab", proofs_today: 1, daily_limit: 3 }));
    assert.deepEqual(await requestCardPage(s.fetch, SHORT), { face: { code: "black-bear", name: "台灣黑熊", credit: "島民證明提供", creditUrl: null }, cardImageVersion: "0123456789ab" });
    assert.deepEqual(s.asked, [{ path: "/api/v1/card-page", method: "POST", body: JSON.stringify({ short_id: SHORT }) }]);
  });

  test("card-page: the face the server draws itself is null", async () => {
    const s = server(() => json(200, { face: null, card_image_version: "0123456789ab" }));
    assert.equal((await requestCardPage(s.fetch, SHORT)).face, null);
  });

  test("face-preview: a PNG; its errors by code", async () => {
    const s = server(png);
    const blob = await requestFacePreview(s.fetch, SHORT, "black-bear");
    assert.equal(blob.size, 4);
    assert.deepEqual(s.asked, [{ path: "/api/v1/face-preview", method: "POST", body: JSON.stringify({ short_id: SHORT, face: "black-bear" }) }]);
    assert.ok(!s.asked[0]!.path.includes(SHORT));
    await assert.rejects(requestFacePreview(server(() => json(404, { error: "face_unknown" })).fetch, SHORT, "x"), (e) => e instanceof ServerError && e.code === "face_unknown");
    await assert.rejects(requestFacePreview(server(() => json(200, {})).fetch, SHORT, "x"), (e) => e instanceof ServerError && e.code === "malformed_response");
  });

  test("card-face: the permit and the face in the body; the new version back; a permit's errors by code", async () => {
    const s = server(() => json(200, { card_image_version: "5e3d92c8bbb9" }));
    const v = await chooseFace(s.fetch, { scopeString: "iamreal-test:public:0__________", scopedId: "1".repeat(64), permit: "1795321800.6a6a", face: "black-bear" });
    assert.equal(v, "5e3d92c8bbb9");
    assert.equal(s.asked[0]!.path, "/api/v1/card-face");
    assert.deepEqual(JSON.parse(s.asked[0]!.body!), { scope_string: "iamreal-test:public:0__________", scoped_id: "1".repeat(64), face_permit: "1795321800.6a6a", face: "black-bear" });
    for (const code of ["permit_expired", "permit_unknown"]) {
      await assert.rejects(chooseFace(server(() => json(400, { error: code })).fetch, { scopeString: "s", scopedId: "i", permit: "p", face: "f" }), (e) => e instanceof ServerError && e.code === code);
    }
  });

  test("the card's own link preview, for the face the server draws itself: the address the page shares", async () => {
    const s = server(png);
    await requestCardImage(s.fetch, SHORT, "0123456789ab");
    await requestCardImage(s.fetch, SHORT, null);
    assert.deepEqual(
      s.asked.map((a) => a.path),
      [`/p/${SHORT}/card.png?v=0123456789ab`, `/p/${SHORT}/card.png`],
    );
  });
});
