// Choosing a face (#725; #687, 定了的 2, 3, 9, 11): the permit a card proof's
// answer carries, and `POST /api/v1/card-face`, which takes it. Everything
// goes through the Worker's HTTP, with fake cards (test/records.ts). The list
// of faces itself is test/faces.test.ts.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { DRAWING } from "../src/pages/card-image.ts";
import { DARK, darkPicture, lightPicture } from "./face-pictures.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { CLEARED_ON, cardVersion, getPage } from "./pages.ts";
import { readPng } from "./png.ts";
import { TEST_SCOPE, day, freshProofLog, mustSubmit, newCard, publishG3, sub, tw } from "./records.ts";

let worker: TestWorker;
let root: string;
const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
let darkSha: string;

before(async () => {
  worker = await startWorker();
  await worker.setVerifier("stand-in");
  await freshProofLog(worker, { clearedOn: CLEARED_ON });
  root = await publishG3(worker);
  assert.equal(await worker.faces.setCategory("animals", "動物", 1, []), "done");
  const dark = await darkPicture();
  darkSha = sha256(dark);
  const fields = (code: string, ink: "light" | "dark") => ({ code, name: "測試的卡面", credit: "島民證明", creditUrl: "", ink, shade: true, licence: "repository", designer: "official" });
  assert.equal((await worker.faces.list(fields("black-bear", "light"), ["animals"], dark)).listed, true);
  assert.equal((await worker.faces.list(fields("sika-deer", "dark"), ["animals"], await lightPicture())).listed, true);
});
after(() => worker.close());

/** The version of the link preview of a card drawn with the face `face` (`island` for the one the Worker draws). */
const versionOf = (face: string, account: string, checked: string, ordinal: number): string => createHash("sha256").update(`iamreal card image ${DRAWING}\nface ${face}\naccount ${account}\nchecked ${checked}\nordinal ${ordinal}\nover none\n`).digest("hex").slice(0, 12);

/** Asks `POST /api/v1/card-face` with this body, as it is. */
async function chooseText(body: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await worker.fetch("/api/v1/card-face", { method: "POST", body });
  return { status: res.status, body: JSON.parse(await res.text()) as Record<string, unknown> };
}
const choose = (card: string, permit: unknown, face: string, scope = TEST_SCOPE) => chooseText(JSON.stringify({ scope_string: scope, scoped_id: card, face_permit: permit, face }));

/** The short ID of a scoped ID: its first ten characters. */
const shortOf = (card: string): string => card.slice(0, 10);

describe("a permit, and choosing a face with it", () => {
  test("limited choices and previews use the card's ordinal, including the boundary and missing ordinals", async () => {
    await worker.faces.sharePictures(true);
    assert.ok((await worker.faces.list({ code: "early", name: "千島醬", credit: "島民證明", creditUrl: "", ink: "light",
      shade: true, licence: "iamreal-only", designer: "official", maxOrdinal: 2 }, ["animals"], await darkPicture())).listed);
    await worker.faces.sharePictures(false);
    const preview = (card: string) => worker.fetch("/api/v1/face-preview", {
      method: "POST", body: JSON.stringify({ short_id: shortOf(card), face: "early" }),
    });
    const refused = async (card: string, permit: string) => {
      assert.deepEqual(await choose(card, permit, "early"), { status: 400, body: { error: "not_eligible" } });
      const response = await preview(card);
      assert.equal(response.status, 400);
      assert.deepEqual(await response.json(), { error: "not_eligible" });
    };
    for (let index = 0; index < 3; index++) {
      const card = newCard();
      const answer = await mustSubmit(worker, await sub(worker, card, root, "threads:alice"), "threads first");
      assert.equal(answer.ordinal, index + 1);
      if (index < 2) {
        assert.equal((await preview(card)).status, 200);
        assert.equal((await choose(card, answer.face_permit, "early")).status, 200);
      } else {
        assert.equal((await choose(card, answer.face_permit, "sika-deer")).status, 200);
        await refused(card, answer.face_permit);
      }
      if (index === 1) {
        assert.equal((await choose(card, answer.face_permit, "sika-deer")).status, 200);
        await worker.proofLog.setStoredRulesVersion("another");
        try {
          await worker.proofLog.forgetOrdinals();
          await worker.proofLog.restart();
          await refused(card, answer.face_permit);
          // The log can also answer while the views are behind the last record.
          await worker.proofLog.clearViews();
          await worker.proofLog.restart();
          await refused(card, answer.face_permit);
        } finally {
          await worker.proofLog.setStoredRulesVersion("the build's");
          await worker.proofLog.restart();
        }
      }
      if (index > 0) assert.ok((await getPage(worker, "/p/" + shortOf(card))).page.includes("/faces/sika-deer"));
    }
  });

  test("a card proof's answer carries a permit; with it the card chooses a face, and its page and link preview have it, at a new version", async () => {
    const card = newCard();
    const answer = await mustSubmit(worker, await sub(worker, card, root, "threads:alice"), "threads first");
    assert.match(answer.face_permit, /^[0-9]+\.[0-9a-f]{64}$/);
    assert.equal(answer.card_image_version, versionOf("island", "alice", "2026-11-20", answer.ordinal));
    const chosen = await choose(card, answer.face_permit, "black-bear");
    assert.deepEqual(chosen, { status: 200, body: { card_image_version: versionOf("black-bear", "alice", "2026-11-20", answer.ordinal) } });
    const { page } = await getPage(worker, `/p/${shortOf(card)}`);
    assert.ok(page.includes(`<img class="face" src="/face-img/${darkSha}.png" alt="">`));
    assert.ok(page.includes(`card.png?v=${chosen.body.card_image_version}`));
    // The link preview at that version is drawn with the picture: its largest spot, at the right of the card (test/faces.test.ts).
    const preview = await worker.fetch(`/p/${shortOf(card)}/card.png?v=${chosen.body.card_image_version}`);
    assert.equal(preview.status, 200);
    const image = readPng(new Uint8Array(await preview.arrayBuffer()));
    assert.deepEqual([...image.rgb.subarray((343 * image.width + 865) * 3, (343 * image.width + 865) * 3 + 3)], [...DARK.spots]);
    // Changed one's mind: the same permit chooses again.
    const again = await choose(card, answer.face_permit, "sika-deer");
    assert.deepEqual(again, { status: 200, body: { card_image_version: versionOf("sika-deer", "alice", "2026-11-20", answer.ordinal) } });
    assert.notEqual(cardVersion("alice", "2026-11-20", answer.ordinal), again.body.card_image_version);
  });

  test("refused, each with its own error: an expired permit, one never issued, another card's, one an earlier card proof gave, a face not in the list; and what is not in the format is malformed", async () => {
    await worker.setClock(tw("2026-11-20", "13:00:00"));
    const [card, other] = [newCard(), newCard()];
    const first = await mustSubmit(worker, await sub(worker, card, root, "threads:alice"), "threads first");
    const theOther = await mustSubmit(worker, await sub(worker, other, root, "threads:bob"), "threads first");
    const refused = (error: string) => ({ status: 400, body: { error } });
    assert.deepEqual(await choose(card, `${first.face_permit.split(".")[0]}.${"0".repeat(64)}`, "black-bear"), refused("permit_unknown"), "random bytes the back end never gave");
    assert.deepEqual(await choose(card, "not a permit", "black-bear"), refused("permit_unknown"));
    assert.deepEqual(await choose(card, `1.${"0".repeat(64)}`, "black-bear"), refused("permit_expired"), "a text in the form of a permit whose moment has come, whoever made it");
    assert.deepEqual(await choose(card, theOther.face_permit, "black-bear"), refused("permit_card"));
    assert.deepEqual(await choose(card, first.face_permit, "nobody"), refused("face_unknown"));
    assert.deepEqual(await choose(card, first.face_permit, "black-bear", "iamreal-test:public:1__________"), { status: 400, body: { error: "malformed" } }, "a scope this proof log does not take");
    assert.deepEqual(await chooseText(JSON.stringify({ scope_string: TEST_SCOPE, scoped_id: card, face_permit: first.face_permit })), { status: 400, body: { error: "malformed" } }, "no face");
    assert.deepEqual(await choose(card, 7, "black-bear"), { status: 400, body: { error: "malformed" } });
    // The card proofs again: the permit it gave before is of no use, the new one is.
    const second = await mustSubmit(worker, await sub(worker, card, root, "threads:alice"), "threads refresh");
    assert.deepEqual(await choose(card, first.face_permit, "black-bear"), refused("permit_unknown"));
    assert.equal((await choose(card, second.face_permit, "black-bear")).status, 200);
    // 30 minutes on, it has expired; its row is deleted when the alarm rings, and it is expired all the same.
    await worker.setClock(new Date(tw("2026-11-20", "13:30:00").getTime() + 1000));
    assert.deepEqual(await choose(card, second.face_permit, "sika-deer"), refused("permit_expired"));
    await worker.proofLog.runAlarm();
    assert.deepEqual((await worker.proofLog.facePermits()).filter((p) => p.scoped_id === card), []);
    assert.deepEqual(await choose(card, second.face_permit, "sika-deer"), refused("permit_expired"));
    assert.ok((await getPage(worker, `/p/${shortOf(card)}`)).page.includes(`/face-img/${darkSha}.png`), "the face chosen before it expired stays");
  });

  test("a card that withdraws every account gets no permit, and the one it had is of no use", async () => {
    await worker.setClock(tw("2026-11-20", "14:00:00"));
    const card = newCard();
    const first = await mustSubmit(worker, await sub(worker, card, root, "threads:carol"), "threads first");
    const withdrawn = await mustSubmit(worker, await sub(worker, card, root), "threads withdraw");
    assert.equal(withdrawn.face_permit, null);
    assert.equal(withdrawn.card_image_version, null);
    assert.deepEqual(await choose(card, first.face_permit, "black-bear"), { status: 400, body: { error: "permit_unknown" } });
  });

  test("the back end keeps of a permit its SHA-256, its card and when it expires, and nothing else; no entry of the connection log has it", async () => {
    await worker.setClock(tw("2026-11-20", "15:00:00"));
    const card = newCard();
    const answer = await mustSubmit(worker, await sub(worker, card, root, "threads:dave"), "threads first");
    assert.equal((await choose(card, answer.face_permit, "black-bear")).status, 200);
    const rows = (await worker.proofLog.facePermits()).filter((p) => p.scoped_id === card);
    assert.deepEqual(rows, [{ scope_string: TEST_SCOPE, scoped_id: card, permit_sha256: sha256(new TextEncoder().encode(answer.face_permit)), expires_ms: tw("2026-11-20", "15:30:00").getTime() }]);
    assert.equal(answer.face_permit.split(".")[0], String(tw("2026-11-20", "15:30:00").getTime() / 1000));
    for (const entry of await worker.connectionLog()) assert.ok(!entry.text.includes(answer.face_permit.split(".")[1]!), entry.key);
  });

  test("an update keeps the face the card chose; so does a rebuild from the proof log; and choosing changes nothing of the proof log", async () => {
    await worker.setClock(tw("2026-11-20", "16:00:00"));
    const card = newCard();
    const first = await mustSubmit(worker, await sub(worker, card, root, "threads:erin"), "threads first");
    const fingerprint = async () => (await worker.fetch("/api/v1/fingerprint")).text();
    const proofLog = async () => [await worker.proofLog.stored(), (await worker.files("proof-log/")).map((f) => [f.key, sha256(f.bytes)]), await fingerprint()];
    const before = await proofLog();
    assert.equal((await choose(card, first.face_permit, "black-bear")).status, 200);
    assert.deepEqual(await proofLog(), before, "the records, the files of the proof log and its fingerprint");
    // The next day the card proofs again: the answer's version is that of the face it chose, and so is the page's.
    await day(worker, 1);
    await worker.proofLog.runAlarm();
    const updated = await mustSubmit(worker, await sub(worker, card, root, "threads:erin"), "threads refresh");
    assert.equal(updated.card_image_version, versionOf("black-bear", "erin", "2026-11-21", first.ordinal));
    const { page } = await getPage(worker, `/p/${shortOf(card)}`);
    assert.ok(page.includes(`card.png?v=${updated.card_image_version}`));
    // The card state file the publication wrote has nothing of a face: a card that chose one has the keys of one that did not.
    await worker.setClock(tw("2026-11-22", "00:00:01"));
    await worker.proofLog.runAlarm();
    const lines = new TextDecoder().decode((await worker.files("proof-log/card-state/2026-11-22.jsonl"))[0]!.bytes).trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
    assert.ok(lines.length >= 2);
    for (const line of lines) assert.deepEqual(Object.keys(line).sort(), Object.keys(lines[0]!).sort());
    assert.ok(!JSON.stringify(lines).includes("black-bear"));
    // A rebuild from the proof log leaves the face the card chose.
    await worker.proofLog.holdAlarm(true);
    assert.equal(await worker.proofLog.beginRebuild("faces-kept"), true);
    for (let steps = 0; (await worker.proofLog.rebuildStatus())!.status === "running"; steps++) {
      assert.ok(steps < 20, "the rebuild ends");
      await worker.proofLog.runAlarm();
    }
    assert.equal((await worker.proofLog.rebuildStatus())!.status, "swapped");
    await worker.proofLog.holdAlarm(false);
    assert.ok((await getPage(worker, `/p/${shortOf(card)}`)).page.includes(`/face-img/${darkSha}.png`));
  });

  test("banned, the card that chose the face is drawn with the default one; the ban lifted, with the face", async () => {
    const card = newCard();
    const answer = await mustSubmit(worker, await sub(worker, card, root, "threads:frank"), "threads first");
    assert.equal((await choose(card, answer.face_permit, "black-bear")).status, 200);
    const checked = "2026-11-22";
    assert.equal(await worker.faces.ban("black-bear"), "done");
    const off = (await getPage(worker, `/p/${shortOf(card)}`)).page;
    assert.ok(!off.includes(`/face-img/${darkSha}.png`) && off.includes(`card.png?v=${versionOf("island", "frank", checked, answer.ordinal)}`));
    assert.deepEqual(await choose(card, answer.face_permit, "black-bear"), { status: 400, body: { error: "face_unknown" } }, "nor can it be chosen while it is banned");
    assert.equal(await worker.faces.unban("black-bear"), "done");
    assert.ok((await getPage(worker, `/p/${shortOf(card)}`)).page.includes(`card.png?v=${versionOf("black-bear", "frank", checked, answer.ordinal)}`));
  });

  test("a stopped face stays on the card that has it and leaves the list; no other card can choose it, nor can the card once it changed; resumed, any card can (#1690)", async () => {
    const [keeper, other] = [newCard(), newCard()];
    const kept = await mustSubmit(worker, await sub(worker, keeper, root, "threads:grace"), "threads first");
    const theOther = await mustSubmit(worker, await sub(worker, other, root, "threads:heidi"), "threads first");
    assert.equal((await choose(keeper, kept.face_permit, "black-bear")).status, 200);
    const listed = async () => ((await (await worker.fetch("/api/v1/faces")).json()) as { faces: { code: string }[]; categories: { faces: string[] }[] });
    assert.ok((await listed()).faces.some((f) => f.code === "black-bear"));
    assert.equal(await worker.faces.changeOffering("black-bear", "stop"), "done");
    try {
      const list = await listed();
      assert.ok(!list.faces.some((f) => f.code === "black-bear"), "out of the faces to choose from");
      assert.ok(list.categories.every((c) => !c.faces.includes("black-bear")), "and out of every category, popular and new ones too");
      const checked = "2026-11-22";
      const drawn = versionOf("black-bear", "grace", checked, kept.ordinal);
      const { page } = await getPage(worker, `/p/${shortOf(keeper)}`);
      assert.ok(page.includes(`<img class="face" src="/face-img/${darkSha}.png" alt="">`) && page.includes(`card.png?v=${drawn}`), "the card that has it is still drawn with it");
      const preview = await worker.fetch(`/p/${shortOf(keeper)}/card.png?v=${drawn}`);
      const image = readPng(new Uint8Array(await preview.arrayBuffer()));
      assert.deepEqual([...image.rgb.subarray((343 * image.width + 865) * 3, (343 * image.width + 865) * 3 + 3)], [...DARK.spots], "so is its link preview");
      assert.deepEqual(await choose(other, theOther.face_permit, "black-bear"), { status: 400, body: { error: "face_unknown" } }, "another card cannot choose it");
      assert.deepEqual(await choose(keeper, kept.face_permit, "black-bear"), { status: 200, body: { card_image_version: drawn } }, "the card that has it may send it again");
      assert.equal((await choose(keeper, kept.face_permit, "sika-deer")).status, 200);
      assert.deepEqual(await choose(keeper, kept.face_permit, "black-bear"), { status: 400, body: { error: "face_unknown" } }, "changed, it cannot have it back");
    } finally {
      assert.equal(await worker.faces.changeOffering("black-bear", "resume"), "done");
    }
    assert.equal((await choose(other, theOther.face_permit, "black-bear")).status, 200, "resumed, any card can choose it");
    assert.equal((await choose(keeper, kept.face_permit, "black-bear")).status, 200);
  });

  test("a ban and its lifting leave the offering as it was: stopped, banned, lifted (#1546; #1675, 驗收 3)", async () => {
    // 甲 chose the face before; 乙 never did; 丙 chose it and changed while it was banned.
    const [kept, never, changed] = [newCard(), newCard(), newCard()];
    const permits = new Map<string, string>();
    for (const [card, account] of [[kept, "ivan"], [never, "judy"], [changed, "mallory"]] as const) {
      permits.set(card, (await mustSubmit(worker, await sub(worker, card, root, `threads:${account}`), "threads first")).face_permit);
    }
    const shows = async (card: string, face: string) => (await getPage(worker, `/p/${shortOf(card)}`)).page.includes(`/face-img/${face}.png`);
    for (const card of [kept, changed]) assert.equal((await choose(card, permits.get(card), "black-bear")).status, 200);
    for (const [stopsFirst, label] of [[true, "stopped first"], [false, "offered"]] as const) {
      if (stopsFirst) assert.equal(await worker.faces.changeOffering("black-bear", "stop"), "done");
      assert.equal(await worker.faces.ban("black-bear"), "done");
      try {
        assert.ok(!await shows(kept, darkSha), `${label}: banned, 甲 shows the default face`);
        for (const card of [never, kept]) assert.deepEqual(await choose(card, permits.get(card), "black-bear"), { status: 400, body: { error: "face_unknown" } }, `${label}: nobody chooses it while it is banned`);
        if (stopsFirst) assert.equal((await choose(changed, permits.get(changed), "sika-deer")).status, 200);
      } finally {
        assert.equal(await worker.faces.unban("black-bear"), "done");
      }
      assert.ok(await shows(kept, darkSha), `${label}: lifted, 甲 shows the face again`);
      assert.ok(!await shows(changed, darkSha), `${label}: 丙 keeps what it changed to`);
      assert.deepEqual((await worker.faces.now()).stopped.includes("black-bear"), stopsFirst, `${label}: the offering is what it was before the ban`);
      const other = await choose(never, permits.get(never), "black-bear");
      assert.equal(other.status, stopsFirst ? 400 : 200, `${label}: 乙 may choose it only if it was offered`);
      if (stopsFirst) assert.equal(await worker.faces.changeOffering("black-bear", "resume"), "done");
    }
  });

  test("the card state file is byte for byte that of a proof log in which the card chose nothing", async () => {
    const card = newCard();
    const cardStateFile = async (chooses: boolean): Promise<Uint8Array> => {
      await freshProofLog(worker, { clearedOn: CLEARED_ON });
      const crl = await publishG3(worker);
      await worker.setClock(tw("2026-11-20", "23:50:00"));
      const answer = await mustSubmit(worker, await sub(worker, card, crl, "threads:alice"), "threads first");
      if (chooses) assert.equal((await choose(card, answer.face_permit, "black-bear")).status, 200);
      await worker.setClock(tw("2026-11-21", "00:00:01"));
      await worker.proofLog.runAlarm();
      return (await worker.files("proof-log/card-state/2026-11-21.jsonl"))[0]!.bytes;
    };
    const [chose, didNot] = [await cardStateFile(true), await cardStateFile(false)];
    assert.ok(chose.length > 0);
    assert.ok(Buffer.from(chose).equals(Buffer.from(didNot)));
  });
});
