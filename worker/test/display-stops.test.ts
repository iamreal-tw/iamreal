import assert from "node:assert/strict";
import { test } from "node:test";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "./access.ts";
import { block, wantLines } from "./copy.ts";
import { darkPicture } from "./face-pictures.ts";
import { startWorker } from "./harness.ts";
import { CARD_A, CARD_B, cardStarting } from "./pages.ts";
import { freshProofLog, mustSubmit, publishG3, sub, tw } from "./records.ts";

test("a maintainer can stop and restore one card's declaration independently of the proof log", async (t) => {
  const worker = await startWorker({ visitorCache: true });
  t.after(() => worker.close());
  await worker.setVerifier("stand-in");
  await freshProofLog(worker);
  const root = await publishG3(worker);
  const a = cardStarting(CARD_A);
  const b = cardStarting(CARD_B);
  await mustSubmit(worker, await sub(worker, a, root, "threads:alice"), "threads first");
  await mustSubmit(worker, await sub(worker, b, root, "threads:alice"), "threads first");
  const time = tw("2026-11-21", "00:00:00");
  await worker.setClock(time);
  await worker.proofLog.runAlarm();
  assert.equal(await worker.faces.setCategory("animals", "動物", 1, []), "done");
  const face = await worker.faces.listForStudio({
    id: "1".padStart(32, "0"), code: null, name: "黑熊", threads: "bob", designer: "ds-7k2q9fm4",
    ink: "light", shade: true, series: null, categories: ["animals"], picture: await darkPicture(),
  });
  assert.ok(face.came === "listed");
  await worker.faces.choose(a, face.code);
  await worker.faces.choose(b, face.code);
  const usage = async (): Promise<unknown> => (await worker.fetch("/__test/faces/proofs-using-face", { method: "POST", body: face.code })).json();
  const usingB = { shortId: CARD_B, username: "alice" };
  const usingA = { shortId: CARD_A, username: "alice" };
  const both = await usage();
  assert.deepEqual(both, [usingA, usingB].sort((a, b) => a.shortId < b.shortId ? -1 : 1));

  const key = await signingKey("display-stops");
  await worker.setAccessCerts(certsOf(key));
  const origin = `https://${ADMIN.host}`;
  const jwt = await accessJwt(key, maintainerClaims(time));
  const admin = async () => (await worker.fetch(`${origin}/admin/display-stops`, { headers: { "Cf-Access-Jwt-Assertion": jwt } })).text();
  const turn = async (action: string, fields: Record<string, string> = {}) => worker.fetch(`${origin}/admin/display-stops/${action}`, {
    method: "POST",
    redirect: "manual",
    headers: { "Cf-Access-Jwt-Assertion": jwt, Origin: origin },
    body: new URLSearchParams(action === "resume" ? fields : { short_id: CARD_A, username: "alice", category: "police_report", receiving_unit: "測試分局", received_on: "2026-11-20", profile_has_no_link: "yes", ...fields }),
  });
  const resume = async (stopId?: string) => turn("resume", {
    stop_id: stopId ?? /name="stop_id" value="([^"]+)"/.exec(await admin())?.[1] ?? "",
  });
  const failWrites = async (mode: "before" | "after" | "none") => {
    assert.equal((await worker.fetch("/__test/display-stops/fail-writes", { method: "PUT", body: mode })).status, 204);
  };
  const path = `/p/${CARD_A}`;
  const account = "/threads/@alice";
  const get = async (path: string) => (await worker.fetch(path)).text();
  const before = await get(path);
  assert.match(before, /@alice/);
  assert.ok((await get(account)).includes(path));
  const versioned = await worker.fetch(`${path}/card.png`, { redirect: "manual" });
  assert.equal(versioned.status, 302);
  const image = versioned.headers.get("Location")!;
  assert.equal((await worker.fetch(image)).status, 200);
  const inputs = async () => (await worker.files()).filter(({ key }) => key.startsWith("proof-log/") || key.startsWith("summary/") || key.startsWith("crl/")).map(({ key, bytes }) => [key, bytes]);
  const original = await inputs();
  assert.ok(original.some(([key]) => key === "summary/latest.jsonl"));

  assert.equal((await turn("stop", { profile_has_no_link: "" })).status, 400);
  assert.equal((await turn("stop", { notes: "a free-form note" })).status, 400);
  assert.deepEqual((await Promise.all([turn("stop"), turn("stop")])).map((r) => r.status).sort(), [303, 409]);
  wantLines(await admin(), block("display-stops.md", "管理後台").filter((line) => line !== "目前沒有停止顯示的帳號。"));
  await failWrites("before");
  assert.equal((await turn("stop", { short_id: CARD_B })).status, 503, "an identical previous line is not a confirmed append");
  assert.deepEqual(await usage(), [usingB], "the state of the other card did not change");
  await failWrites("none");
  await worker.setClock(new Date(time.getTime() + 59_000));
  assert.equal(await get(path), before);
  assert.equal((await worker.fetch(image)).status, 404);
  await worker.setClock(new Date(time.getTime() + 60_000));
  const stopped = await get(path);
  assert.doesNotMatch(stopped, /@alice/);
  assert.ok(stopped.includes(`<title>${block("display-stops.md", "島民證明頁")[0]!}`));
  assert.doesNotMatch(stopped, /這張島民證明現在沒有任何帳號/);
  const termsLink = /href="([^"]+)">使用條款第四段<\/a>/.exec(stopped)?.[1];
  assert.equal(termsLink, "/terms#display");
  const terms = new URL(termsLink, worker.url);
  const termsPage = await worker.fetch(terms.pathname);
  assert.equal(termsPage.status, 200);
  assert.ok((await termsPage.text()).includes(`id="${terms.hash.slice(1)}"`));
  const lookup = await get(account);
  assert.ok(!lookup.includes(path));
  assert.ok(lookup.includes(`/p/${CARD_B}`));
  assert.deepEqual(await usage(), [usingB]);
  assert.equal((await worker.fetch(image)).status, 404);
  assert.equal((await worker.fetch(`/hang/${CARD_A}`, { redirect: "manual" })).headers.get("Location"), "/hang");
  const app = await worker.fetch("/api/v1/card-page", { method: "POST", body: JSON.stringify({ short_id: CARD_A }) });
  assert.equal(app.status, 200);
  const { cards } = await app.json() as { cards: { account: string; display_stop: string }[] };
  assert.deepEqual(cards.map(({ account, display_stop }) => [account, display_stop]), [["alice", "other"]]);
  assert.deepEqual(await inputs(), original);

  const oldStopId = /name="stop_id" value="([^"]+)"/.exec(await admin())![1]!;
  await failWrites("after");
  assert.equal((await resume(oldStopId)).status, 303, "the write was confirmed after its response failed");
  await failWrites("none");
  await worker.setClock(new Date(time.getTime() + 120_000));
  assert.match(await get(path), /@alice/);
  assert.ok((await get(account)).includes(path));
  assert.equal((await worker.fetch(image)).status, 200);
  assert.deepEqual(await usage(), both);
  assert.deepEqual(await inputs(), original);
  assert.doesNotMatch(await admin(), /測試分局/);
  const file = (await worker.files("display-stops.jsonl"))[0]!;
  const firstPublicLines = new TextDecoder().decode(file.bytes);
  assert.equal(firstPublicLines,
    '{"date":"2026-11-21","action":"stop","category":"police_report"}\n' +
    '{"date":"2026-11-21","action":"resume","category":"police_report"}\n');

  assert.equal((await turn("stop", { category: "official_document", authority: "測試機關", reference: "測字第001號" })).status, 303);
  assert.match(await admin(), /測試機關.*測字第001號/);
  assert.equal((await resume(oldStopId)).status, 409, "an earlier stop cannot resume this one");
  const freshPage = async () => (await worker.fetch(path, { headers: { "Cache-Control": "no-cache" } })).text();
  await mustSubmit(worker, await sub(worker, a, root, "threads:alice"), "threads refresh");
  assert.doesNotMatch(await freshPage(), /@alice/);
  await mustSubmit(worker, await sub(worker, a, root, "threads:bob"), "threads switch");
  const switched = await freshPage();
  assert.match(switched, /@bob/);
  assert.doesNotMatch(switched, /@alice/);
  assert.equal((switched.match(/<li><time>/g) ?? []).length, 3, "display stops preserve the history's rows");
  assert.equal((await resume()).status, 303);
  assert.match(await freshPage(), /@alice/, "resuming restores the historical account too");
  assert.doesNotMatch(await admin(), /測試機關|測字第001號/);
  const afterOfficial = (await worker.files("display-stops.jsonl"))[0]!;
  assert.equal(new TextDecoder().decode(afterOfficial.bytes), firstPublicLines +
    '{"date":"2026-11-21","action":"stop","category":"official_document"}\n' +
    '{"date":"2026-11-21","action":"resume","category":"official_document"}\n');

  const collision = cardStarting(CARD_B);
  await mustSubmit(worker, await sub(worker, collision, root, "threads:alice"), "threads first");
  await worker.faces.choose(collision, face.code);
  const usingNewAccount = { shortId: CARD_A, username: "bob" };
  assert.deepEqual(await usage(), [usingB, usingB, usingNewAccount]);
  const other = { short_id: CARD_B };
  assert.equal((await turn("stop", other)).status, 404, "the operator must disambiguate the two cards");
  assert.equal((await turn("stop", { ...other, ordinal: "3" })).status, 303);
  assert.match(await admin(), /第 3 張島民證明/);
  assert.deepEqual(await usage(), [usingB, usingNewAccount]);
  assert.equal((await resume()).status, 303);
});
