// Choosing a face by pressing it (src/ui/face-choosing.ts): what is sent, when,
// and what the card is when it was not chosen.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { type CardFace, type CardPage, type FaceList, ServerError } from "../src/api.ts";
import { categoryOfFace, currentFaceWarning, type FaceChoices, FaceChoosing, type NotChosen } from "../src/ui/face-choosing.ts";

const face = (code: string): CardFace => ({ code, name: `n-${code}`, credit: "島民證明", creditUrl: null });
const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

/** A server that answers each card-face when the test says so; its card has the face `has`, of version `v-<code>`. */
function setUp(o: { permit?: string | null; has?: string; cardPage?: () => Promise<CardPage> } = {}) {
  const asked: { code: string; answer: (ok?: boolean) => Promise<void>; fail: (e: unknown) => Promise<void> }[] = [];
  const server = { has: o.has ?? null };
  const told: NotChosen[] = [];
  const pages = { asked: 0 };
  const c = new FaceChoosing({
    permit: o.permit === undefined ? "p" : o.permit,
    version: "v-first",
    choose: (_permit, code) =>
      new Promise((resolve, reject) => {
        asked.push({
          code,
          answer: async () => {
            server.has = code;
            resolve(`v-${code}`);
            await flush();
          },
          fail: async (e) => {
            reject(e);
            await flush();
          },
        });
      }),
    cardPage: async () => {
      pages.asked++;
      if (o.cardPage) return o.cardPage();
      return { face: server.has === null ? null : face(server.has), cardImageVersion: `v-${server.has ?? "first"}` };
    },
    faceOf: face,
    failureOf: (e) => (e instanceof ServerError ? { code: e.code, requestId: e.requestId } : { code: "network", requestId: null }),
  });
  c.notChosen = (why) => void told.push(why);
  return { c, asked, server, told, pages };
}

describe("choosing a face by pressing it", () => {
  test("retrying an unavailable display lookup restores the visible face", async () => {
    let available = false;
    const { c } = setUp({ cardPage: async () => {
      if (!available) throw new Error("offline");
      return { face: face("a"), cardImageVersion: "v-first" };
    } });
    assert.equal(await c.load(), null);
    available = true;
    await c.load();
    assert.equal(c.shown, "a");
  });

  test("a display stop clears the local preview", async () => {
    const { c, asked } = setUp({ cardPage: async () => ({ face: null, cardImageVersion: null, displayStop: "account_owner" }) });
    c.preview("b");
    await c.load();
    assert.equal(c.shown, null);
    assert.equal(c.version, null);
    assert.equal(await c.use(), true);
    assert.equal(asked.length, 0);
  });

  test("a linked face opens in its category as a preview until explicitly used (#1045)", async () => {
    const list: FaceList = {
      faces: ["a", "b"].map((code) => ({ ...face(code), thumbnail: `/face-img/${code}.png`, designerSeesUse: code === "b" })),
      categories: [{ code: "first", name: "熱門", faces: ["a"] }, { code: "second", name: "植物", faces: ["b"] }],
    };
    for (const code of ["unlisted", "unknown"]) assert.equal(categoryOfFace(list, code), null);
    assert.equal(categoryOfFace(list, "b"), 1);
    for (const has of [undefined, "a", "b"]) {
      const { c, asked } = setUp({ has });
      await c.load();
      c.preview("b");
      assert.equal(c.shown, "b");
      assert.equal(c.previewed, has === "b" ? null : "b");
      assert.equal(asked.length, 0);
      if (has === "b") continue;
      const settled = c.use();
      assert.deepEqual(asked.map((x) => x.code), ["b"]);
      await asked[0]!.answer();
      assert.equal(await settled, true);
    }
  });

  test("on the page of faces, pressed: only shown, and nothing is sent, not even as the page is left; let go, the card as it was (#1001)", async () => {
    const { c, asked } = setUp({ has: "a" });
    await c.load();
    for (const code of ["b", "c", "d"]) c.preview(code);
    assert.deepEqual([c.shown, c.previewed], ["d", "d"]);
    assert.equal(asked.length, 0);
    // The card's own: nothing is previewed.
    c.preview("a");
    assert.deepEqual([c.shown, c.previewed], ["a", null]);
    c.preview("b");
    c.preview(null);
    assert.deepEqual([c.shown, c.current?.code, c.version], ["a", "a", "v-first"]);
  });

  test("on the page of faces, the face previewed used: sent at once, once", async () => {
    const { c, asked } = setUp({ has: "a" });
    await c.load();
    c.preview("b");
    c.preview("c");
    const settled = c.use();
    assert.deepEqual([asked.map((x) => x.code), c.shown], [["c"], "c"]);
    await asked[0]!.answer();
    assert.equal(await settled, true);
    assert.deepEqual([c.previewed, c.current?.code, c.version], [null, "c", "v-c"]);
    assert.equal(asked.length, 1);
  });

  test("on the page of faces, not chosen: the card as it was, and why; the permit over, nothing more is sent", async () => {
    const { c, asked, told } = setUp({ has: "a" });
    await c.load();
    for (const code of ["busy", "permit_expired"]) {
      c.preview("b");
      const settled = c.use();
      await asked.at(-1)!.fail(new ServerError(code, 503));
      assert.equal(await settled, false);
      assert.deepEqual([c.shown, c.previewed], ["a", null]);
    }
    c.preview("b");
    assert.equal(await c.use(), false);
    assert.deepEqual([asked.length, c.shown, told], [2, "a", [{ code: "busy", requestId: null }, "expired", "expired"]]);
  });

  test("not chosen for another reason: the card is the one the server says it has, and the reason is told", async () => {
    const { c, asked, told } = setUp({ has: "a" });
    await c.load();
    c.preview("b");
    const settled = c.use();
    await asked[0]!.fail(new ServerError("busy", 503, "3f9c2a7e5b1d4c80"));
    assert.equal(await settled, false);
    assert.deepEqual([c.shown, c.version, told], ["a", "v-a", [{ code: "busy", requestId: "3f9c2a7e5b1d4c80" }]]);
    // Pressed again, it is sent again: the permit is still good.
    c.preview("b");
    const retried = c.use();
    await asked[1]!.answer();
    assert.equal(await retried, true);
    assert.deepEqual([c.shown, c.version], ["b", "v-b"]);
  });

  test("a limited face is sent by code and an eligibility rejection restores the card's face", async () => {
    const { c, asked, told } = setUp({ has: "a" });
    await c.load();
    c.preview("thousand-island");
    const settled = c.use();
    assert.equal(asked[0]!.code, "thousand-island");
    await asked[0]!.fail(new ServerError("not_eligible", 400));
    assert.equal(await settled, false);
    assert.deepEqual([c.shown, c.version, told], ["a", "v-a", [{ code: "not_eligible", requestId: null }]]);
  });

  test("not answered, but carried out: the card has the face, with its version, and nothing is told", async () => {
    const { c, asked, server, told } = setUp({ has: "a" });
    await c.load();
    c.preview("b");
    const settled = c.use();
    server.has = "b";
    await asked[0]!.fail(new Error("no answer"));
    assert.equal(await settled, true);
    assert.deepEqual([c.shown, c.version, told], ["b", "v-b", []]);
  });

  test("the server does not say either: the card is the last one known, without a version", async () => {
    let up = true;
    const { c, asked, told } = setUp({ cardPage: async () => (up ? { face: face("a"), cardImageVersion: "v-a" } : Promise.reject(new Error("no answer"))) });
    await c.load();
    up = false;
    c.preview("b");
    const settled = c.use();
    await asked[0]!.fail(new Error("no answer"));
    assert.equal(await settled, false);
    const why = { code: "network", requestId: null };
    assert.deepEqual([c.shown, c.version, told], ["a", null, [why]]);
    assert.equal(await c.use(), true);
    assert.equal(asked.length, 1);
  });

  test("without a permit, only confirming a change reports expiry", async () => {
    const { c, asked, told } = setUp({ permit: null });
    await c.load();
    assert.equal(await c.use(), true);
    c.preview("a");
    assert.deepEqual(told, []);
    assert.equal(await c.use(), false);
    assert.deepEqual(told, ["expired"]);
    assert.equal(asked.length, 0);
  });
});

test("the card's face is called stopped only when the list it came with leaves it out (#1690)", () => {
  const item = (code: string) => ({ ...face(code), thumbnail: `/faces/${code}.png`, designerSeesUse: true });
  const list: FaceChoices = { faces: [item("bear"), item("glass")], categories: [{ code: "popular", name: "熱門", faces: ["bear", "glass"] }], offeredLimited: ["thousand-island"] };
  assert.equal(currentFaceWarning(list, face("fox")), "stopped", "the card has a face the lists leave out");
  assert.equal(currentFaceWarning(list, face("bear")), null, "a face still offered");
  assert.equal(currentFaceWarning(list, null), null, "the face the server draws itself");
  assert.equal(currentFaceWarning(list, undefined), null, "before the card's page tells its face");
  assert.equal(currentFaceWarning(null, face("fox")), null, "before the list");
  assert.equal(currentFaceWarning("unavailable", face("fox")), null, "no list to tell by");
  assert.equal(currentFaceWarning(list, face("thousand-island")), null, "a limited face still offered");
  const missingLimited = { ...list, offeredLimited: null };
  assert.equal(currentFaceWarning(missingLimited, face("thousand-island")), "unknown", "the limited list did not answer");
  assert.equal(currentFaceWarning(missingLimited, face("bear")), null, "a face still normally offered");
});
