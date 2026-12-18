// Choosing a face by pressing it (src/ui/face-choosing.ts): what is sent, when,
// and what the card is when it was not chosen. The clock is the test's.
import assert from "node:assert/strict";
import { beforeEach, describe, mock, test } from "node:test";
import { type CardFace, type CardPage, type FaceList, ServerError } from "../src/api.ts";
import { categoryOfFace, currentFaceWarning, type FaceChoices, FaceChoosing, type NotChosen, QUIET_MS } from "../src/ui/face-choosing.ts";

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
  beforeEach(() => {
    mock.timers.reset();
    mock.timers.enable({ apis: ["setTimeout"] });
  });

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

  test("a display stop clears the local preview and cancels a queued choice", async () => {
    const { c, asked } = setUp({ cardPage: async () => ({ face: null, cardImageVersion: null, displayStop: "account_owner" }) });
    c.pick("a");
    c.preview("b");
    await c.load();
    assert.equal(c.shown, null);
    assert.equal(c.version, null);
    c.leaving();
    assert.equal(asked.length, 0);
  });

  test("a linked face opens in its category as a preview until explicitly used (#1045)", async () => {
    const list: FaceList = {
      faces: ["a", "b"].map((code) => ({ ...face(code), thumbnail: `/face-img/${code}.png`, designerSeesUse: code === "b" })),
      categories: [{ code: "first", name: "熱門", faces: ["a"] }, { code: "second", name: "植物", faces: ["b"] }],
      row: ["a"],
    };
    for (const code of ["unlisted", "unknown"]) assert.equal(categoryOfFace(list, code), null);
    assert.equal(categoryOfFace(list, "b"), 1);
    for (const has of [undefined, "a", "b"]) {
      const { c, asked } = setUp({ has });
      await c.load();
      c.preview("b");
      assert.equal(c.shown, "b");
      assert.equal(c.previewed, has === "b" ? null : "b");
      mock.timers.tick(QUIET_MS * 5);
      c.leaving();
      assert.equal(await c.settle(), true);
      assert.equal(asked.length, 0);
      if (has === "b") continue;
      assert.equal(c.use(), true);
      const settled = c.settle();
      assert.deepEqual(asked.map((x) => x.code), ["b"]);
      await asked[0]!.answer();
      assert.equal(await settled, true);
    }
  });

  test("pressed: shown at once, sent once the presses stop, then the card's with its version", async () => {
    const { c, asked } = setUp();
    await c.load();
    assert.equal(c.shown, null);
    c.pick("a");
    assert.equal(c.shown, "a");
    assert.equal(c.settled, false);
    assert.equal(asked.length, 0);
    mock.timers.tick(QUIET_MS);
    assert.deepEqual(asked.map((x) => x.code), ["a"]);
    assert.equal(c.version, "v-first");
    await asked[0]!.answer();
    assert.equal(c.settled, true);
    assert.deepEqual([c.shown, c.current?.code, c.version], ["a", "a", "v-a"]);
  });

  test("on the page of faces, pressed: only shown, and nothing is sent, not even as the page is left; let go, the card as it was (#1001)", async () => {
    const { c, asked } = setUp({ has: "a" });
    await c.load();
    for (const code of ["b", "c", "d"]) c.preview(code);
    assert.deepEqual([c.shown, c.previewed, c.settled], ["d", "d", true]);
    mock.timers.tick(QUIET_MS * 5);
    c.leaving();
    assert.equal(await c.settle(), true);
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
    assert.equal(c.use(), true);
    const settled = c.settle();
    assert.deepEqual([asked.map((x) => x.code), c.shown], [["c"], "c"]);
    await asked[0]!.answer();
    assert.equal(await settled, true);
    assert.deepEqual([c.previewed, c.current?.code, c.version], [null, "c", "v-c"]);
    mock.timers.tick(QUIET_MS * 2);
    assert.equal(asked.length, 1);
  });

  test("on the page of faces, not chosen: the card as it was, and why; the permit over, nothing more is sent", async () => {
    const { c, asked, told } = setUp({ has: "a" });
    await c.load();
    for (const code of ["busy", "permit_expired"]) {
      c.preview("b");
      c.use();
      const settled = c.settle();
      await asked.at(-1)!.fail(new ServerError(code, 503));
      assert.equal(await settled, false);
      assert.deepEqual([c.shown, c.previewed], ["a", null]);
    }
    c.preview("b");
    assert.equal(c.use(), false);
    assert.deepEqual([asked.length, c.shown, told], [2, "a", [{ code: "busy", requestId: null }, "expired", "expired"]]);
  });

  test("several pressed one after the other: only the last is sent", async () => {
    const { c, asked } = setUp();
    await c.load();
    for (const code of ["a", "b", "c", "d"]) {
      c.pick(code);
      mock.timers.tick(QUIET_MS - 1);
    }
    assert.equal(asked.length, 0);
    mock.timers.tick(1);
    assert.deepEqual(asked.map((x) => x.code), ["d"]);
  });

  test("the card's own face, or the one it had, pressed: nothing is sent", async () => {
    const { c, asked } = setUp({ has: "a" });
    await c.load();
    c.pick("a");
    c.pick("b");
    c.pick("a");
    mock.timers.tick(QUIET_MS * 2);
    assert.equal(asked.length, 0);
    assert.equal(c.settled, true);
  });

  test("pressed while one is on its way: sent after it, one at a time, and the first answer does not change what is shown", async () => {
    const { c, asked } = setUp();
    await c.load();
    c.pick("a");
    mock.timers.tick(QUIET_MS);
    c.pick("b");
    c.pick("c");
    mock.timers.tick(QUIET_MS * 2);
    assert.equal(asked.length, 1);
    await asked[0]!.answer();
    assert.equal(c.shown, "c");
    assert.equal(c.settled, false);
    mock.timers.tick(QUIET_MS);
    assert.deepEqual(asked.map((x) => x.code), ["a", "c"]);
    await asked[1]!.answer();
    assert.deepEqual([c.settled, c.shown, c.version], [true, "c", "v-c"]);
  });

  test("back to the card's face while another is on its way: the server gets it back", async () => {
    const { c, asked, server } = setUp({ has: "a" });
    await c.load();
    c.pick("b");
    mock.timers.tick(QUIET_MS);
    c.pick("a");
    assert.equal(c.shown, "a");
    await asked[0]!.answer();
    mock.timers.tick(QUIET_MS);
    await asked[1]!.answer();
    assert.deepEqual([server.has, c.shown, c.version, c.settled], ["a", "a", "v-a", true]);
  });

  test("going on does not wait for the presses to stop: sent at once, and done when the server has the face shown", async () => {
    const { c, asked, told } = setUp();
    await c.load();
    c.pick("a");
    let done: boolean | null = null;
    void c.settle().then((ok) => (done = ok));
    await flush();
    assert.deepEqual(asked.map((x) => x.code), ["a"]);
    assert.equal(done, null);
    await asked[0]!.answer();
    assert.equal(done, true);
    assert.deepEqual([c.version, told], ["v-a", []]);
    // Nothing is left to send.
    mock.timers.tick(QUIET_MS * 2);
    assert.equal(asked.length, 1);
    assert.equal(await c.settle(), true);
  });

  test("going on with one on its way and another pressed since: both, in order, the last one's version", async () => {
    const { c, asked } = setUp();
    await c.load();
    c.pick("a");
    mock.timers.tick(QUIET_MS);
    c.pick("b");
    const settled = c.settle();
    await asked[0]!.answer();
    assert.deepEqual(asked.map((x) => x.code), ["a", "b"]);
    await asked[1]!.answer();
    assert.equal(await settled, true);
    assert.equal(c.version, "v-b");
  });

  test("the permit is over: told, the card as it was, and the next press is not sent", async () => {
    for (const code of ["permit_expired", "permit_unknown"]) {
      const { c, asked, told, pages } = setUp({ has: "a" });
      await c.load();
      c.pick("b");
      const settled = c.settle();
      await asked[0]!.fail(new ServerError(code, 400));
      assert.equal(await settled, false);
      assert.deepEqual([c.shown, c.version, c.settled, told, pages.asked], ["a", "v-first", true, ["expired"], 1]);
      c.pick("c");
      mock.timers.tick(QUIET_MS);
      assert.deepEqual([c.shown, asked.length, told.length], ["a", 1, 2]);
    }
  });

  test("no permit in the answer: told at the press, nothing sent", async () => {
    const { c, asked, told } = setUp({ permit: null, has: "a" });
    await c.load();
    c.pick("b");
    mock.timers.tick(QUIET_MS);
    assert.deepEqual([c.shown, asked.length, told, c.settled], ["a", 0, ["expired"], true]);
  });

  test("not chosen for another reason: the card is the one the server says it has, and the reason is told", async () => {
    const { c, asked, told } = setUp({ has: "a" });
    await c.load();
    c.pick("b");
    const settled = c.settle();
    await asked[0]!.fail(new ServerError("busy", 503, "3f9c2a7e5b1d4c80"));
    assert.equal(await settled, false);
    assert.deepEqual([c.shown, c.version, told], ["a", "v-a", [{ code: "busy", requestId: "3f9c2a7e5b1d4c80" }]]);
    // Pressed again, it is sent again: the permit is still good.
    c.pick("b");
    mock.timers.tick(QUIET_MS);
    await asked[1]!.answer();
    assert.deepEqual([c.shown, c.version], ["b", "v-b"]);
  });

  test("a limited face is sent by code and an eligibility rejection restores the card's face", async () => {
    const { c, asked, told } = setUp({ has: "a" });
    await c.load();
    c.preview("thousand-island");
    assert.equal(c.use(), true);
    const settled = c.settle();
    assert.equal(asked[0]!.code, "thousand-island");
    await asked[0]!.fail(new ServerError("not_eligible", 400));
    assert.equal(await settled, false);
    assert.deepEqual([c.shown, c.version, told], ["a", "v-a", [{ code: "not_eligible", requestId: null }]]);
  });

  test("not answered, but carried out: the card has the face, with its version, and nothing is told", async () => {
    const { c, asked, server, told } = setUp({ has: "a" });
    await c.load();
    c.pick("b");
    const settled = c.settle();
    server.has = "b";
    await asked[0]!.fail(new Error("no answer"));
    assert.equal(await settled, true);
    assert.deepEqual([c.shown, c.version, told], ["b", "v-b", []]);
  });

  test("the server does not say either: the card is the last one known", async () => {
    let up = true;
    const { c, asked, told } = setUp({ cardPage: async () => (up ? { face: face("a"), cardImageVersion: "v-a" } : Promise.reject(new Error("no answer"))) });
    await c.load();
    up = false;
    c.pick("b");
    const settled = c.settle();
    await asked[0]!.fail(new Error("no answer"));
    assert.equal(await settled, false);
    const why = { code: "network", requestId: null };
    assert.deepEqual([c.shown, c.version, told], ["a", "v-first", [why]]);
    // Going on without sharing is free to; sharing asks again, and is not told it is the card's until the server says so.
    assert.deepEqual([c.pending, c.settled], [false, false]);
    assert.equal(await c.settle(), false);
    assert.deepEqual([told, asked.length], [[why, why], 1]);
    up = true;
    assert.equal(await c.settle(), true);
    assert.deepEqual([c.shown, c.version, c.settled, told.length], ["a", "v-a", true, 2]);
  });

  test("carried out, but neither request answered: shared again, the card turns to the face the server has, and is not shared unseen", async () => {
    let up = true;
    const { c, asked, server, told } = setUp({ has: "a", cardPage: async () => (up ? { face: face(server.has!), cardImageVersion: `v-${server.has}` } : Promise.reject(new Error("no answer"))) });
    await c.load();
    up = false;
    c.pick("b");
    const settled = c.settle();
    server.has = "b";
    await asked[0]!.fail(new Error("no answer"));
    assert.equal(await settled, false);
    up = true;
    assert.equal(await c.settle(), false);
    assert.deepEqual([c.shown, c.version, told.length], ["b", "v-b", 2]);
    assert.equal(await c.settle(), true);
  });

  test("the card's last known face pressed while the server has not said which it has: sent", async () => {
    let up = true;
    const { c, asked } = setUp({ cardPage: async () => (up ? { face: face("a"), cardImageVersion: "v-a" } : Promise.reject(new Error("no answer"))) });
    await c.load();
    up = false;
    c.pick("b");
    mock.timers.tick(QUIET_MS);
    c.pick("a");
    await asked[0]!.fail(new Error("no answer"));
    assert.deepEqual([c.shown, c.settled], ["a", false]);
    mock.timers.tick(QUIET_MS);
    assert.deepEqual(asked.map((x) => x.code), ["b", "a"]);
    await asked[1]!.answer();
    assert.equal(c.settled, true);
  });

  test("the face on its way pressed again: sent once, and nothing is told", async () => {
    for (const ok of [true, false]) {
      const { c, asked, told } = setUp({ has: "a" });
      await c.load();
      c.pick("b");
      mock.timers.tick(QUIET_MS);
      c.pick("b");
      if (ok) await asked[0]!.answer();
      else await asked[0]!.fail(new ServerError("busy", 503));
      mock.timers.tick(QUIET_MS * 2);
      await flush();
      assert.deepEqual([asked.length, c.shown, told.length, c.settled], [1, ok ? "b" : "a", ok ? 0 : 1, true]);
    }
  });

  test("the card's own face pressed while another, not chosen, is on its way: nothing more is sent", async () => {
    const { c, asked, told } = setUp({ has: "a" });
    await c.load();
    c.pick("b");
    mock.timers.tick(QUIET_MS);
    c.pick("a");
    await asked[0]!.fail(new ServerError("busy", 503));
    mock.timers.tick(QUIET_MS * 2);
    assert.deepEqual([asked.length, c.shown, told, c.settled], [1, "a", [], true]);
  });

  test("the page left before the presses stopped: the face is sent then, once", async () => {
    const { c, asked } = setUp();
    await c.load();
    c.leaving();
    assert.equal(asked.length, 0);
    c.pick("a");
    c.leaving();
    c.leaving();
    mock.timers.tick(QUIET_MS * 2);
    assert.deepEqual(asked.map((x) => x.code), ["a"]);
  });

  test("one not chosen, another pressed since: the other is sent, and nothing is told of the first", async () => {
    const { c, asked, told } = setUp({ has: "a" });
    await c.load();
    c.pick("b");
    mock.timers.tick(QUIET_MS);
    c.pick("c");
    await asked[0]!.fail(new ServerError("busy", 503));
    assert.deepEqual([c.shown, told], ["c", []]);
    mock.timers.tick(QUIET_MS);
    await asked[1]!.answer();
    assert.deepEqual([c.shown, c.version, c.settled], ["c", "v-c", true]);
  });

  test("the card's face asked for as the screen comes up does not undo one chosen meanwhile", async () => {
    let say: (p: CardPage) => void = () => undefined;
    const { c, asked } = setUp({ cardPage: () => new Promise((r) => (say = r)) });
    const loaded = c.load();
    c.pick("b");
    mock.timers.tick(QUIET_MS);
    await asked[0]!.answer();
    say({ face: face("a"), cardImageVersion: "v-a" });
    await loaded;
    assert.deepEqual([c.shown, c.version], ["b", "v-b"]);
  });
});

test("the card's face is called stopped only when the list it came with leaves it out (#1690)", () => {
  const item = (code: string) => ({ ...face(code), thumbnail: `/faces/${code}.png`, designerSeesUse: true });
  const list: FaceChoices = { faces: [item("bear"), item("glass")], categories: [{ code: "popular", name: "熱門", faces: ["bear", "glass"] }], row: ["bear"], offeredLimited: ["thousand-island"] };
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
