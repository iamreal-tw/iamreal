import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { displayFields, documentFields, officialStops, workspace } from "./account-workspace.ts";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "./access.ts";
import { block, notOnPage, wantLines } from "./copy.ts";
import { darkPicture } from "./face-pictures.ts";
import { startWorker, type TestWorker } from "./harness.ts";
import { CARD_A, CARD_B, cardStarting, element, elements, previewImageMeta, wantOwnerSettingsEntry } from "./pages.ts";
import { START, freshProofLog, mustSubmit, publishG3, sub, tw } from "./records.ts";
import { REVIEW_TERMS_SHA256 } from "../src/studio-listing.ts";

async function expectHidden(worker: TestWorker, reason: "account_owner" | "other", face?: string) {
  const post = (path: string, fields = {}) => worker.fetch(`/api/v1/${path}`, { method: "POST", body: JSON.stringify({ short_id: CARD_A, ...fields }) });
  const page = await post("card-page");
  assert.equal(page.status, 200);
  const { cards } = await page.json() as { cards: Record<string, unknown>[] };
  assert.equal(cards.length, 1);
  const { account, face: shown, card_image_version, display_stop, ordinal } = cards[0]!;
  assert.deepEqual([account, shown, card_image_version, display_stop], [null, null, null, reason]);
  assert.equal(typeof ordinal, "number");
  async function expectUnknown(response: Response) {
    assert.equal(response.status, 404);
    assert.equal((await response.json() as { error: string }).error, "proof_unknown");
  }
  await expectUnknown(await post("card-image", { ordinal }));
  if (face) await expectUnknown(await post("face-preview", { face }));
}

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
    ink: "light", shade: true, categories: ["animals"], terms: REVIEW_TERMS_SHA256, picture: await darkPicture(),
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
  const stops = officialStops(worker, origin, { "Cf-Access-Jwt-Assertion": jwt, Origin: origin });
  const turn = async (action: "stop" | "resume", fields: Record<string, string> = {}) =>
    action === "stop" ? stops.stop(documentFields(CARD_A, fields)) : stops.resume(fields.stop_id);
  const resume = async (stopId?: string) => stops.resume(stopId);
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

  assert.equal((await turn("stop", { reference: "" })).status, 400);
  assert.equal((await turn("stop", { notes: "a free-form note" })).status, 400);
  const checked = await (await stops.preview("stop", documentFields(CARD_A))).text();
  const confirm = { ...stops.confirmationOf(checked), checked: "yes" };
  assert.deepEqual((await Promise.all([stops.post("stop", confirm), stops.post("stop", confirm)])).map((r) => r.status).sort(), [200, 409]);
  wantLines(await admin(), block("display-stops.md", "管理後台").filter((line) => line !== "目前沒有依公文停止顯示的帳號。"));
  await failWrites("before");
  assert.equal((await stops.stop(documentFields(CARD_B))).status, 503, "an identical previous line is not a confirmed append");
  assert.deepEqual(await usage(), [usingB], "the state of the other card did not change");
  await failWrites("none");
  await worker.setClock(new Date(time.getTime() + 59_000));
  assert.equal(await get(path), before);
  assert.equal((await worker.fetch(image)).status, 404);
  await worker.setClock(new Date(time.getTime() + 60_000));
  const stopped = await get(path);
  assert.ok(stopped.includes(previewImageMeta("test.iamreal.tw")), "a stopped card uses the site's preview and alt text");
  assert.doesNotMatch(stopped, /@alice|owner-settings-link|owner-account-/);
  assert.ok(stopped.includes(`<title>${block("display-stops.md", "島民證明頁")[0]!}`));
  assert.doesNotMatch(stopped, /這張島民證明現在沒有任何帳號/);
  const termsLink = /href="([^"]+)">使用條款「帳號顯示設定」<\/a>/.exec(stopped)?.[1];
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
  assert.deepEqual(await inputs(), original);

  const [oldStopId] = await stops.stopIds();
  await failWrites("after");
  assert.equal((await resume(oldStopId)).status, 200, "the write was confirmed after its response failed");
  await failWrites("none");
  await worker.setClock(new Date(time.getTime() + 120_000));
  assert.match(await get(path), /@alice/);
  assert.ok((await get(account)).includes(path));
  assert.equal((await worker.fetch(image)).status, 200);
  assert.deepEqual(await usage(), both);
  assert.deepEqual(await inputs(), original);
  assert.doesNotMatch(await admin(), /測試機關/);
  const file = (await worker.files("display-stops.jsonl"))[0]!;
  const firstPublicLines = new TextDecoder().decode(file.bytes);
  assert.equal(firstPublicLines,
    '{"date":"2026-11-21","action":"stop","category":"official_document"}\n' +
    '{"date":"2026-11-21","action":"resume","category":"official_document"}\n');

  assert.equal((await turn("stop")).status, 200);
  assert.match(await admin(), /測試機關.*測字第001號/);
  await expectHidden(worker, "other", face.code);
  assert.equal((await resume(oldStopId)).status, 404, "an earlier stop cannot resume this one");
  const freshPage = async () => (await worker.fetch(path, { headers: { "Cache-Control": "no-cache" } })).text();
  await mustSubmit(worker, await sub(worker, a, root, "threads:alice"), "threads refresh");
  assert.doesNotMatch(await freshPage(), /@alice/);
  await mustSubmit(worker, await sub(worker, a, root, "threads:bob"), "threads switch");
  const switched = await freshPage();
  assert.match(switched, /@bob/);
  assert.doesNotMatch(switched, /@alice/);
  assert.equal((switched.match(/<li><time>/g) ?? []).length, 3, "display stops preserve the history's rows");
  const past = await (await stops.preview("resume", { stop_id: (await stops.stopIds())[0]! })).text();
  const words = block("display-stops.md", "管理後台的預覽");
  wantLines(past, [words[5]!, words[22]!.replace("{username}", "alice")]);
  notOnPage(past, words[21]!.replace("{username}", "alice"), words[23]!);
  wantLines(past, [words[33]!.replace("{username}", "alice")]);
  assert.equal((await resume()).status, 200);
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
  const ambiguous = await stops.stop(documentFields(CARD_B));
  assert.equal(ambiguous.status, 409, "the operator must disambiguate the two cards");
  assert.deepEqual([...(await ambiguous.text()).matchAll(/name="ordinal" value="(\d+)"/g)].map(m => m[1]), ["2", "3"]);
  const chosen = stops.confirmationOf(await (await stops.preview("stop", documentFields(CARD_B, { ordinal: "3" }))).text());
  const edited = await (await stops.post("stop", { ...chosen, edit: "yes" })).text();
  assert.deepEqual([...edited.matchAll(/<input[^>]*name="ordinal"[^>]*>/g)].map(([tag]) => /value="(\d+)"/.exec(tag)![1] + (/ checked/.test(tag) ? " checked" : "")), ["2", "3 checked"], "修改 keeps the card chosen");
  assert.equal((await stops.stop(documentFields(CARD_B, { ordinal: "3" }))).status, 200);
  assert.match(await admin(), /第 3 張島民證明/);
  assert.deepEqual(await usage(), [usingB, usingNewAccount]);
  assert.equal((await resume()).status, 200);
});

test("the workspace matches only one historical proof and rejects a newly ambiguous selection", async (t) => {
  const worker = await startWorker();
  t.after(() => worker.close());
  await worker.setVerifier("stand-in");
  await freshProofLog(worker);
  const root = await publishG3(worker);
  await mustSubmit(worker, await sub(worker, cardStarting(CARD_A), root, "threads:alice"), "threads first");
  const time = tw("2026-11-21", "00:00:00");
  await worker.setClock(time);
  const key = await signingKey("review-owner-setting");
  await worker.setAccessCerts(certsOf(key));
  const origin = `https://${ADMIN.host}`;
  const headers = { "Cf-Access-Jwt-Assertion": await accessJwt(key, maintainerClaims(time)), Origin: origin };
  const { preview, confirm, change } = workspace(worker, origin, headers);
  const one = (only: string) => ({ username: "@alice", choice: "only", only });
  const link = "https://iamreal.tw/p/" + CARD_A + "?v=a123";
  const status = await preview(one(link));
  assert.equal(status.status, 200);
  const { version, selected } = await status.json() as { version: string; selected: string };
  assert.equal(selected, CARD_A);
  for (const bad of ["", "http://iamreal.tw/p/" + CARD_A, "https://example.com/p/" + CARD_A, "https://alice@iamreal.tw/p/" + CARD_A, link.repeat(20)]) {
    assert.equal((await preview(one(bad))).status, 400);
  }
  assert.equal((await preview({ ...one(link), choice: "none" })).status, 400);
  assert.equal((await preview(one(CARD_B))).status, 404);
  assert.equal((await confirm(one(CARD_A), version)).status, 200);
  const old = await preview({ username: "alice", choice: "clear" });
  const clear = await old.json() as { version: string };
  assert.equal((await change({ username: "alice", choice: "none" })).status, 200);
  assert.equal((await confirm({ username: "alice", choice: "clear" }, clear.version)).status, 409);
  const checked = await (await preview(one("https://test.iamreal.tw/p/" + CARD_A))).json() as { version: string };
  await mustSubmit(worker, await sub(worker, cardStarting(CARD_A), root, "threads:alice"), "threads first");
  assert.equal((await confirm(one(CARD_A), checked.version)).status, 404);
  const ambiguous = await preview(one(CARD_A));
  assert.equal(ambiguous.status, 404);
  assert.deepEqual(await ambiguous.json(), {
    error: "not_unique", source: "manual",
    before: { username: "alice", setting: { date: "2026-11-21", only: null }, visible: [] },
  });
  for (const path of ["set", "clear"]) {
    const removed = await worker.fetch(origin + "/admin/display-stops/" + path, { method: "POST", headers, body: new URLSearchParams(one(CARD_A)) });
    assert.equal(removed.status, 404);
  }
  const page = await (await worker.fetch(origin + "/admin/display-stops", { headers })).text();
  assert.doesNotMatch(page, /owner-settings|note_date|name="only"/);
  assert.match(page, /href="\/admin\/redactions"/);
  assert.match(page, /action="\/admin\/display-stops\/stop"/);
  const file = new TextDecoder().decode((await worker.files("account-owner-settings.jsonl"))[0]!.bytes);
  assert.equal(JSON.parse(file).only, null);
});

test("a maintainer can set and clear display for an entire Threads account", async (t) => {
  const worker = await startWorker({ visitorCache: true });
  t.after(() => worker.close());
  await worker.setVerifier("stand-in");
  await freshProofLog(worker);
  const root = await publishG3(worker);
  const a = cardStarting(CARD_A);
  const b = cardStarting(CARD_B);
  await mustSubmit(worker, await sub(worker, a, root, "threads:alice"), "threads first");
  const time = tw("2026-11-21", "00:00:00");
  await worker.setClock(time);
  await worker.proofLog.runAlarm();
  const inputs = async () => (await worker.files()).filter(({ key }) => key.startsWith("proof-log/") || key.startsWith("summary/") || key.startsWith("crl/")).map(({ key, bytes }) => [key, bytes]);
  const original = await inputs();
  assert.ok(original.some(([key]) => key === "summary/latest.jsonl"));
  const key = await signingKey("account-owner-settings");
  await worker.setAccessCerts(certsOf(key));
  const origin = `https://${ADMIN.host}`;
  const jwt = await accessJwt(key, maintainerClaims(time));
  const admin = async () => (await worker.fetch(`${origin}/admin/display-stops`, { headers: { "Cf-Access-Jwt-Assertion": jwt } })).text();
  const actions = workspace(worker, origin, { "Cf-Access-Jwt-Assertion": jwt, Origin: origin });
  const set = (only: string, extra: Record<string, string> = {}) => actions.change({
    ...displayFields(only), ...extra,
  });
  const get = async (path: string) => (await worker.fetch(path)).text();
  const advance = (seconds: number) => worker.setClock(new Date(time.getTime() + seconds * 1000));
  const readAccounts = async (query = "") => {
    const response = await worker.fetch(`${origin}/admin/accounts/data${query}`, { headers: { "Cf-Access-Jwt-Assertion": jwt, Origin: origin } });
    assert.equal(response.status, 200);
    return response.json();
  };
  const details = () => readAccounts("?username=%40Alice");
  assert.deepEqual(await readAccounts(), []);
  assert.deepEqual(await details(), { username: "alice", setting: null, visible: [CARD_A] });
  const lookup = "/threads/@alice";
  const display = (body: object) => worker.fetch("/api/v1/account-display", { method: "POST", body: JSON.stringify(body) });
  assert.equal((await display({ account: "alice", short_id: CARD_A })).status, 400);
  assert.equal((await display({ account: "@Alice" })).status, 400);
  assert.deepEqual(await (await display({ account: "alice" })).json(), { selection: null });
  const words = "account-owner-settings.md";
  const lookupCopy = block(words, "查詢頁").map((line) => line.replace("2026-11-20", "2026-11-21"));
  const before = await get(lookup);
  assert.ok(before.includes(`/p/${CARD_A}`));
  wantOwnerSettingsEntry(before, "alice", false);
  assert.doesNotMatch(await admin(), /套用回覆|name="reply_text"/);
  assert.equal((await set("", { reply_username: "bob" })).status, 400);
  assert.equal((await set("", { note_date: "2026-02-31" })).status, 400);
  assert.equal((await worker.fetch("/__test/display-stops/fail-writes", { method: "PUT", body: "before" })).status, 204);
  assert.equal((await set("")).status, 503);
  assert.equal((await worker.fetch("/__test/display-stops/fail-writes", { method: "PUT", body: "none" })).status, 204);
  assert.equal((await set("")).status, 200);
  assert.deepEqual(await inputs(), original);
  assert.equal(await get(lookup), before, "a cached visitor page expires at the existing TTL");
  await advance(60);
  await mustSubmit(worker, await sub(worker, b, root, "threads:alice"), "threads first");
  assert.deepEqual(await (await display({ account: "alice" })).json(), { selection: "none" });
  const setting = { only: null, date: "2026-11-21" };
  assert.deepEqual(await readAccounts(), [{ username: "alice", source: "manual", ...setting }]);
  assert.deepEqual(await details(), { username: "alice", setting, visible: [] });
  const hidden = await get(lookup);
  assert.doesNotMatch(hidden, /1601|\/post\//);
  wantLines(hidden, [lookupCopy[0]!, lookupCopy[2]!]);
  wantOwnerSettingsEntry(hidden, "alice", true);
  assert.ok(!hidden.includes(`/p/${CARD_A}`));
  assert.ok(!hidden.includes(`/p/${CARD_B}`));
  const card = await get(`/p/${CARD_A}`);
  assert.doesNotMatch(card, /@alice/);
  const hiddenCardCopy = block(words, "島民證明頁").map((line) => line.replace("{N}", "1"));
  wantLines(card, hiddenCardCopy);
  assert.doesNotMatch(card, /owner-settings-link|owner-account-|\/threads\/@alice\/settings/);
  const hiddenSettings = await get("/threads/@alice/settings");
  assert.doesNotMatch(hiddenSettings, /value="only" disabled/);
  assert.equal(element(hiddenSettings, "input", "data-owner-link").attributes.get("type"), "text");
  assert.equal(elements(hiddenSettings, "input", 'name="scope"', 'value="clear"').length, 1);
  const choices = block(words, "準備 Threads 私訊");
  const messages = block(words, "準備 Threads 私訊", 1);
  const [emptyLabel] = block(words, "準備 Threads 私訊", 2);
  wantLines(hiddenSettings, [lookupCopy[2]!, ...choices.slice(2, 5), emptyLabel!, choices[10]!, ...messages]);
  const fallback = elements(element(hiddenSettings, "div", "data-owner-fallback").inner, "blockquote", 'class="settings-message"');
  assert.deepEqual(fallback.map((b) => b.inner), messages);
  assert.deepEqual(fallback.map((b) => ["data-owner-deny", "data-owner-clear"].filter((a) => b.attributes.has(a))), [["data-owner-deny"], [], ["data-owner-clear"]]);
  assert.doesNotMatch(hiddenSettings, new RegExp(`${CARD_A}|${CARD_B}|class="proof-card`));
  assert.ok(card.includes(`<h1 class="title">${hiddenCardCopy[1]!}</h1>`));
  wantLines(/<ol class="log">[\s\S]*?<\/ol>/.exec(card)![0], [hiddenCardCopy[2]!]);
  assert.equal((await worker.fetch(`/p/${CARD_A}/card.png`, { redirect: "manual" })).status, 404);
  assert.equal((await worker.fetch(`/hang/${CARD_A}`, { redirect: "manual" })).headers.get("Location"), "/hang");
  await expectHidden(worker, "account_owner");

  const thirdShortId = "4M8T1RZ6WA";
  const c = cardStarting(thirdShortId);
  await mustSubmit(worker, await sub(worker, c, root, "threads:alice"), "threads first");
  await mustSubmit(worker, await sub(worker, c, root, "threads:bob"), "threads switch");
  const switched = await get(`/p/${thirdShortId}`);
  assert.match(switched, /@bob/);
  assert.doesNotMatch(switched, /@alice/);
  wantLines(/<ol class="log">[\s\S]*?<\/ol>/.exec(switched)![0], [hiddenCardCopy[2]!]);
  const beforeMoreSettings = await inputs();

  const restore = { username: "alice", choice: "clear" };
  const firstSetting = await (await actions.preview(restore)).json() as { version: string };
  assert.equal((await set(CARD_A)).status, 200);
  assert.equal((await actions.confirm(restore, firstSetting.version)).status, 409);
  await advance(180);
  assert.deepEqual(await (await display({ account: "alice" })).json(), { selection: "only", visible_card: a });
  assert.deepEqual(await details(), { username: "alice", setting: { ...setting, only: CARD_A }, visible: [CARD_A] });
  const chosen = await get(lookup);
  assert.ok(chosen.includes(`/p/${CARD_A}`));
  assert.ok(!chosen.includes(`/p/${CARD_B}`));
  wantLines(chosen, [lookupCopy[1]!]);
  wantOwnerSettingsEntry(chosen, "alice", true);
  assert.match(await get(`/p/${CARD_A}`), /@alice/);
  assert.ok(!(await get(`/p/${CARD_A}`)).includes(block(words, "島民證明頁")[1]!));
  const clear = async () => {
    assert.equal((await actions.change(restore)).status, 200);
  };
  await clear();
  await advance(240);
  assert.ok((await get(lookup)).includes(`/p/${CARD_B}`));
  assert.equal((await officialStops(worker, origin, { "Cf-Access-Jwt-Assertion": jwt, Origin: origin }).stop(documentFields(CARD_B))).status, 200);
  assert.equal((await set(CARD_B)).status, 200);
  await advance(300);
  assert.deepEqual(await (await display({ account: "alice" })).json(), { selection: "only", visible_card: null });
  assert.deepEqual(await details(), { username: "alice", setting: { ...setting, only: CARD_B }, visible: [] });
  const blockedByDocument = await get(lookup);
  assert.ok(!blockedByDocument.includes(`/p/${CARD_B}`), "the owner's selection cannot override an official document");
  assert.ok(!blockedByDocument.includes(CARD_B), "the lookup must not print the suppressed card's short ID");
  const blockedSettings = await get("/threads/@alice/settings");
  assert.doesNotMatch(blockedSettings, new RegExp(`${CARD_A}|${CARD_B}|class="proof-card`));
  wantLines(blockedByDocument, [lookupCopy[1]!, lookupCopy[2]!]);
  await clear();
  await advance(360);
  const restored = await get(lookup);
  wantOwnerSettingsEntry(restored, "alice", false);
  notOnPage(restored, ...lookupCopy.slice(0, 2));
  assert.ok(restored.includes(`/p/${CARD_A}`));
  assert.ok(!restored.includes(`/p/${CARD_B}`), "restoring the account must leave an official stop in place");
  assert.deepEqual(await inputs(), beforeMoreSettings);
  const file = (await worker.files("display-stops.jsonl"))[0]!;
  assert.deepEqual(new TextDecoder().decode(file.bytes).trim().split("\n").map((line) => JSON.parse(line)),
    [["set", "account_owner"], ["set", "account_owner"], ["clear", "account_owner"], ["stop", "official_document"], ["set", "account_owner"], ["clear", "account_owner"]]
      .map(([action, category]) => ({ date: "2026-11-21", action, category })));
});

test("the documented owner settings download agrees with the lookup page", async (t) => {
  const worker = await startWorker();
  t.after(() => worker.close());
  await worker.setVerifier("stand-in");
  await freshProofLog(worker);
  const root = await publishG3(worker);
  const path = "account-owner-settings.jsonl";
  const decoder = new TextDecoder();
  const readSettings = async () => {
    const files = await worker.files(path);
    assert.deepEqual(files.map(({ key }) => key), [path]);
    assert.equal(files[0]!.contentType, "application/x-ndjson");
    assert.equal(files[0]!.cacheControl, "public, max-age=60, must-revalidate");
    return decoder.decode(files[0]!.bytes);
  };
  assert.equal(await readSettings(), "");

  const docs = readFileSync(new URL("../../docs/developers.md", import.meta.url), "utf-8");
  const example = /^function cardsToDisplay\([\s\S]+?^\}/m.exec(docs);
  assert.ok(example);
  const cardsToDisplay = new Function(`${example[0]}\nreturn cardsToDisplay;`)() as
    (summary: string, settings: string, platform: string, username: string) => { scoped_id: string }[];
  const compareLookup = async (expected: readonly string[]) => {
    const summary = decoder.decode((await worker.files("summary/latest.jsonl"))[0]!.bytes);
    const ids = cardsToDisplay(summary, await readSettings(), "threads", "alice").map(({ scoped_id }) => scoped_id);
    const lookup = await (await worker.fetch("/threads/@alice")).text();
    const links = new Set(Array.from(lookup.matchAll(/href="\/p\/([A-Z0-9]{10})"/g), (match) => match[1]));
    assert.deepEqual(ids.sort(), [...expected].sort());
    assert.deepEqual([...links].sort(), expected.map((id) => id.slice(0, 10)).sort());
  };

  const a = cardStarting(CARD_A);
  const b = cardStarting(CARD_B);
  await mustSubmit(worker, await sub(worker, a, root, "threads:bob"), "threads first");
  await mustSubmit(worker, await sub(worker, a, root, "threads:alice"), "threads switch");
  let time = tw("2026-11-21", "00:00:00");
  await worker.setClock(time);
  await worker.proofLog.runAlarm();
  const key = await signingKey("published-owner-settings");
  await worker.setAccessCerts(certsOf(key));
  const origin = `https://${ADMIN.host}`;
  const auth = async () => ({ "Cf-Access-Jwt-Assertion": await accessJwt(key, maintainerClaims(time)), Origin: origin });
  const verificationFiles = async () => (await worker.files()).filter(({ key }) => /^(proof-log|summary|crl)\//.test(key))
    .map(({ key, bytes }) => [key, bytes]);
  const change = async (fields: Record<string, string>) => {
    const before = await verificationFiles();
    const response = await workspace(worker, origin, await auth()).change(fields);
    assert.equal(response.status, 200, await response.text());
    assert.deepEqual(await verificationFiles(), before);
  };
  const set = (only: string, username?: string) => change(displayFields(only, username));
  const row = (only: string | null, date = "2026-11-21", username = "alice") =>
    JSON.stringify({ platform: "threads", username, only, date }) + "\n";
  await compareLookup([a]);
  await set("");
  assert.equal(await readSettings(), row(null));
  await compareLookup([]);
  await set(CARD_A);
  assert.equal(await readSettings(), row(a));
  await compareLookup([a]);

  await mustSubmit(worker, await sub(worker, b, root, "threads:alice"), "threads first");
  time = tw("2026-11-22", "00:00:00");
  await worker.setClock(time);
  await worker.proofLog.runAlarm();
  const summary = decoder.decode((await worker.files("summary/latest.jsonl"))[0]!.bytes);
  // The owner selected only a. Both cards retain their own counts in the next publication.
  assert.deepEqual(summary.trimEnd().split("\n").map(line => {
    const card = JSON.parse(line);
    return [card.scoped_id, card.switch_count.threads];
  }), [[a, 1], [b, 0]]);
  assert.equal(await readSettings(), row(a));
  await compareLookup([a]);
  await change({ username: "alice", choice: "clear" });
  assert.equal(await readSettings(), "");
  await compareLookup([a, b]);

  const beforeStop = await verificationFiles();
  const stop = await officialStops(worker, origin, await auth()).stop(documentFields(CARD_A));
  assert.equal(stop.status, 200);
  assert.deepEqual(await verificationFiles(), beforeStop);
  assert.equal(await readSettings(), "");

  await set("", "bob");
  await set("");
  const beforeFailure = row(null, "2026-11-22");
  const bob = row(null, "2026-11-22", "bob");
  assert.equal(await readSettings(), beforeFailure + bob);
  await worker.deleteFile(path);
  await worker.runSchedule();
  assert.equal(await readSettings(), beforeFailure + bob);

  const fail = (fault: string) => worker.fetch("/__test/display-stops/fail-writes", { method: "PUT", body: fault });
  assert.equal((await fail("owner-settings")).status, 204);
  await change({ username: "alice", choice: "clear" });
  const list = await worker.fetch(`${origin}/admin/accounts/data`, { headers: await auth() });
  assert.deepEqual(await list.json(), [{ username: "bob", only: null, date: "2026-11-22", source: "manual" }]);
  assert.equal(await readSettings(), beforeFailure + bob);
  assert.equal((await fail("none")).status, 204);
  const deadline = Date.now() + 12_000;
  let published = await readSettings();
  while (published !== bob && Date.now() < deadline) {
    await pause(100);
    published = await readSettings();
  }
  assert.equal(published, bob, "the scheduled retry publishes the latest settings");
});

test("an owner can move the selection to a replacement card, and withdrawal does not clear a selection", async (t) => {
  const worker = await startWorker();
  t.after(() => worker.close());
  await worker.setVerifier("stand-in");
  await freshProofLog(worker);
  const root = await publishG3(worker);
  const a = cardStarting(CARD_A);
  const b = cardStarting(CARD_B);
  await mustSubmit(worker, await sub(worker, a, root, "threads:alice"), "threads first");
  const time = tw("2026-11-21", "00:00:00");
  await worker.setClock(time);
  const key = await signingKey("account-owner-card-replacement");
  await worker.setAccessCerts(certsOf(key));
  const origin = `https://${ADMIN.host}`;
  const jwt = await accessJwt(key, maintainerClaims(time));
  const headers = { "Cf-Access-Jwt-Assertion": jwt, Origin: origin };
  const get = async (path: string, auth = false) => (await worker.fetch(auth ? `${origin}${path}` : path, auth ? { headers } : {})).text();
  const set = async (only: string) => {
    const response = await workspace(worker, origin, headers).change({ username: "alice", choice: "only", only });
    assert.equal(response.status, 200);
    return await response.json() as { hidden: string[]; shown: string[]; selectedAbsent: boolean; after: string[] };
  };
  const words = "account-owner-settings.md";
  const adminCount = async (n: number) => wantLines(await get("/admin/", true), block(words, "管理總覽").slice(0, 2).map((line) => line.replace("{N}", String(n))));
  const hidden = block(words, "島民證明頁")[1]!;
  await set(CARD_A);
  await adminCount(0);
  await mustSubmit(worker, await sub(worker, b, root, "threads:alice"), "threads first");
  wantLines(await get(`/p/${CARD_B}`), [hidden]);
  assert.match(await get(`/p/${CARD_A}`), /@alice/);
  await adminCount(1);

  const swap = await set(CARD_B);
  assert.deepEqual(swap.hidden, [CARD_A]);
  assert.deepEqual(swap.shown, [CARD_B]);
  wantLines(await get(`/p/${CARD_A}`), [hidden]);
  assert.match(await get(`/p/${CARD_B}`), /@alice/);
  await adminCount(1);

  await set(CARD_A);
  await mustSubmit(worker, await sub(worker, a, root), "threads withdraw");
  const account = await get("/threads/@alice");
  const lookupCopy = block(words, "查詢頁");
  wantLines(account, [lookupCopy[1]!.replace("2026-11-20", "2026-11-21"), lookupCopy[2]!]);
  assert.match(await get("/admin/accounts/data", true), /"source":"manual"/);
  await set(CARD_B);
  const withdrawn = await set(CARD_A);
  assert.equal(withdrawn.selectedAbsent, true);
  assert.deepEqual(withdrawn.after, []);
  assert.ok(!account.includes(`/p/${CARD_B}`));
  wantLines(await get(`/p/${CARD_B}`), [hidden]);
  await adminCount(1);
});

test("fixed-format replies are private, ordered and idempotent even after display resumes", async (t) => {
  const worker = await startWorker();
  t.after(() => worker.close());
  await worker.setVerifier("stand-in");
  await freshProofLog(worker);
  const root = await publishG3(worker);
  const card = cardStarting(CARD_A);
  await mustSubmit(worker, await sub(worker, card, root, "threads:alice"), "threads first");
  const now = tw("2026-11-21", "12:00:00");
  await worker.setClock(now);
  const key = await signingKey("account-owner-replies");
  await worker.setAccessCerts(certsOf(key));
  const origin = `https://${ADMIN.host}`;
  const jwt = await accessJwt(key, maintainerClaims(now));
  const headers = { "Cf-Access-Jwt-Assertion": jwt, Origin: origin };
  const reply = (id: string, text: string, time: string) => worker.fetch(`${origin}/admin/display-stops/reply`, {
    method: "POST", redirect: "manual", headers,
    body: new URLSearchParams({ reply_id: id, reply_username: "alice", reply_text: text, reply_time: time, verified_reply: "yes" }),
  });
  const deny = "不同意任何島民證明";
  const choose = `只同意 ${CARD_A}`;
  const restore = block("account-owner-settings.md", "準備 Threads 私訊", 1)[2]!;
  const snapshot = async () => new TextDecoder().decode((await worker.files("account-owner-settings.jsonl"))[0]!.bytes);
  const row = (only: string | null) => JSON.stringify({
    platform: "threads", username: "alice", only, date: "2026-11-21",
  }) + "\n";
  const first = "2026-11-21T00:00:00Z";
  const second = "2026-11-21T01:00:00Z";
  const third = "2026-11-21T02:00:00Z";
  const refused = await reply("1701", `${deny}。\n`, first);
  assert.equal(refused.status, 400);
  wantLines(await refused.text(), [block("display-stops.md", "管理後台的回覆錯誤")[0]!]);
  assert.equal((await reply("1701", `只同意島民編號 ${CARD_A}`, first)).status, 400);
  assert.equal((await reply("1701", `　\n${deny} \n　`, first)).status, 303);
  assert.equal(await snapshot(), row(null));
  const admin = async () => (await worker.fetch(`${origin}/admin/accounts/data`, { headers })).text();
  const lookup = async () => (await worker.fetch("/threads/@alice")).text();
  assert.match(await admin(), /"source":"reply"/);
  assert.doesNotMatch(await admin(), /1701|2026-11-21T00:00:00Z/);
  const publicText = await lookup();
  assert.doesNotMatch(publicText, /1701|\/post\/|2026-11-21T00:00:00Z/);
  assert.ok(!publicText.includes(`/p/${CARD_A}`));
  assert.equal((await reply("1702", choose.replace(" ", "\t"), second)).status, 400);
  assert.equal((await reply("1702", choose.replace(" ", " 　 "), second)).status, 303);
  const migrated = await worker.fetch("/__test/display-stops/legacy-date", { method: "POST" });
  assert.equal(await migrated.json(), true, "only the legacy note date is removed");
  assert.equal(await snapshot(), row(card));
  const twice = await reply("1706", deny, first);
  assert.equal(twice.status, 409);
  wantLines(await twice.text(), [block("display-stops.md", "管理後台的回覆錯誤")[2]!]);
  assert.ok((await lookup()).includes(`/p/${CARD_A}`));
  assert.equal((await reply("1703", ` ${restore}　\n`, third)).status, 303);
  assert.doesNotMatch(await admin(), /1701|1702|1703/);
  assert.equal((await reply("1701", deny, first)).status, 409);
  assert.equal((await reply("1703", restore, third)).status, 409);
  assert.equal((await reply("1704", deny, "2026-11-20T23:00:00Z")).status, 409);
  assert.equal((await reply("1705", deny, "2026-11-19T23:00:00Z")).status, 409);
  assert.equal((await reply("1707", deny, third)).status, 409);
  assert.equal(await snapshot(), "");
  assert.ok((await lookup()).includes(`/p/${CARD_A}`));
  const file = (await worker.files("display-stops.jsonl"))[0]!;
  assert.deepEqual(new TextDecoder().decode(file.bytes).trim().split("\n").map((line) => JSON.parse(line)),
    ["set", "set", "clear"].map((action) => ({ date: "2026-11-21", action, category: "account_owner" })));
});

test("the account workspace rechecks the declarations before writing and separates publication from saving", async t => {
  const worker = await startWorker();
  t.after(() => worker.close());
  await worker.setVerifier("stand-in");
  await freshProofLog(worker);
  const root = await publishG3(worker);
  const key = await signingKey("account-workspace");
  await worker.setAccessCerts(certsOf(key));
  const origin = `https://${ADMIN.host}`;
  const headers = { Origin: origin, "Cf-Access-Jwt-Assertion": await accessJwt(key, maintainerClaims(START)) };
  const post = (fields: Record<string, string>) => worker.fetch(origin + "/admin/accounts/data", {
    method: "POST", headers, body: new URLSearchParams({ username: "@alice", choice: "none", phase: "preview", ...fields }),
  });
  const current = await post({});
  assert.equal(current.status, 200);
  const preview = await current.json() as { version: string; before: { visible: string[] }; after: string[] };
  assert.deepEqual(preview.before.visible, []);
  assert.deepEqual(preview.after, []);
  const apply = { phase: "apply", version: preview.version, verified_reply: "yes" };
  assert.equal((await post({ ...apply, verified_reply: "" })).status, 400);
  assert.equal((await post({ ...apply, choice: "clear" })).status, 409);
  assert.equal((await post({ ...apply, note_date: "2026-11-20" })).status, 400);
  await mustSubmit(worker, await sub(worker, cardStarting(CARD_A), root, "threads:alice"), "threads first");
  await worker.overloadProofLog(true);
  assert.equal((await post(apply)).status, 500, "a failed read cannot be treated as zero");
  await worker.overloadProofLog(false);
  const stale = await post(apply);
  assert.equal(stale.status, 409);
  const fresh = await stale.json() as { version: string; hidden: string[] };
  assert.deepEqual(fresh.hidden, [CARD_A]);
  assert.notEqual(fresh.version, apply.version);
  const fault = (body: string) => worker.fetch("/__test/display-stops/fail-writes", { method: "PUT", body });
  await fault("before");
  const checked = { ...apply, version: fresh.version };
  assert.equal((await post(checked)).status, 503);
  await fault("owner-settings");
  const saved = await post(checked);
  assert.equal(saved.status, 200);
  const receipt = await saved.json() as { pending: boolean; saved: string; url: string };
  assert.equal(receipt.pending, true);
  assert.ok(receipt.saved);
  assert.equal(receipt.url, "https://test.iamreal.tw/threads/@alice");
  assert.equal((await post(checked)).status, 409);
  assert.doesNotMatch(await (await worker.fetch("/p/" + CARD_A)).text(), /@alice/);
  await fault("none");
  const restore = await (await post({ choice: "clear" })).json() as { version: string; shown: string[] };
  assert.deepEqual(restore.shown, [CARD_A]);
  const restored = await post({ ...apply, version: restore.version, choice: "clear" });
  assert.equal(restored.status, 200);
  assert.equal((await restored.json() as { pending: boolean }).pending, false);
  assert.match(await (await worker.fetch("/threads/@alice")).text(), new RegExp("/p/" + CARD_A));
  assert.match(await (await worker.fetch("/p/" + CARD_A)).text(), /@alice/);
  const file = async (name: string) => new TextDecoder().decode((await worker.files()).find(f => f.key === name)!.bytes);
  assert.equal(await file("account-owner-settings.jsonl"), "");
  assert.deepEqual((await file("display-stops.jsonl")).trim().split("\n").map(l => JSON.parse(l).action), ["set", "clear"]);
  const version = async (choice: string) => (await (await post({ choice })).json() as { version: string }).version;
  const first = await version("none");
  const responses = await Promise.all([post({ ...apply, version: first }), post({ ...apply, version: first })]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
  const old = await version("clear");
  const order = await officialStops(worker, origin, headers).stop(documentFields(CARD_A));
  assert.equal(order.status, 200);
  const changed = await post({ ...apply, choice: "clear", version: old });
  assert.equal(changed.status, 409);
  const limited = await changed.json() as { version: string; limited: string[]; after: string[] };
  assert.deepEqual(limited.limited, [CARD_A]);
  assert.deepEqual(limited.after, []);
  assert.equal((await post({ ...apply, choice: "clear", version: limited.version })).status, 200);
  assert.doesNotMatch(await (await worker.fetch("/threads/@alice")).text(), new RegExp("/p/" + CARD_A));
});

test("公文處置 previews one declaration and the public line, keeps what was typed, and confirms only an unchanged preview", async (t) => {
  const worker = await startWorker();
  t.after(() => worker.close());
  await worker.setVerifier("stand-in");
  await freshProofLog(worker);
  const root = await publishG3(worker);
  const a = cardStarting(CARD_A);
  await mustSubmit(worker, await sub(worker, a, root, "threads:alice"), "threads first");
  const time = tw("2026-11-21", "23:59:00");
  await worker.setClock(time);
  const key = await signingKey("official-requests");
  await worker.setAccessCerts(certsOf(key));
  const origin = `https://${ADMIN.host}`;
  const headers = { "Cf-Access-Jwt-Assertion": await accessJwt(key, maintainerClaims(time)), Origin: origin };
  const stops = officialStops(worker, origin, headers);
  const owner = workspace(worker, origin, headers);
  const problems = block("display-stops.md", "管理後台的錯誤");
  const [stopTitle, resumeTitle, , shortIdName, declaresNow, , openProof, openLookup, basis, categoryName, documentName, impact, before, after, shownName, byOwner, byDocument,
    noLonger, , lookupNoLonger, evenIfOwner, , , , ownerStays, published, line, private_, tick, confirmStop, , editName, back] = block("display-stops.md", "管理後台的預覽");
  const done = block("display-stops.md", "管理後台的結果");
  const log = "https://test-data.iamreal.tw/display-stops.jsonl";
  const publicFile = async () => new TextDecoder().decode((await worker.files("display-stops.jsonl"))[0]?.bytes ?? new Uint8Array());

  // The form keeps what was typed when it is turned away; a link of the site gives only its short ID.
  const unknown = await stops.preview("stop", documentFields("https://test.iamreal.tw/p/" + CARD_B, { username: "@Alice" }));
  assert.equal(unknown.status, 404);
  const unknownPage = await unknown.text();
  wantLines(unknownPage, [problems[1]!]);
  assert.match(unknownPage, new RegExp(`value="https://test.iamreal.tw/p/${CARD_B}"`));
  assert.match(unknownPage, /value="測字第001號"/);
  const bad = await stops.preview("stop", documentFields(CARD_A, { username: "alice!" }));
  assert.equal(bad.status, 400);
  wantLines(await bad.text(), [problems[0]!]);

  const link = "https://iamreal.tw/p/" + CARD_A + "?v=a1";
  const shown = await stops.preview("stop", documentFields(link, { username: "@Alice", authority: "「測試&機關」" }));
  assert.equal(shown.status, 200);
  const page = await shown.text();
  wantLines(page, [stopTitle!, shortIdName!, CARD_A, "第 1 張島民證明", "@alice", declaresNow!, openProof!, openLookup!, basis!, categoryName!, documentName!, "「測試&機關」", "測字第001號",
    impact!, before!, shownName!, after!, byDocument!, noLonger!.replace("{username}", "alice"), lookupNoLonger!,
    published!, line!.replace("{date}", "2026-11-21"), private_!, tick!, confirmStop!, editName!, back!]);
  assert.ok(page.includes("「測試&amp;機關」"), "the document's words are text");
  assert.ok(page.includes(`href="https://test.iamreal.tw/p/${CARD_A}"`) && page.includes('href="https://test.iamreal.tw/threads/@alice"'));
  notOnPage(page, resumeTitle!, evenIfOwner!);
  const confirmation = stops.confirmationOf(page);
  assert.equal(confirmation.proof, link);

  // 修改 goes back to the form as it was typed.
  const edit = await stops.post("stop", { ...confirmation, edit: "yes" });
  assert.equal(edit.status, 200);
  const editing = await edit.text();
  assert.match(editing, /value="@Alice"/);
  assert.ok(editing.includes(`value="${link.replace("&", "&amp;")}"`));

  // Not ticked: the preview again, nothing written.
  const unticked = await stops.post("stop", confirmation);
  assert.equal(unticked.status, 400);
  wantLines(await unticked.text(), [stopTitle!, problems[6]!]);
  assert.equal(await publicFile(), "");

  // The account owner's setting changes after the preview: the preview again, as it is now.
  assert.equal((await owner.change({ username: "alice", choice: "none" })).status, 200);
  const changed = await stops.post("stop", { ...confirmation, checked: "yes" });
  assert.equal(changed.status, 409);
  const fresh = await changed.text();
  wantLines(fresh, [problems[5]!, impact!, before!, byOwner!, after!, byDocument!, evenIfOwner!]);
  notOnPage(fresh, lookupNoLonger!);
  assert.equal(await publicFile(), '{"date":"2026-11-21","action":"set","category":"account_owner"}\n');

  // Midnight passes: the public line would have another date.
  await worker.setClock(new Date(time.getTime() + 60_000));
  const late = await stops.post("stop", { ...stops.confirmationOf(fresh), checked: "yes" });
  assert.equal(late.status, 409);
  const latePage = await late.text();
  wantLines(latePage, [line!.replace("{date}", "2026-11-22")]);
  const made = await stops.post("stop", { ...stops.confirmationOf(latePage), checked: "yes" });
  assert.equal(made.status, 200);
  wantLines(await made.text(), [done[0]!, shortIdName!, done[2]!, done[3]!.replace("{date}", "2026-11-22"), done[4]!, done[5]!, done[6]!, done[7]!]);
  assert.ok((await (await stops.preview("stop", documentFields(CARD_A))).text()).includes(problems[3]!));
  assert.match(await publicFile(), /\{"date":"2026-11-22","action":"stop","category":"official_document"\}\n$/);

  // Lifting it: still hidden by the owner's setting, which it leaves as it is.
  const list = await (await worker.fetch(`${origin}/admin/display-stops`, { headers })).text();
  wantLines(list, [block("display-stops.md", "管理後台")[8]!, `第 1 張島民證明 · @alice · 2026-11-22`, "機關 「測試&機關」 · 文號 測字第001號"]);
  assert.ok(list.includes(`href="${log}"`));
  const [stopId] = await stops.stopIds();
  const lift = await stops.preview("resume", { stop_id: stopId! });
  assert.equal(lift.status, 200);
  const liftPage = await lift.text();
  wantLines(liftPage, [resumeTitle!, impact!, before!, byDocument!, after!, byOwner!, ownerStays!, line!.replace("{date}", "2026-11-22").replace("停止顯示", "恢復顯示"), tick!, back!]);
  notOnPage(liftPage, editName!);
  assert.equal((await stops.post("resume", { ...stops.confirmationOf(liftPage), checked: "yes" })).status, 200);
  const again = await stops.post("resume", { ...stops.confirmationOf(liftPage), checked: "yes" });
  assert.equal(again.status, 404);
  wantLines(await again.text(), [problems[4]!]);
  wantLines(await (await worker.fetch(`${origin}/admin/display-stops`, { headers })).text(), [block("display-stops.md", "管理後台")[10]!]);
  assert.equal(new TextDecoder().decode((await worker.files("account-owner-settings.jsonl"))[0]!.bytes).includes('"username":"alice"'), true, "the owner's setting stays");
});
