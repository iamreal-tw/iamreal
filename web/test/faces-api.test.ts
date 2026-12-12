// The requests of the screens of faces (src/api.ts; docs/api/card-proof.md:
// faces, card-page, face-preview, card-face): what is read of each answer,
// and that the short ID is in a request's body, never in its address.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { dayOf } from "iamreal-protocol/date.ts";
import { type Fetch, ServerError, chooseFace, requestAccountDisplay, requestCardPage, requestFacePreview, requestFaces } from "../src/api.ts";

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

const face = (code: string, o: Record<string, unknown> = {}) => ({ code, name: `n-${code}`, credit: "島民證明提供", credit_url: null, thumbnail: `/face-img/${"a".repeat(64)}.360.png`, ...o });

describe("the list of faces (GET /api/v1/faces)", () => {
  test("keeps paid faces in the catalogue and reads the inclusive sale date, including older responses", async () => {
    const s = server(() => json(200, {
      faces: [
        face("paid", { product_id: "support.2027", sale_end_date: "2027-12-31" }),
        face("free", { product_id: null, sale_end_date: null }),
        face("legacy"),
        face("paid-missing-date", { product_id: "support.2028" }),
      ],
      categories: [{ code: "support", name: "支持島民證明", faces: ["paid", "paid-missing-date"] }],
      row: ["paid", "free"],
    }));
    const list = await requestFaces(s.fetch);
    assert.deepEqual(list.faces.map((f) => [f.code, f.productId, f.saleEndDay]), [
      ["paid", "support.2027", dayOf(2027, 12, 31)],
      ["free", null, null],
      ["legacy", null, null],
      ["paid-missing-date", "support.2028", null],
    ]);
    assert.deepEqual(list.row, ["paid", "free"]);
    assert.deepEqual(list.categories[0]?.faces, ["paid", "paid-missing-date"]);
  });

  test("only the server's explicit flag calls for the designer notice", async () => {
    const s = server(() => json(200, {
      faces: [
        face("bear", { designer_sees_use: true }),
        face("glass", { designer_sees_use: false }),
        face("legacy", { designer: "ds-7k2q9fm4" }),
        face("other", { designer_sees_use: "true" }),
      ],
      categories: [], row: [],
    }));
    const { faces } = await requestFaces(s.fetch);
    assert.deepEqual(faces.map((f) => f.designerSeesUse), [true, false, false, false]);
  });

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
        faces: [face("ok", { votes: 3 }), face("Bad Code"), face("no-thumb", { thumbnail: "https://elsewhere.example/x.png" }), face("slashes", { thumbnail: "//elsewhere.example/x.png" }), { code: "no-name", credit: "x", thumbnail: "/face-img/x.png" }],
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
  const bear = { code: "black-bear", name: "台灣黑熊", credit: "島民證明提供", credit_url: null };
  const card = (ordinal: number, face: unknown, version: string | null) => ({ account: "alice", ordinal, last_card_proof: "2026-11-16", face, card_image_version: version, proofs_today: 1 });
  const cards = (...list: unknown[]) => server(() => json(200, { cards: list, daily_limit: 3 }));
  const isMalformed = (e: unknown) => e instanceof ServerError && e.code === "malformed_response";

  test("card-page: the face the card has, and the version", async () => {
    const s = cards(card(128, bear, "0123456789ab"));
    assert.deepEqual(await requestCardPage(s.fetch, SHORT, 128), { face: { code: "black-bear", name: "台灣黑熊", credit: "島民證明提供", creditUrl: null }, cardImageVersion: "0123456789ab" });
    assert.deepEqual(s.asked, [{ path: "/api/v1/card-page", method: "POST", body: JSON.stringify({ short_id: SHORT }) }]);
  });

  test("card-page: the matching card supplies its own display stop", async () => {
    const s = cards({ ...card(7, null, "aa"), display_stop: "other" }, { ...card(128, null, "bb"), display_stop: "account_owner" });
    assert.equal((await requestCardPage(s.fetch, SHORT, 128)).displayStop, "account_owner");
    assert.equal((await requestCardPage(s.fetch, SHORT, 7)).displayStop, "other");
    const hidden = cards({ ...card(128, null, null), account: null, display_stop: "redacted" });
    assert.equal((await requestCardPage(hidden.fetch, SHORT, 128)).displayStop, "redacted");
  });

  test("card-page: the face the server draws itself is null", async () => {
    assert.equal((await requestCardPage(cards(card(128, null, "0123456789ab")).fetch, SHORT, 128)).face, null);
  });

  test("card-page: of several cards of the short ID, the one of the ordinal", async () => {
    const two = cards(card(7, null, "aa"), card(128, bear, "bb"));
    assert.equal((await requestCardPage(two.fetch, SHORT, 128)).cardImageVersion, "bb");
    assert.equal((await requestCardPage(two.fetch, SHORT, 7)).face, null);
  });

  test("card-page: with no ordinal the only card; of several, and with no such card, malformed", async () => {
    assert.equal((await requestCardPage(cards(card(128, bear, "bb")).fetch, SHORT, null)).face?.code, "black-bear");
    await assert.rejects(requestCardPage(cards(card(7, null, "aa"), card(128, bear, "bb")).fetch, SHORT, null), isMalformed);
    await assert.rejects(requestCardPage(cards(card(7, null, "aa")).fetch, SHORT, 128), isMalformed);
    await assert.rejects(requestCardPage(server(() => json(200, { face: bear, card_image_version: "bb" })).fetch, SHORT, null), isMalformed);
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
    await assert.rejects(chooseFace(server(() => json(200, {})).fetch, { scopeString: "s", scopedId: "i", permit: "p", face: "f" }), (e) => e instanceof ServerError && e.code === "malformed_response");
    for (const code of ["permit_expired", "permit_unknown"]) {
      await assert.rejects(chooseFace(server(() => json(400, { error: code })).fetch, { scopeString: "s", scopedId: "i", permit: "p", face: "f" }), (e) => e instanceof ServerError && e.code === code);
    }
  });
});


test("account display reads public settings with the account alone", async () => {
  const s = server(() => json(200, { selection: "only", visible_card: null }));
  assert.deepEqual(await requestAccountDisplay(s.fetch, "alice"), { selection: "only", visibleCard: null });
  assert.deepEqual(s.asked, [{ path: "/api/v1/account-display", method: "POST", body: JSON.stringify({ account: "alice" }) }]);
  await assert.rejects(requestAccountDisplay(server(() => json(200, { selection: "only", visible_card: "invalid" })).fetch, "alice"));
});
