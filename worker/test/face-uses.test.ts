// "熱門", the category of the list of faces the server makes (#899;
// design/copy/faces.md; docs/api/card-proof.md, `GET /api/v1/faces`): its
// faces by how many cards are drawn with each by their own choice now.
// Through the Worker's HTTP, with fake cards (test/records.ts): a card
// chooses a face as a client does, with the permit of its card proof
// (test/face-choice.test.ts). The admin says the same number of a face
// before it is unlisted (#935).
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "./access.ts";
import { block, codeBlocks, copySection } from "./copy.ts";
import { darkPicture } from "./face-pictures.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { CARD_A, cardStarting } from "./pages.ts";
import { START, TEST_SCOPE, day, freshProofLog, mustSubmit, newCard, publishG3, sub } from "./records.ts";
import { REVIEW_TERMS_SHA256 } from "../src/studio-listing.ts";

let worker: TestWorker;
let root: string;

/** The faces, listed one a minute apart in this order, so that each is listed later than the one before it. */
const FACES = ["blue-magpie", "leopard-cat", "black-bear"] as const;
type FaceCode = (typeof FACES)[number];

before(async () => {
  worker = await startWorker();
  await worker.setVerifier("stand-in");
  const picture = await darkPicture();
  assert.equal(await worker.faces.setCategory("animals", "台灣的動物", 1, []), "done");
  for (const [i, code] of FACES.entries()) {
    await worker.setClock(new Date(Date.UTC(2026, 10, 1, 4, i)));
    const listing = await worker.faces.list({ code, name: code, credit: "以 AI 繪製", creditUrl: "", ink: "light", shade: true, licence: "repository", designer: "official", series: null }, ["animals"], picture);
    assert.equal(listing.listed, true, code);
  }
  await freshProofLog(worker);
  root = await publishG3(worker);
  await day(worker, 0);
});
after(() => worker.close());

let accounts = 0;

/** A new card with an account of its own, and the permit of its card proof. */
async function cardWithAccount(): Promise<{ card: string; account: string; permit: unknown }> {
  const card = newCard();
  const account = `threads:user${++accounts}`;
  const answer = await mustSubmit(worker, await sub(worker, card, root, account), "threads first");
  return { card, account, permit: answer.face_permit };
}

async function choose(card: { card: string; permit: unknown }, face: FaceCode): Promise<void> {
  const res = await worker.fetch("/api/v1/card-face", { method: "POST", body: JSON.stringify({ scope_string: TEST_SCOPE, scoped_id: card.card, face_permit: card.permit, face }) });
  assert.equal(res.status, 200, await res.text());
}

interface FaceList {
  faces: Record<string, unknown>[];
  categories: { code: string; name: string; faces: string[] }[];
}
async function faceList(): Promise<FaceList> {
  const res = await worker.fetch("/api/v1/faces");
  assert.equal(res.status, 200);
  return (await res.json()) as FaceList;
}
/** The faces of 熱門, which is the first category. */
async function popular(): Promise<string[]> {
  const [first] = (await faceList()).categories;
  assert.deepEqual([first!.code, first!.name], ["popular", codeBlocks(copySection("faces.md", "分類「熱門」"))[0]![0]!]);
  return first!.faces;
}

describe("熱門", () => {
  test("the first category: by the cards drawn with each face by their own choice, the most first; of faces with as many, the one listed last first; no number of it in the answer", async () => {
    // No card chose any face: the one listed last is first.
    assert.deepEqual(await popular(), ["black-bear", "leopard-cat", "blue-magpie"]);
    const [a, b, c] = [await cardWithAccount(), await cardWithAccount(), await cardWithAccount()];
    await choose(a, "blue-magpie");
    await choose(b, "blue-magpie");
    await choose(c, "leopard-cat");
    assert.deepEqual(await popular(), ["blue-magpie", "leopard-cat", "black-bear"]);
    const list = await faceList();
    assert.deepEqual(list.categories.map((c) => c.code), ["popular", "new-listings", "animals"]);
    assert.deepEqual(list.categories[1]!.faces, ["black-bear", "leopard-cat", "blue-magpie"], "new listings do not use the counts");
    assert.deepEqual(list.categories[2]!.faces, [...FACES], "the maintainer's category keeps its own order");
    for (const face of list.faces) assert.deepEqual(Object.keys(face), ["code", "name", "credit", "credit_url", "thumbnail", "designer", "series", "designer_sees_use"]);

    // A card that chooses another face: one fewer of the face it had, one more of the one it has.
    await choose(a, "leopard-cat");
    assert.deepEqual(await popular(), ["leopard-cat", "blue-magpie", "black-bear"]);
    // Chosen again, the same face is counted once.
    await choose(a, "leopard-cat");
    await choose(b, "blue-magpie");
    await choose(c, "blue-magpie");
    assert.deepEqual(await popular(), ["blue-magpie", "leopard-cat", "black-bear"], "two cards and one");
  });

  test("a card that chose none is not counted for the default face; a card with no account is not counted, and is again once it has one", async () => {
    await freshProofLog(worker);
    await day(worker, 0);
    assert.equal(await worker.faces.setDefault("blue-magpie"), "done");
    try {
      for (let i = 0; i < 3; i++) await cardWithAccount();
      const [a, b] = [await cardWithAccount(), await cardWithAccount()];
      await choose(a, "leopard-cat");
      assert.deepEqual(await popular(), ["leopard-cat", "black-bear", "blue-magpie"], "three cards are drawn with the default face, which none of them chose");
      await choose(b, "blue-magpie");
      await choose(await cardWithAccount(), "blue-magpie");
      assert.deepEqual(await popular(), ["blue-magpie", "leopard-cat", "black-bear"]);
      // Both cards of blue-magpie but one withdraw every account: it has one card, as leopard-cat has, which was listed later.
      await day(worker, 1);
      await mustSubmit(worker, await sub(worker, b.card, root), "threads withdraw");
      assert.deepEqual(await popular(), ["leopard-cat", "blue-magpie", "black-bear"]);
      // With an account again the card is drawn with the face it chose, and is counted.
      await day(worker, 2);
      await mustSubmit(worker, await sub(worker, b.card, root, b.account), "threads refresh");
      assert.deepEqual(await popular(), ["blue-magpie", "leopard-cat", "black-bear"]);
    } finally {
      assert.equal(await worker.faces.setDefault(null), "done");
    }
  });

  test("an unlisted face is not in it, and the cards that chose it are counted again when it is listed again; the views filled again from the records give the same order", async () => {
    await freshProofLog(worker);
    await day(worker, 0);
    await choose(await cardWithAccount(), "blue-magpie");
    assert.deepEqual(await popular(), ["blue-magpie", "black-bear", "leopard-cat"]);
    assert.equal(await worker.faces.unlist("blue-magpie"), "done");
    assert.deepEqual(await popular(), ["black-bear", "leopard-cat"]);
    assert.equal(await worker.faces.relist("blue-magpie"), "done");
    assert.deepEqual(await popular(), ["blue-magpie", "black-bear", "leopard-cat"]);
    // Listed again, a face is the one listed last: first of the faces with as many.
    assert.equal(await worker.faces.unlist("leopard-cat"), "done");
    assert.equal(await worker.faces.relist("leopard-cat"), "done");
    assert.deepEqual(await popular(), ["blue-magpie", "leopard-cat", "black-bear"]);
    await worker.proofLog.clearViews();
    await worker.proofLog.restart();
    await worker.proofLog.viewsFilled();
    assert.deepEqual(await popular(), ["blue-magpie", "leopard-cat", "black-bear"]);
  });
});

describe("the admin's page that asks before a face is unlisted", () => {
  test("has how many cards chose the face and have an account; while the views are behind it says it cannot be told, not 0, and the list is answered still", async () => {
    const key = await signingKey("test-key-1");
    await worker.setAccessCerts(certsOf(key));
    const grid = async () => (await worker.fetch(`https://${ADMIN.host}/admin/faces`, { headers: { "Cf-Access-Jwt-Assertion": await accessJwt(key, maintainerClaims(START)) } })).text();
    const copy = block("admin.md", "卡面網格與詳情");
    const asks = async (face: FaceCode): Promise<string> => {
      const res = await worker.fetch(`https://${ADMIN.host}/admin/faces/${face}/unlist`, { headers: { "Cf-Access-Jwt-Assertion": await accessJwt(key, maintainerClaims(START)) } });
      const page = await res.text();
      assert.equal(res.status, 200, page);
      return page;
    };
    await freshProofLog(worker);
    await day(worker, 0);
    for (const card of [await cardWithAccount(), await cardWithAccount(), await cardWithAccount()]) await choose(card, "blue-magpie");
    const known = await grid();
    for (const count of [3, 0]) assert.ok(known.includes(copy[2]!.replace("{張數}", String(count))));
    assert.ok(known.includes(copy[3]!));
    assert.ok((await asks("blue-magpie")).includes("選了它、現在有帳號的島民證明：<strong>3 張</strong>。"));
    assert.ok((await asks("leopard-cat")).includes("選了它、現在有帳號的島民證明：<strong>0 張</strong>。"));
    await worker.proofLog.setStoredRulesVersion("another");
    await worker.proofLog.clearViews();
    await worker.proofLog.restart();
    try {
      const unknown = await grid();
      assert.ok(unknown.includes(copy[4]!) && !unknown.includes(copy[2]!.replace("{張數}", "0")));
      for (const face of ["blue-magpie", "leopard-cat"] as const) {
        const page = await asks(face);
        assert.ok(page.includes("選了它、現在有帳號的島民證明：現在算不出來有幾張。") && !page.includes("0 張"), face);
      }
      assert.equal((await popular()).length, FACES.length);
    } finally {
      await worker.proofLog.setStoredRulesVersion("the build's");
      await worker.proofLog.restart();
      await worker.proofLog.viewsFilled();
    }
  });
});

test("Studio sees only current, explicit choices with public accounts, and the public face page has no usage list", async () => {
  await freshProofLog(worker);
  await day(worker, 0);
  const face = await worker.faces.listForStudio({
    id: "1".repeat(32), code: null, name: "海棠花玻璃", threads: "alice", designer: "ds-7k2q9fm4",
    ink: "light", shade: true, series: null, categories: ["animals"], terms: REVIEW_TERMS_SHA256, picture: await darkPicture(),
  });
  assert.equal(face.came, "listed");
  const usage = async () => (await worker.fetch("/__test/faces/proofs-using-face", { method: "POST", body: face.code })).json();
  const card = cardStarting(CARD_A);
  const account = "threads:alice";
  await mustSubmit(worker, await sub(worker, card, root, account), "threads first");
  const chosen = [{ username: "alice", shortId: CARD_A }];
  assert.equal(await worker.faces.setDefault(face.code), "done");
  assert.deepEqual(await usage(), []);
  assert.equal(await worker.faces.setDefault(null), "done");
  await worker.faces.choose(card, face.code);
  assert.deepEqual(await usage(), chosen);
  const page = await worker.fetch(`/faces/${face.code}`);
  assert.equal(page.status, 200);
  assert.doesNotMatch(await page.text(), /7K2Q9FM4XD|proof-uses|preview-mark|\/works\//);
  await worker.faces.choose(card, "blue-magpie");
  assert.deepEqual(await usage(), []);
  await worker.faces.choose(card, face.code);
  assert.deepEqual(await usage(), chosen);
  await day(worker, 1);
  await mustSubmit(worker, await sub(worker, card, root), "threads withdraw");
  assert.deepEqual(await usage(), []);

  await day(worker, 2);
  await mustSubmit(worker, await sub(worker, card, root, account), "threads refresh");
  assert.deepEqual(await usage(), chosen);
  assert.equal(await worker.faces.unlist(face.code), "done");
  assert.deepEqual(await usage(), []);
  assert.equal(await worker.faces.relist(face.code), "authorization_required");
  assert.deepEqual(await usage(), []);
});
