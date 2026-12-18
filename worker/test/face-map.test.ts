import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import vector from "../../spec/vectors/face-map.json" with { type: "json" };
import { REVIEW_TERMS_SHA256 } from "../src/studio-listing.ts";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "./access.ts";
import { displayFields, workspace } from "./account-workspace.ts";
import { redactionForms } from "./redaction-forms.ts";
import { darkPicture } from "./face-pictures.ts";
import { startWorker, type TestWorker } from "./harness.ts";
import { CARD_A, CARD_B, cardStarting } from "./pages.ts";
import { TEST_SCOPE, freshProofLog, mustSubmit, publishG3, sub, tw } from "./records.ts";

const key = "face-map.jsonl";
const read = async (worker: TestWorker, path = key) => {
  const [file] = await worker.files(path);
  assert.ok(file, path);
  return new TextDecoder().decode(file.bytes);
};
async function publish(worker: TestWorker, date: string, time = "00:00:05") {
  await worker.setClock(tw(date, time));
  await worker.proofLog.runAlarm();
}

async function setup(t: TestContext) {
  const worker = await startWorker({ publishFaceMap: "test" });
  t.after(() => worker.close());
  await worker.setVerifier("stand-in");
  await freshProofLog(worker);
  const root = await publishG3(worker);
  return { worker, root };
}

test("one latest map after the summary attempt, even if the summary fails", async t => {
  const { worker, root } = await setup(t);
  const a = cardStarting(CARD_A);
  await mustSubmit(worker, await sub(worker, a, root, "threads:alice"), "threads first");
  await worker.proofLog.setBucketFault({ key: "summary/latest.jsonl", how: "put fails" });
  await publish(worker, "2026-11-21");
  assert.deepEqual(await worker.files("summary/latest.jsonl"), []);
  assert.equal(await read(worker), `{"as_of":"2026-11-20T16:00:05.000Z"}\n{"scoped_id":"${a}","face":null}\n`);
  const [file] = await worker.files(key);
  assert.equal(file!.cacheControl, "public, max-age=60, must-revalidate");
  assert.equal(file!.contentType, "application/x-ndjson");
  await worker.proofLog.setBucketFault(null);
  await publish(worker, "2026-11-21", "00:01:10");
  assert.deepEqual(await worker.files("face-map"), [file]);
});

test("publication needs approval for this environment", async t => {
  for (const options of [{}, { publishFaceMap: "production" as const }]) {
    const worker = await startWorker(options);
    t.after(() => worker.close());
    await freshProofLog(worker);
    await worker.fetch("/api/v1/fingerprint");
    await publish(worker, "2026-11-21");
    assert.equal(await read(worker, "summary/latest.jsonl"), "");
    assert.deepEqual(await worker.files(key), []);
  }
});

test("a failed replacement keeps the old file and retries from current state, even after restart", async t => {
  const { worker, root } = await setup(t);
  const a = cardStarting(CARD_A);
  await mustSubmit(worker, await sub(worker, a, root, "threads:alice"), "threads first");
  await publish(worker, "2026-11-21");
  const old = await read(worker);
  const oldTag = (await worker.files(key))[0]!.etag;
  assert.ok(oldTag);
  await worker.proofLog.setBucketFault({ key, how: "put fails" });
  await publish(worker, "2026-11-22");
  assert.equal(await read(worker), old);
  assert.equal((await read(worker, "proof-log/fingerprints.jsonl")).trim().split("\n").length, 2);
  const summary = await read(worker, "summary/latest.jsonl");
  await worker.proofLog.restart();
  await publish(worker, "2026-11-22", "00:00:35");
  assert.equal(await read(worker), old);
  await mustSubmit(worker, await sub(worker, a, root), "threads withdraw");
  await publish(worker, "2026-11-22", "00:01:05");
  assert.equal(await read(worker), '{"as_of":"2026-11-21T16:01:05.000Z"}\n');
  assert.notEqual((await worker.files(key))[0]!.etag, oldTag);
  assert.equal(await read(worker, "summary/latest.jsonl"), summary);
  assert.equal((await worker.fetch("/threads/@alice").then(r => r.text())).includes("/p/" + CARD_A), false);
});

async function pageFaces(worker: TestWorker, short_id: string) {
  const page = await worker.fetch("/api/v1/card-page", { method: "POST", body: JSON.stringify({ short_id }) });
  assert.equal(page.status, 200);
  const { cards } = await page.json() as { cards: { account: string | null; face: { code: string } | null }[] };
  return cards.filter(card => card.account !== null).map(card => card.face?.code ?? null);
}

const entries = async (worker: TestWorker) => (await read(worker)).trimEnd().split("\n").slice(1).map(line => JSON.parse(line));

test("two @alice cards with the same short ID keep separate faces and follow the live page", async t => {
  const { worker, root } = await setup(t);
  const a = vector.cards[0]!.scoped_id;
  const b = vector.cards[1]!.scoped_id;
  const { face_permit } = await mustSubmit(worker, await sub(worker, a, root, "threads:alice"), "threads first");
  await mustSubmit(worker, await sub(worker, b, root, "threads:alice"), "threads first");
  await worker.faces.setCategory("animals", "動物", 1, []);
  for (const code of ["black-bear", "deer"]) {
    const fields = { code, name: code, credit: "島民證明", creditUrl: "", ink: "light", shade: true, licence: "repository", designer: "official" };
    assert.ok((await worker.faces.list(fields, ["animals"], await darkPicture())).listed);
  }
  const choose = async (face: string) => {
    const result = await worker.fetch("/api/v1/card-face", {
      method: "POST", body: JSON.stringify({ scope_string: TEST_SCOPE, scoped_id: a, face_permit, face }),
    });
    assert.equal(result.status, 200);
  };
  await choose("deer");
  await choose("black-bear");
  const display = exampleOn(worker);
  const compare = async (date: string, expected: (string | null)[]) => {
    await publish(worker, date);
    assert.deepEqual(await pageFaces(worker, CARD_A), expected);
    assert.deepEqual(await entries(worker), [a, b].map((scoped_id, i) => ({ scoped_id, face: expected[i] })));
    const last = (await read(worker, "proof-log/fingerprints.jsonl")).trim().split("\n").at(-1)!;
    assert.equal(JSON.parse(last).count, 2);
    const cards = await display();
    const { faces } = await worker.faces.now();
    assert.deepEqual(cards.map(link => link.picture?.url ?? null), expected.map(code => {
      const face = faces.find(f => f.code === code);
      return face ? `https://test.iamreal.tw/face-img/${face.sha256}.small.png` : null;
    }));
  };
  await compare("2026-11-21", ["black-bear", null]);
  assert.equal(await read(worker), vector.file);
  const summary = await read(worker, "summary/latest.jsonl");
  assert.equal(await worker.faces.setDefault("deer"), "done");
  assert.equal(await worker.faces.changeOffering("black-bear", "stop"), "done");
  await compare("2026-11-22", ["black-bear", "deer"]);
  assert.equal(await worker.faces.ban("black-bear"), "done");
  assert.equal((await display())[0]!.picture, undefined, "do not guess the fallback while the map is old");
  await compare("2026-11-23", ["deer", "deer"]);
  assert.equal(await worker.faces.unban("black-bear"), "done");
  await compare("2026-11-24", ["black-bear", "deer"]);
  assert.equal(await read(worker, "summary/latest.jsonl"), summary);
});

test("owner settings follow the current account, even when the settings file lags", async t => {
  const { worker, root } = await setup(t);
  const a = cardStarting(CARD_A);
  const b = cardStarting(CARD_B);
  for (const id of [a, b]) await mustSubmit(worker, await sub(worker, id, root, "threads:alice"), "threads first");
  const signing = await signingKey("map-settings");
  await worker.setAccessCerts(certsOf(signing));
  const origin = "https://" + ADMIN.host;
  const change = async (date: string, fields: Record<string, string>) => {
    const jwt = await accessJwt(signing, maintainerClaims(tw(date, "00:00:05")));
    const response = await workspace(worker, origin, { Origin: origin, "Cf-Access-Jwt-Assertion": jwt }).change(fields);
    assert.equal(response.status, 200, await response.text());
  };
  const check = async (date: string, ids: string[]) => {
    await publish(worker, date);
    assert.deepEqual(await entries(worker), ids.sort().map(scoped_id => ({ scoped_id, face: null })));
    for (const id of [a, b]) assert.deepEqual(await pageFaces(worker, id.slice(0, 10)), ids.includes(id) ? [null] : []);
  };
  await check("2026-11-21", [a, b]);
  await change("2026-11-21", displayFields(CARD_A));
  await check("2026-11-22", [a]);
  await mustSubmit(worker, await sub(worker, a, root, "threads:bob"), "threads switch");
  await check("2026-11-23", [a]);
  assert.equal((await worker.fetch("/__test/display-stops/fail-writes", { method: "PUT", body: "owner-settings" })).status, 204);
  await change("2026-11-23", displayFields("", "bob"));
  await check("2026-11-24", []);
  assert.ok(!(await read(worker, "account-owner-settings.jsonl")).includes("bob"));
  await change("2026-11-24", { username: "alice", choice: "clear" });
  await check("2026-11-25", [b]);

  // The values at the two ends match, but @alice could have been hidden at as_of.
  const previous = await read(worker);
  assert.equal((await worker.fetch("/__test/display-stops/read-version", { method: "POST" })).status, 204);
  await change("2026-11-25", displayFields(""));
  await change("2026-11-25", { username: "alice", choice: "clear" });
  await publish(worker, "2026-11-26");
  assert.equal(await read(worker), previous);
  await publish(worker, "2026-11-26", "00:01:05");
  assert.notEqual(await read(worker), previous);
  assert.deepEqual(await entries(worker), [{ scoped_id: b, face: null }]);
});

test("redacted cards are absent until restored", async t => {
  const { worker, root } = await setup(t);
  const scoped_id = cardStarting(CARD_A);
  const submission = await sub(worker, scoped_id, root, "threads:alice");
  const { seq } = await mustSubmit(worker, submission, "threads first");
  const signing = await signingKey("map-redaction");
  await worker.setAccessCerts(certsOf(signing));
  const forms = async (date: string) => redactionForms(worker,
    await accessJwt(signing, maintainerClaims(tw(date, "00:00:05"))), scoped_id, "alice");
  await publish(worker, "2026-11-21");
  await (await forms("2026-11-21")).redact();
  await publish(worker, "2026-11-22");
  assert.deepEqual(await entries(worker), []);
  assert.deepEqual(await pageFaces(worker, CARD_A), []);
  await (await forms("2026-11-22")).restore([{ seq, history: 1, salt: submission.accounts[0]!.salt }]);
  await publish(worker, "2026-11-23");
  assert.deepEqual(await entries(worker), [{ scoped_id, face: null }]);
  assert.deepEqual(await pageFaces(worker, CARD_A), [null]);
});

// Run the two published snippets, replacing only the browser's network and DOM.
function example() {
  const docs = readFileSync(new URL("../../docs/developers.md", import.meta.url), "utf8");
  const blocks = [...docs.matchAll(/^```js\n([\s\S]*?)^```/gm)].map(match => match[1]);
  const run = new Function("globalThis", "document", "fetch", "Image", "console", `return (async () => {\n${blocks.join("\n")}\n})()`);
  class Link {
    href = "";
    textContent = "";
    picture?: { url: string; credit: string };
    append(image: { src: string }, credit: string) { this.picture = { url: image.src, credit: credit.trim() }; }
  }
  const links: Link[] = [];
  const container = { append: (link: Link) => links.push(link), replaceChildren: () => { links.length = 0; } };
  const document = { getElementById: () => container, createElement: () => new Link() };
  return async (files: Record<string, string | undefined>, missingImage = false) => {
    const fetch = async (url: string) => {
      assert.equal(new URL(url).origin, "https://test-data.iamreal.tw");
      const body = files[new URL(url).pathname.slice(1)];
      return body === undefined ? new Response(null, { status: 503 }) : new Response(body);
    };
    class Image {
      onload?: () => void;
      url = "";
      set src(value: string) { this.url = value; if (!missingImage) this.onload?.(); }
      get src() { return this.url; }
    }
    await run({ document }, document, fetch, Image, { log() {} });
    return links;
  };
}

function exampleOn(worker: TestWorker) {
  const show = example();
  return async () => {
    const files: Record<string, string> = {};
    for (const path of [key, "summary/latest.jsonl", "account-owner-settings.jsonl", "faces/index.jsonl"]) files[path] = await read(worker, path);
    return show(files);
  };
}

test("the example replaces all four files, never restoring a hidden account or a withdrawn picture", async () => {
  const show = example();
  const [a, b] = vector.cards;
  const row = ({ scoped_id }: { scoped_id: string }) => JSON.stringify({
    scoped_id, accounts: { threads: [{ username: "alice", to: null }] }, last_card_proof: "2026-11-20", switch_count: { threads: 0 }, extra: true,
  });
  const face = { code: "black-bear", credit: "@alice", sha256: "a".repeat(64), licence: "face-terms", crop: "0-0-150", extra: true };
  const owner = (only: string | null) => JSON.stringify({ platform: "threads", username: "alice", only, extra: true });
  const settings = "account-owner-settings.jsonl";
  const list = "faces/index.jsonl";
  const files = {
    [key]: vector.file, [settings]: "", [list]: JSON.stringify(face), "summary/latest.jsonl": [row(a!), row(b!)].join("\n"),
  };
  const both = await show(files);
  assert.equal(both.length, 2);
  assert.equal(both[0]!.href, "https://test.iamreal.tw/p/7K2Q9FM4XD");
  assert.deepEqual(both[0]!.picture, { url: `https://test.iamreal.tw/face-img/${face.sha256}.small.0-0-150.png`, credit: "@alice" });
  assert.equal(both[1]!.picture, undefined, "explicit null");
  assert.equal((await show({ ...files, [settings]: owner(null) })).length, 0);
  const selected = await show({ ...files, [settings]: owner(b!.scoped_id) });
  assert.equal(selected.length, 1);
  assert.equal(selected[0]!.picture, undefined, "the selected card has no picture");
  const updated = vector.file.replaceAll('{"', '{"extra":true,"');
  assert.ok((await show({ ...files, [key]: updated }))[0]!.picture);
  for (const change of [
    { [key]: vector.file.split("\n")[0] }, { [key]: "" }, { [list]: "" },
    { [list]: JSON.stringify({ ...face, code: "shared" }) },
    { [list]: JSON.stringify({ ...face, licence: "unknown" }) },
    { [key]: undefined }, { [list]: undefined },
  ]) {
    const cards = await show({ ...files, ...change });
    assert.equal(cards.length, 2);
    assert.ok(cards.every(link => link.textContent.includes("2026-11-20") && !link.picture));
  }
  assert.equal((await show(files, true))[0]!.picture, undefined);
  await assert.rejects(show({ ...files, [settings]: undefined }), /503/);
  assert.equal(both.length, 0, "a failed owner settings request clears the previous display");
  assert.equal((await show({ ...files, "summary/latest.jsonl": "" })).length, 0);
});

test("the example loads the listed crop and attribution from the same site as the proof", async t => {
  const { worker, root } = await setup(t);
  const card = cardStarting(CARD_A);
  await mustSubmit(worker, await sub(worker, card, root, "threads:alice"), "threads first");
  await worker.faces.setCategory("animals", "動物", 1, []);
  const face = await worker.faces.listForStudio({
    id: "1".padStart(32, "0"), code: null, name: "黑熊", threads: "alice", designer: "ds-7k2q9fm4",
    ink: "light", shade: true, categories: ["animals"], terms: REVIEW_TERMS_SHA256, picture: await darkPicture(), crop: "0-0-150",
  });
  assert.ok(face.came === "listed");
  await worker.faces.choose(card, face.code);
  await publish(worker, "2026-11-21");
  const display = exampleOn(worker);
  const { href, picture } = (await display())[0]!;
  assert.ok(picture);
  assert.equal(picture.credit, "@alice");
  assert.equal(picture.url, "https://test.iamreal.tw/face-img/" + face.picture.slice(6, -4) + ".small.0-0-150.png");
  assert.equal((await worker.fetch(new URL(picture.url).pathname)).status, 200);
  assert.ok((await (await worker.fetch(new URL(href).pathname)).text()).includes("/faces/" + face.code));
  assert.equal(await worker.faces.ban(face.code), "done");
  assert.equal((await display())[0]!.picture, undefined, "new list, old map");
  assert.equal((await worker.fetch(new URL(picture.url).pathname)).status, 404);
});
