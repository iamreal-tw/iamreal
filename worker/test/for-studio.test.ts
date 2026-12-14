// The back end's studio entrypoint (src/for-studio.ts): the exposed methods,
// listing an approved work, and exclusion of project faces from usage reads.
// With both Workers running, see studio/test/listing.test.ts.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { FACES_CACHE, FACES_KEY, FACES_TYPE, STARTING_DESCRIPTIONS, facesOfLines, generatedCode, isFaceCode, isSeriesCode, seriesOfLines } from "../src/face-list.ts";
import { REVIEW_TERMS_SHA256, type StudioWork } from "../src/studio-listing.ts";
import { block } from "./copy.ts";
import { darkPicture, lightPicture, smallPicture, textChunk } from "./face-pictures.ts";
import { shortId } from "iamreal-protocol/scoped-id.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { CARD_A, cardStarting } from "./pages.ts";
import { day, freshProofLog, mustSubmit, newCard, publishG3, sub } from "./records.ts";

let worker: TestWorker;
let dark: Uint8Array;
let light: Uint8Array;
before(async () => {
  worker = await startWorker();
  [dark, light] = [await darkPicture(), await lightPicture()];
  // Most works here are drawn on one picture, as codes could share one before #1688; the test of that rule turns this off.
  await worker.faces.sharePictures(true);
  for (const [i, code] of ["animals", "plants", "official"].entries()) assert.equal(await worker.faces.setCategory(code, code, i + 1, []), "done");
});
after(() => worker.close());

const ALICE = "ds-7k2q9fm4";
/** Each call is another work, unless it says which. */
let works = 0;
const idOf = (n: number): string => n.toString(16).padStart(32, "0");
const work = (more: Partial<Record<keyof StudioWork, unknown>> = {}): Parameters<TestWorker["faces"]["listForStudio"]>[0] => ({ id: idOf(++works), code: null, name: "黑熊", threads: "alice", ink: "light", shade: true, designer: ALICE, series: null, categories: ["animals"], terms: REVIEW_TERMS_SHA256, picture: dark, ...more }) as never;
const listFile = async (): Promise<string> => new TextDecoder().decode((await worker.files(FACES_KEY))[0]?.bytes ?? new Uint8Array());
const state = async (): Promise<unknown> => [(await worker.files("faces/")).map((f) => f.key).sort(), await listFile(), await worker.faces.now(), await worker.faces.licensedTerms()];
const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

test("the entrypoint confirms Threads, changes attribution, lists a face, reports review counts and reads public face usage, with no fetch", async () => {
  assert.deepEqual(await worker.faces.forStudioHas(), [true, "constructor", "hasValidThreadsProof", "changeDesignerThreads", "list", "publish", "publicationStatus", "seriesNames", "organize", "organizeStatus", "rename", "renameStatus", "offer", "offeringStatus", "closeDesigner", "listingStatus", "topics", "changeTopics", "reportReviewCounts", "proofsUsingFace"]);
  // It is the one entrypoint by name of the Worker: every other class index.ts exports is a Durable Object's.
  const index = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
  assert.deepEqual([...index.matchAll(/^export (?!default)(.*)$/gm)].map((m) => /^\{ (\w+) \} from/.exec(m[1]!)?.[1]).sort(), ["CardProofsSwitch", "Counts", "DisplayStops", "Faces", "ForStudio", "ProofContainer", "ProofLog", "Starts", "VerifierStats"]);
});

test("only open topics cross the binding, even before the first listing", async () => {
  const topics = async () => (await worker.fetch("/__test/faces/topics")).json();
  const expected = [
    { code: "animals", name: "animals", description: "", position: 1 },
    { code: "plants", name: "plants", description: "", position: 2 },
  ];
  assert.deepEqual(await topics(), expected);
  for (const code of ["politics", "curated", "default"]) {
    assert.equal(await worker.faces.makeCategory(code, code), "done");
    assert.deepEqual(await worker.faces.listForStudio(work({ categories: ["animals", code] })), { came: "refused", why: "categories" });
    assert.equal(await worker.faces.removeCategory(code), "done");
  }
  assert.deepEqual(await topics(), expected);
});

test("an object from before topic descriptions gets the starting description of each of the seven topics, and only those", async () => {
  assert.equal(await worker.faces.makeCategory("birds", "birds"), "done");
  await worker.faces.beforeTopicDescriptions();
  const described = ((await worker.faces.now()).categories as unknown as { code: string; description: string }[])
    .filter(c => ["animals", "plants", "birds"].includes(c.code)).map(c => [c.code, c.description]);
  assert.deepEqual(described, [["animals", "野生動物、寵物、海洋生物"], ["plants", "花卉、樹木及其他植物"], ["birds", ""]]);
  assert.equal(await worker.faces.removeCategory("birds"), "done");
});

test("the starting descriptions are the copy file's, word for word, in the topics' order", () => {
  const lines = block("studio-topics.md", "題材的說明");
  const names = ["台灣", "植物", "動物", "食物", "自然風景", "人文", "其他"];
  assert.deepEqual(lines.filter((_, i) => i % 2 === 0), names);
  assert.deepEqual(lines.filter((_, i) => i % 2 === 1), Object.values(STARTING_DESCRIPTIONS));
  assert.deepEqual(Object.keys(STARTING_DESCRIPTIONS), ["taiwan", "plants", "animals", "food", "nature", "culture", "other"]);
});

test("account confirmation returns exactly a boolean for missing, current and withdrawn proofs", async () => {
  await freshProofLog(worker);
  await worker.setVerifier("stand-in");
  const confirm = async (username: string): Promise<unknown> => {
    const answer = await worker.fetch("/__test/faces/confirm-threads", { method: "POST", body: JSON.stringify(username) });
    assert.equal(answer.status, 200);
    return answer.json();
  };
  const card = newCard();
  const root = await publishG3(worker);
  assert.equal(await confirm("alice"), false);
  assert.equal(await confirm("https://www.threads.com/@alice"), false);
  await mustSubmit(worker, await sub(worker, card, root, "threads:alice"), "threads first");
  assert.equal(await confirm("alice"), true);
  await day(worker, 1);
  await mustSubmit(worker, await sub(worker, card, root), "threads withdraw");
  assert.equal(await confirm("alice"), false);
});

test("what is refused leaves nothing behind: no picture, no series, no line, no face", async () => {
  const was = await state();
  const why = async (more: Partial<Record<keyof StudioWork, unknown>>): Promise<string> => {
    const came = await worker.faces.listForStudio(work(more));
    return came.came === "refused" ? came.why : came.came;
  };
  const NEW = { name: "新的系列" };
  for (const designer of ["official", "alice@example.com", "", null]) assert.equal(await why({ designer, series: NEW }), "designer", String(designer));
  for (const code of ["Bear", "", 7]) assert.equal(await why({ code, series: NEW }), "code", String(code));
  for (const id of [undefined, "", "7", "g".repeat(32)]) await assert.rejects(why({ id, series: NEW }));
  assert.equal(await why({ name: "", series: NEW }), "name");
  assert.equal(await why({ threads: "", series: NEW }), "credit");
  assert.equal(await why({ series: { name: "" } }), "series");
  assert.equal(await why({ series: { name: "字".repeat(41) } }), "series");
  assert.equal(await why({ series: { code: "s-nonesuch" } }), "series");
  for (const categories of [[], null, "plants", ["plants", "plants"], [""], ["plants", " "], ["popular"], ["new-listings"]]) {
    assert.equal(await why({ categories, series: NEW }), "categories");
  }
  assert.equal(await why({ categories: ["animals", "nowhere"], series: NEW }), "categories");
  assert.equal(await why({ categories: ["official"], series: NEW }), "official_only");
  // Only a work agreed to the terms of this back end's review edition.
  for (const terms of [undefined, null, "", "0".repeat(64), REVIEW_TERMS_SHA256.toUpperCase()]) assert.equal(await why({ terms, series: NEW }), "licence", String(terms));
  assert.equal(await why({ picture: new Uint8Array([1, 2, 3]), series: NEW }), "not_png");
  assert.equal(await why({ picture: await smallPicture(), series: NEW }), "size");
  const faint = await worker.faces.listForStudio(work({ picture: light, shade: false, series: NEW }));
  assert.ok(faint.came === "refused" && faint.why === "contrast" && faint.contrasts!.length === 6);
  assert.deepEqual(await state(), was);
});

test("a work is listed: the terms' licence and the Threads attribution; a code the server makes; its new series; where its picture is", async () => {
  const BEAR = idOf(1000);
  const came = await worker.faces.listForStudio({ ...work({ id: BEAR, series: { name: "山裡的動物" } }), licence: "repository", creditUrl: "https://example.com/" } as never);
  assert.ok(came.came === "listed", JSON.stringify(came));
  assert.ok(isFaceCode(came.code) && came.code.length === generatedCode().length && came.code.startsWith("d-"));
  assert.ok(isSeriesCode(came.series));
  assert.equal(came.picture, `faces/${sha(dark)}.png`);
  const now = await worker.faces.now();
  assert.equal(now.faces.length, 1);
  assert.equal(came.at, now.faces[0]!.listedAt);
  const { listedAt: _, ...face } = now.faces[0]!;
  assert.deepEqual(face, { code: came.code, name: "黑熊", credit: "@alice", creditUrl: "https://www.threads.com/@alice", ink: "light", shade: "standard", licence: "face-terms", designer: ALICE, series: came.series, sha256: sha(dark), unlistedAt: null });
  assert.deepEqual(now.categories.find((c) => c.code === "animals")!.faces, [came.code]);
  assert.deepEqual(now.series, [{ code: came.series, designer: ALICE, name: "山裡的動物" }]);
  const lines = (await listFile()).trimEnd().split("\n").map((line) => JSON.parse(line));
  assert.deepEqual(lines.filter((line) => line.action === "designer").map(({ time, ...line }) => line), [{ action: "designer", designer: ALICE, threads: "alice" }]);
  assert.equal(lines.at(-1).action, "list");
  assert.ok(!("credit" in lines.at(-1)) && !("credit_url" in lines.at(-1)));
  assert.deepEqual(facesOfLines(await listFile()), now.faces);
  // The terms it is licensed under stay with the back end, after the studio deletes the designer's account.
  assert.deepEqual(await worker.faces.licensedTerms(), { [came.code]: REVIEW_TERMS_SHA256 });

  // Asked again, with its series by name or by code, even under another name since: the same face, and nothing more.
  const was = await state();
  assert.deepEqual(await worker.faces.listForStudio(work({ id: BEAR, series: { name: "山裡的動物" } })), came);
  assert.deepEqual(await worker.faces.listForStudio(work({ id: BEAR, series: { code: came.series } })), came);
  assert.deepEqual(await worker.faces.listForStudio(work({ id: BEAR, code: came.code })), came);
  assert.deepEqual(await state(), was);

  // Neither a retry nor the admin can renew the authorization.
  assert.equal(await worker.faces.unlist(came.code), "done");
  const unlisted = await state();
  assert.deepEqual(await worker.faces.listForStudio(work({ id: BEAR })), { came: "refused", why: "unlisted" });
  assert.deepEqual(await state(), unlisted);
  assert.equal(await worker.faces.relist(came.code), "authorization_required");
  // The ID of the work is in nothing public.
  assert.ok(!(await listFile()).includes(BEAR) && !JSON.stringify(await worker.faces.now()).includes(BEAR));
});

test("another work is another face only with another picture: the same PNG, in another series or none, is refused (#1688)", async () => {
  await worker.faces.sharePictures(false);
  try {
    const picture = await darkPicture();
    const a = await worker.faces.listForStudio(work({ name: "雲豹", series: { name: "甲" }, picture }));
    assert.ok(a.came === "listed");
    const before = await state();
    for (const series of [{ name: "乙" }, null]) {
      assert.deepEqual(await worker.faces.listForStudio(work({ name: "雲豹", series, picture })), { came: "refused", why: "picture_taken" });
    }
    assert.deepEqual(await state(), before, "a refusal writes nothing, not even a series");
    const b = await worker.faces.listForStudio(work({ name: "雲豹", series: { name: "乙" }, picture: await darkPicture() }));
    assert.ok(b.came === "listed");
    const now = await worker.faces.now();
    assert.deepEqual([a, b].map((l) => now.series.find((s) => s.code === l.series)?.name), ["甲", "乙"]);
    assert.notEqual(a.code, b.code);
  } finally {
    await worker.faces.sharePictures(true);
  }
});

test("the faces API, card page API and proof page show the designer’s Threads credit; official credit stays as listed", async () => {
  const listed = await worker.faces.listForStudio(work());
  assert.ok(listed.came === "listed");
  const official = { code: "black-bear", name: "黑熊", credit: "島民證明提供", creditUrl: "", ink: "light", shade: "standard", licence: "repository", designer: "official", series: null } as const;
  const officialListing = await worker.faces.list(official, ["official"], dark);
  assert.ok(officialListing.listed, JSON.stringify(officialListing));
  const cards = newCard();
  const root = await publishG3(worker);
  await mustSubmit(worker, await sub(worker, cards, root, "threads:alice"), "threads first");
  const short = shortId(cards);
  const catalogue = await worker.fetch("/api/v1/faces");
  assert.equal(catalogue.status, 200);
  const { faces } = await catalogue.json() as { faces: { code: string; credit: string; credit_url: string | null }[] };
  assert.deepEqual(faces.filter((face) => [official.code, listed.code].includes(face.code)).map((face) => [face.code, face.credit, face.credit_url]).sort(), [
    [listed.code, "@alice", "https://www.threads.com/@alice"],
    [official.code, "島民證明提供", null],
  ].sort());
  await worker.faces.choose(cards, listed.code);
  const api = await worker.fetch("/api/v1/card-page", { method: "POST", body: JSON.stringify({ short_id: short }) });
  assert.equal(api.status, 200);
  const page = await api.json() as { cards: { face: unknown }[] };
  assert.deepEqual(page.cards[0]?.face, { code: listed.code, name: "黑熊", credit: "@alice", credit_url: "https://www.threads.com/@alice" });
  const rendered = await worker.fetch(`/p/${short}`);
  assert.equal(rendered.status, 200);
  const [line] = block("proof-page.md", "1. ", 3);
  const credit = line!.split("　")[1]!;
  assert.ok((await rendered.text()).includes(credit.replace(/：.*/, `：<a href="/designers/${ALICE}">@alice</a>`)));
});

test("the studio changes public attribution by appending a designer record, and retries are safe", async () => {
  const listed = await worker.faces.listForStudio(work());
  assert.ok(listed.came === "listed");
  const before = await listFile();
  // The Faces object uses the deployed log binding. Switch the test back to that log.
  await worker.switchProofLog({});
  await worker.setVerifier("stand-in");
  const change = async (designer: string, threads: string): Promise<unknown> => {
    const res = await worker.fetch("/__test/faces/change-designer-threads", { method: "POST", body: JSON.stringify([designer, threads]) });
    assert.equal(res.status, 200);
    return res.json();
  };
  assert.equal(await change("official", "alice_new"), "not_written");
  assert.equal(await change(ALICE, "@alice_new"), "not_written");
  assert.equal(await change(ALICE, "alice_new"), "no_proof");
  assert.equal(await listFile(), before);
  const changedCard = newCard();
  const root = await publishG3(worker);
  await mustSubmit(worker, await sub(worker, changedCard, root, "threads:alice_new"), "threads first");
  assert.equal(await change(ALICE, "alice_new"), "saved");
  const after = await listFile();
  await day(worker, 1);
  await mustSubmit(worker, await sub(worker, changedCard, root), "threads withdraw");
  assert.equal(await change(ALICE, "alice_new"), "saved");
  assert.equal(await listFile(), after);
  assert.ok(after.startsWith(before));
  const { time, ...record } = JSON.parse(after.slice(before.length));
  assert.ok(time);
  assert.deepEqual(record, { action: "designer", designer: ALICE, threads: "alice_new" });
  assert.equal(facesOfLines(after).find((face) => face.code === listed.code)?.credit, "@alice_new");

  const catalogue = await worker.fetch("/api/v1/faces");
  const { faces } = await catalogue.json() as { faces: { code: string; credit: string; credit_url: string; designer: string }[] };
  const face = faces.find((face) => face.code === listed.code);
  assert.equal(face?.designer, ALICE);
  assert.equal(face?.credit, "@alice_new");
  assert.equal(face?.credit_url, "https://www.threads.com/@alice_new");

  const card = newCard();
  await mustSubmit(worker, await sub(worker, card, root, "threads:alice"), "threads first");
  await worker.faces.choose(card, listed.code);
  const short = shortId(card);
  const api = await worker.fetch("/api/v1/card-page", { method: "POST", body: JSON.stringify({ short_id: short }) });
  const page = await api.json() as { cards: { face: unknown }[] };
  assert.deepEqual(page.cards[0]?.face, { code: listed.code, name: "黑熊", credit: "@alice_new", credit_url: "https://www.threads.com/@alice_new" });
  const rendered = await worker.fetch(`/p/${short}`);
  assert.match(await rendered.text(), /@alice_new<\/a>/);
});

test("a code that only a line of the public file has is refused before anything is written", async () => {
  const line = { time: "2026-12-02T00:00:00Z", action: "list", code: "in-the-file", name: "別的", credit: "Bob", credit_url: "", ink: "light", shade: true, sha256: "0".repeat(64), licence: "repository", designer: "official", series: null };
  await worker.putFile(FACES_KEY, `${await listFile()}${JSON.stringify(line)}\n`, FACES_CACHE, FACES_TYPE);
  // A picture of another SHA-256, which nothing was stored of.
  const another = new Uint8Array(Buffer.concat([dark.subarray(0, 33), textChunk(), dark.subarray(33)]));
  const was = await state();
  assert.deepEqual(await worker.faces.listForStudio(work({ name: "水鹿", code: "in-the-file", picture: another, series: { name: "丙" } })), { came: "refused", why: "code_taken" });
  assert.deepEqual(await state(), was);
});

test("two works with one code at once: one is listed, and the other leaves no series", async () => {
  const both = await Promise.all(["丁", "戊"].map((name) => worker.faces.listForStudio(work({ name: "穿山甲", code: "pangolin", series: { name } }))));
  assert.deepEqual(both.map((l) => (l.came === "refused" ? l.why : l.came)).sort(), ["code_taken", "listed"]);
  assert.equal((await worker.faces.now()).series.filter((s) => ["丁", "戊"].includes(s.name)).length, 1);
});

test("asked for twice at once it is one face; a code another face has is refused", async () => {
  const asked = work({ name: "梅花鹿", picture: light, ink: "dark", code: "sika" });
  const [a, b] = await Promise.all([worker.faces.listForStudio(asked), worker.faces.listForStudio(asked)]);
  assert.ok(a.came === "listed" && a.code === "sika");
  assert.deepEqual(b, a);
  const none = work({ name: "石虎", picture: light, ink: "dark", series: { name: "淺山" } });
  const three = await Promise.all([1, 2, 3].map(() => worker.faces.listForStudio(none)));
  assert.equal(new Set(three.map((l) => (l.came === "listed" ? l.code : l.came))).size, 1);
  assert.equal((await worker.faces.now()).faces.filter((f) => ["梅花鹿", "石虎"].includes(f.name)).length, 2);
  assert.equal(seriesOfLines(await listFile()).filter((s) => s.name === "淺山").length, 1);
  assert.deepEqual(await worker.faces.listForStudio(work({ name: "別的", code: "sika" })), { came: "refused", why: "code_taken" });
});

test("a write that fails is no refusal: asked again it is listed", async () => {
  const egret = work({ name: "白鷺" });
  await worker.faces.failWrites("before");
  try {
    assert.deepEqual(await worker.faces.listForStudio(egret), { came: "not_written" });
  } finally {
    await worker.faces.failWrites(false);
  }
  assert.equal((await worker.faces.listForStudio(egret)).came, "listed");
  assert.equal((await worker.faces.now()).faces.filter((f) => f.name === "白鷺").length, 1);
});

test("a line of this same work that is in the file although its face is not in the list is the one it is listed by: the file has no second code for it", async () => {
  const line = { time: "2026-12-02T00:00:00Z", action: "list", code: "d-0rphan00", name: "黑面琵鷺", ink: "light", shade: true, sha256: sha(dark), licence: "face-terms", designer: ALICE, series: null };
  await worker.putFile(FACES_KEY, `${await listFile()}${JSON.stringify(line)}\n`, FACES_CACHE, FACES_TYPE);
  const query = { id: idOf(1486), designer: ALICE, code: null, sha256: sha(dark), at: null };
  const came = await worker.faces.listForStudio(work({ id: query.id, name: "黑面琵鷺" }));
  assert.ok(came.came === "listed" && came.code === "d-0rphan00", JSON.stringify(came));
  const { came: _, ...first } = came;
  assert.deepEqual(await status(query), { result: "written", first, version: 2, current: { state: "listed", at: first.at }, offering: { version: 1, current: { state: "offered" } } });
  assert.deepEqual(facesOfLines(await listFile()).filter((f) => f.name === "黑面琵鷺").map((f) => f.code), ["d-0rphan00"]);
});

test("the back end measures and records the shade the studio sent", async () => {
  const contrasts = [];
  for (const shade of ["none", "light", "standard", "deep"] as const) {
    const faint = await worker.faces.listForStudio(work({ picture: light, shade }));
    assert.ok(faint.came === "refused" && faint.why === "contrast");
    contrasts.push(faint.contrasts!.find((c) => c.block === "name")!.contrast);
    const listed = await worker.faces.listForStudio(work({ shade }));
    assert.ok(listed.came === "listed");
    const line = (await listFile()).trimEnd().split("\n").at(-1)!;
    assert.deepEqual([JSON.parse(line).code, JSON.parse(line).shade], [listed.code, shade]);
    assert.equal((await worker.faces.now()).faces.find((f) => f.code === listed.code)!.shade, shade);
  }
  assert.deepEqual(contrasts, [...new Set(contrasts)].sort((a, b) => a - b));
  const old = await worker.faces.listForStudio(work({ shade: false }));
  assert.ok(old.came === "listed");
  assert.equal((await worker.faces.now()).faces.find((f) => f.code === old.code)!.shade, "none");
  assert.deepEqual(await worker.faces.listForStudio(work({ shade: "yes" })), { came: "refused", why: "shade" });
});

async function status(query: unknown): Promise<unknown> {
  const res = await worker.fetch("/__test/faces/listing-status", { method: "POST", body: JSON.stringify(query) });
  assert.equal(res.status, 200);
  return res.json();
}

test("only the original operation and owner recover a lost listing reply, without publishing again", async () => {
  const query = { id: idOf(1488), designer: ALICE, code: null, sha256: sha(dark), at: null };
  const during = await worker.fetch("/__test/faces/while-listing", { method: "POST", body: JSON.stringify(query) });
  assert.deepEqual(await during.json(), { result: "processing" });
  assert.deepEqual(await status(query), { result: "not_written" });
  const listed = await worker.faces.listForStudio(work({ id: query.id }));
  assert.ok(listed.came === "listed");
  const before = await state();
  const { came, ...first } = listed;
  const expected = { result: "written", first, version: 1, current: { state: "listed", at: first.at }, offering: { version: 1, current: { state: "offered" } } };
  assert.deepEqual(await status(query), expected);
  assert.deepEqual(await status({ ...query, code: first.code, at: first.at }), expected);
  for (const invalid of [{ designer: "official" }, { designer: "ds-00000000" }, { id: idOf(0), code: first.code }, { id: undefined }, { code: "wrong" }, { sha256: "0".repeat(64) }, { at: "2025-01-01T00:00:00Z", code: first.code }]) {
    assert.deepEqual(await status({ ...query, ...invalid }), { result: "unknown" });
  }
  assert.deepEqual(await state(), before);
});

test("the previous studio still receives its original reply and cannot relist after a lost response", async () => {
  const legacy = work({ id: idOf(771), code: "legacy", shade: true });
  const reply = await worker.faces.listForStudio(legacy);
  assert.ok(reply.came === "listed");
  const listed = await state();
  assert.deepEqual(await worker.faces.listForStudio(legacy), reply);
  assert.deepEqual(await state(), listed);
  assert.equal(await worker.faces.unlist(reply.code), "done");
  const removed = await state();
  assert.deepEqual(await worker.faces.listForStudio(legacy), { came: "refused", why: "unlisted" });
  assert.deepEqual(await state(), removed);
});

test("readers never complete a pending unlisting, restore a face or lose its first listing time", async () => {
  const query = { id: idOf(1489), designer: ALICE, code: "read-only", sha256: sha(dark), at: null };
  const came = await worker.faces.listForStudio(work({ id: query.id, code: query.code }));
  assert.ok(came.came === "listed");
  await worker.faces.failWrites("unconfirmed");
  try {
    assert.equal(await worker.faces.unlist(query.code), "not_written");
  } finally {
    await worker.faces.failWrites(false);
  }
  const pending = await state();
  assert.deepEqual(await status(query), { result: "processing" });
  assert.deepEqual(await state(), pending);
  assert.equal(await worker.faces.unlist(query.code), "unchanged");
  const first = { code: came.code, series: null, picture: came.picture, at: came.at };
  const before = await state();
  const at = facesOfLines(await listFile()).find((f) => f.code === query.code)!.unlistedAt;
  assert.deepEqual(await status(query), { result: "written", first, version: 2, current: { state: "unlisted", at, by: "maintainer", reason: "curation" }, offering: { version: 1, current: { state: "offered" } } });
  assert.deepEqual(await state(), before);
  await worker.setClock(new Date("2027-01-01T00:00:00Z"));
  assert.equal(await worker.faces.relist(query.code), "authorization_required");
  assert.deepEqual(await state(), before);
});

test("legacy requests are not self-removals and private decisions never leave the back end", async () => {
  let id = 1492;
  for (const [internal, reason] of Object.entries({ designer_request: "requested", technical: "technical", copyright: "review", legal: "review", account_control: "review", other_content: "review" })) {
    const query = { id: idOf(++id), designer: ALICE, code: `reason-${id}`, sha256: sha(dark), at: null };
    const receipt = await worker.faces.listForStudio(work({ id: query.id, code: query.code }));
    assert.ok(receipt.came === "listed");
    const { came, ...first } = receipt;
    const response = await worker.fetch(`/__test/faces/unlist?reason=${internal}`, { method: "POST", body: query.code });
    assert.equal(await response.json(), "done");
    const at = facesOfLines(await listFile()).find((f) => f.code === query.code)!.unlistedAt;
    const expected = { result: "written", first, version: 2, current: { state: "unlisted", at, by: "maintainer", reason }, offering: { version: 1, current: { state: "offered" } } };
    assert.deepEqual(await status(query), expected);
    await worker.fetch("/__test/faces/before-reasons", { method: "POST", body: query.code });
    assert.deepEqual(await status(query), { ...expected, current: { ...expected.current, by: "unknown", reason: "unknown" } });
  }
});

test("neither half of a listing alone is a receipt", async () => {
  const query = { id: idOf(1490), designer: ALICE, code: "partial", sha256: sha(dark), at: null };
  const before = await listFile();
  const listed = await worker.faces.listForStudio(work({ id: query.id, code: query.code }));
  assert.ok(listed.came === "listed");
  const full = await listFile();
  await worker.putFile(FACES_KEY, before, FACES_CACHE, FACES_TYPE);
  assert.deepEqual(await status(query), { result: "partial" });
  await worker.putFile(FACES_KEY, full, FACES_CACHE, FACES_TYPE);
  const orphan = JSON.parse(full.trimEnd().split("\n").at(-1)!);
  orphan.code = "orphan";
  await worker.putFile(FACES_KEY, full + JSON.stringify(orphan) + "\n", FACES_CACHE, FACES_TYPE);
  const was = await state();
  assert.deepEqual(await status({ ...query, id: idOf(1491), code: null }), { result: "partial" });
  assert.deepEqual(await status({ ...query, id: idOf(1491), code: orphan.code }), { result: "partial" });
  assert.deepEqual(await state(), was);
  await worker.putFile(FACES_KEY, full, FACES_CACHE, FACES_TYPE);
});

test("usage is withheld for project faces, including rows from before designer numbers", async () => {
  const official = "project-use";
  const { listed } = await worker.faces.list({ code: official, name: "黑熊", credit: "島民證明", creditUrl: "", ink: "light", shade: "standard", licence: "repository", designer: "official", series: null }, ["animals"], dark);
  assert.equal(listed, true);
  await worker.setVerifier("stand-in");
  const root = await publishG3(worker);
  await day(worker, 0);
  const card = cardStarting(CARD_A);
  await mustSubmit(worker, await sub(worker, card, root, "threads:alice"), "threads first");
  await worker.faces.choose(card, official);
  const using = async (): Promise<unknown> => {
    const response = await worker.fetch("/__test/faces/proofs-using-face", { method: "POST", body: official });
    assert.equal(response.status, 200);
    return response.json();
  };
  assert.deepEqual(await using(), [], "project faces with the official marker have no usage list");
  const query = { id: idOf(8888), code: official, designer: ALICE, sha256: sha(dark), at: null };
  assert.equal((await worker.faces.listForStudio(work({ id: query.id }))).came, "listed");
  assert.deepEqual(await status(query), { result: "unknown" });
  await worker.faces.beforeDesigners();
  assert.deepEqual(await status(query), { result: "unknown" });
  assert.deepEqual(await status({ ...query, code: null }), { result: "unknown" });
  assert.equal((await worker.faces.now()).faces.find((face) => face.code === official)?.designer, null);
  assert.deepEqual(await using(), [], "legacy project faces have no usage list either");
});
