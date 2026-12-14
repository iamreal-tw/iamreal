import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { parseDay } from "iamreal-protocol/date.ts";
import type { StudioWork } from "../src/studio-listing.ts";
import { block } from "./copy.ts";
import { darkPicture } from "./face-pictures.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { START, mustSubmit, newCard, publishCrl, sub, tw } from "./records.ts";
import { CARD_A, cardStarting, pagesWorld, r } from "./pages.ts";
import { REVIEW_TERMS_SHA256 } from "../src/studio-listing.ts";

const ALICE = "ds-7k2q9fm4";
const EMPTY = "ds-00000000";
const DESIGNER = `/designers/${ALICE}`;
const [account, proof, official] = block("designer-page.md", "署名");
const [other] = block("designer-page.md", "卡面");
const [missing] = block("not-found.md", "頁面");
const [, faceCredit] = block("face-page.md", "卡面");
const creditLabel = faceCredit!.slice(0, faceCredit!.indexOf("：") + 1);
const [proofCredit] = block("proof-page.md", "1. ", 3);
const proofCreditLabel = proofCredit!.split("　")[1]!.split("：")[0] + "：";

let worker: TestWorker;
before(async () => {
  worker = await startWorker();
  await worker.setVerifier("stand-in");
  await pagesWorld(worker, "2026-11-18", [r("2026-11-06", cardStarting(CARD_A), "threads:bob")]);
  assert.equal(await worker.faces.setCategory("animals", "動物", 1, []), "done");
  const list = async (code: string, name: string, id: number, fields: Partial<StudioWork> = {}) => {
    const listed = await worker.faces.listForStudio({
      id: String(id).padStart(32, "0"), code, designer: ALICE, threads: "alice", name,
      ink: "light", shade: "standard", picture: await darkPicture(), categories: ["animals"], terms: REVIEW_TERMS_SHA256, ...fields,
    });
    assert.equal(listed.came, "listed", JSON.stringify(listed));
  };
  await list("black-bear", "台灣黑熊", 1);
  await list("sika-deer", "台灣梅花鹿", 2);
  await list("hare", "山兔", 3);
  await list("leopard", "石虎", 4);
  await list("fox", "狐狸", 5, { designer: EMPTY, threads: "bob" });
  assert.equal(await worker.faces.unlist("hare"), "done");
  assert.equal(await worker.faces.unlist("fox"), "done");
  const flowers = await worker.faces.makeSeries("official", "花草");
  assert.ok(flowers.made, JSON.stringify(flowers));
  for (const [code, name, series] of [["lily", "台灣百合", flowers.series.code], ["orchid", "蝴蝶蘭", null]] as const) {
    const listed = await worker.faces.list({
      code, name, designer: "official", series,
      credit: official, creditUrl: "https://example.com/lily", ink: "light", shade: "standard", licence: "repository",
    }, ["animals"], await darkPicture());
    assert.ok(listed.listed, JSON.stringify(listed));
  }
  assert.equal(await worker.faces.setDefault("black-bear"), "done");
});
after(() => worker?.close());

test("a designer's public page links to Threads, the account page and every listed work of theirs", async () => {
  const response = await worker.fetch(DESIGNER);
  assert.equal(response.status, 200);
  const page = await response.text();
  assert.ok(page.includes(`href="https://www.threads.com/${account}" rel="noreferrer">${account}</a>`));
  assert.ok(page.includes(`href="/threads/${account}">${proof}</a>`));
  for (const code of ["black-bear", "sika-deer", "leopard"]) assert.ok(page.includes(`href="/faces/${code}"`), code);
  // One list: no headings between a designer's works.
  assert.doesNotMatch(page, /<h2>/);
  assert.doesNotMatch(page, /href="\/faces\/(lily|orchid|hare|fox)"/);

  assert.ok(page.includes(`property="og:title" content="${account}"`));
  const image = /property="og:image" content="([^"]+)"/.exec(page);
  assert.ok(image);
  const imagePath = new URL(image[1]!).pathname;
  assert.match(imagePath, /^\/face-img\/[a-f0-9]{64}\.png$/);
  const picture = await worker.fetch(imagePath);
  assert.equal(picture.status, 200);
  assert.equal(picture.headers.get("Content-Type"), "image/png");
  assert.ok(page.includes('src="/count.js" defer data-page="designer"'));
  assert.doesNotMatch(page, /data-short-id|data-designer/);
});

test("official work has its own page by series without account links; unknown and empty portfolios get the usual 404", async () => {
  const response = await worker.fetch("/designers/official");
  assert.equal(response.status, 200);
  const page = await response.text();
  assert.ok(page.includes(`<h1>${official}</h1>`));
  assert.match(page, new RegExp(`<h2>花草</h2>[^]*href="/faces/lily"[^]*<h2>${other}</h2>[^]*href="/faces/orchid"`));
  assert.doesNotMatch(page, /href="(?:https:\/\/www\.threads\.com|\/threads\/|\/faces\/black-bear)/);
  for (const path of ["/designers/ds-00000001", `/designers/${EMPTY}`, "/designers/%ZZ", `${DESIGNER}/extra`]) {
    const response = await worker.fetch(path);
    assert.equal(response.status, 404, path);
    const page = await response.text();
    assert.ok(page.includes(missing!));
    assert.doesNotMatch(page, /data-page="designer"/);
  }
});

test("proof and face pages link their credits to the portfolio, including official and unlisted faces", async () => {
  for (const [path, designer, credit] of [
    [`/p/${CARD_A}`, DESIGNER, account],
    ["/faces/black-bear", DESIGNER, account],
    ["/faces/hare", DESIGNER, account],
    ["/faces/lily", "/designers/official", official],
  ] as const) {
    const response = await worker.fetch(path);
    assert.equal(response.status, 200);
    const label = path.startsWith("/p/") ? proofCreditLabel : creditLabel;
    assert.ok((await response.text()).includes(`${label}<a href="${designer}">${credit}</a>`), path);
  }
});

test("a stopped face leaves its designer's page, while a card that chose nothing still has it as the default (#1690)", async () => {
  assert.equal(await worker.faces.changeOffering("sika-deer", "stop"), "done");
  assert.equal(await worker.faces.changeOffering("black-bear", "stop"), "done");
  try {
    const page = await (await worker.fetch(DESIGNER)).text();
    assert.doesNotMatch(page, /href="\/faces\/(sika-deer|black-bear)"/);
    assert.ok(page.includes('href="/faces/leopard"'));
    const card = await (await worker.fetch(`/p/${CARD_A}`)).text();
    assert.ok(card.includes(`${proofCreditLabel}<a href="${DESIGNER}">${account}</a>`), "the default face is drawn as before");
  } finally {
    assert.equal(await worker.faces.changeOffering("sika-deer", "resume"), "done");
    assert.equal(await worker.faces.changeOffering("black-bear", "resume"), "done");
  }
  assert.match(await (await worker.fetch(DESIGNER)).text(), /href="\/faces\/sika-deer"/);
});

test("renaming the Threads account changes the public links and preview at the same designer URL", async () => {
  await worker.switchProofLog({});
  await worker.setClock(START);
  await worker.setVerifier("stand-in");
  const date = "2026-11-20";
  const root = await publishCrl(worker, { issuer: "G3", number: parseDay(date)!, thisUpdate: tw(date, "05:00:00"), serials: [11, 12] });
  await mustSubmit(worker, await sub(worker, newCard(), root, "threads:alice.new"), "threads first");
  const changed = await worker.fetch("/__test/faces/change-designer-threads", { method: "POST", body: JSON.stringify([ALICE, "alice.new"]) });
  assert.equal(changed.status, 200);
  assert.equal(await changed.json(), "saved");
  const response = await worker.fetch(DESIGNER);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const page = await response.text();
  assert.ok(page.includes('href="/threads/@alice.new"'));
  assert.ok(page.includes('href="https://www.threads.com/@alice.new"'));
  assert.ok(page.includes('property="og:title" content="@alice.new"'));
  assert.ok(!page.includes('href="/threads/@alice"'));
  const face = await worker.fetch("/faces/black-bear");
  assert.ok((await face.text()).includes(`${creditLabel}<a href="${DESIGNER}">@alice.new</a>`));
});
