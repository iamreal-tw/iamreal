import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { parseDay } from "iamreal-protocol/date.ts";
import { OFFICIAL_CATEGORY } from "../src/face-list.ts";
import { designerPage } from "../src/pages/designer.tsx";
import type { StudioWork } from "../src/studio-listing.ts";
import tokens from "../../design/tokens.json" with { type: "json" };
import { block } from "./copy.ts";
import { darkPicture } from "./face-pictures.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { START, mustSubmit, newCard, publishCrl, sub, tw } from "./records.ts";
import { CARD_A, cardStarting, LARGE_CARD, pagesWorld, r } from "./pages.ts";
import { REVIEW_TERMS_SHA256 } from "../src/studio-listing.ts";

const ALICE = "ds-7k2q9fm4";
const EMPTY = "ds-00000000";
const DESIGNER = `/designers/${ALICE}`;
const [account, proof, official] = block("designer-page.md", "署名");
const [missing] = block("not-found.md", "頁面");
const [, faceCredit] = block("face-page.md", "卡面");
const creditLabel = faceCredit!.slice(0, faceCredit!.indexOf("：") + 1);
const [proofCredit] = block("proof-page.md", "1. ", 3);
const proofCreditLabel = proofCredit!.split("　")[1]!.split("：")[0] + "：";

const works = (page: string) => [...page.matchAll(/href="\/faces\/([^"]+)"/g)].map((m) => m[1]);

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
  assert.equal(await worker.faces.ban("hare"), "done");
  assert.equal(await worker.faces.ban("fox"), "done");
  for (const [code, name] of [["orchid", "蝴蝶蘭"], ["lily", "台灣百合"]] as const) {
    const listed = await worker.faces.list({
      code, name, designer: "official",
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
  assert.ok(page.includes(LARGE_CARD));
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

test("official work is one list without account links; unknown and empty portfolios get the usual 404", async () => {
  const response = await worker.fetch("/designers/official");
  assert.equal(response.status, 200);
  const page = await response.text();
  assert.ok(page.includes(`<h1>${official}</h1>`));
  assert.doesNotMatch(page, /<h2>|花草/);
  assert.deepEqual(works(page), ["lily", "orchid"]);
  assert.doesNotMatch(page, /href="(?:https:\/\/www\.threads\.com|\/threads\/|\/faces\/black-bear)/);
  for (const path of ["/designers/ds-00000001", `/designers/${EMPTY}`, "/designers/%ZZ", `${DESIGNER}/extra`]) {
    const response = await worker.fetch(path);
    assert.equal(response.status, 404, path);
    const page = await response.text();
    assert.ok(page.includes(missing!));
    assert.doesNotMatch(page, /data-page="designer"/);
  }
});

test("official work is in the order of the official category, then what is not in it by code", async () => {
  const official = async () => {
    const page = await (await worker.fetch("/designers/official")).text();
    return { works: works(page), preview: /property="og:image:alt" content="([^"]*)"/.exec(page)?.[1] };
  };
  assert.equal(await worker.faces.setCategory(OFFICIAL_CATEGORY, "島民證明", 2, ["orchid"]), "done");
  assert.deepEqual(await official(), { works: ["orchid", "lily"], preview: "蝴蝶蘭" });
  assert.equal(await worker.faces.setCategory(OFFICIAL_CATEGORY, "島民證明", 2, ["lily", "orchid"]), "done");
  assert.deepEqual(await official(), { works: ["lily", "orchid"], preview: "台灣百合" });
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

// design/DESIGN.md, 設計師頁: a phone opens the page with one large picture.
test("a phone asks for one large picture; the next five are large on a desktop only, and all but the first wait until they are about to be seen", async () => {
  const faces = Array.from({ length: 8 }, (_, i) => ({
    code: `art-${i}`, name: `作品 ${i}`, credit: "@alice", creditUrl: "", designer: ALICE,
    ink: "light", shade: "standard", licence: "face-terms", sha256: String(i).repeat(64),
    listedAt: "2026-11-01T00:00:00Z", unlistedAt: null, ...(i === 1 && { maxOrdinal: 1000 }),
  } as const));
  const page = (await designerPage({ threads: "alice", faces })).content.text;
  const arts = page.split("<li>").slice(1).map((li) => li.slice(0, li.indexOf('class="caption"')));
  assert.equal(arts.length, 8);
  const large = (i: number) => `src="/face-img/${faces[i]!.sha256}.png"`;
  const small = (i: number) => `/face-img/${faces[i]!.sha256}.360.png`;
  assert.ok(arts[0]!.includes(large(0)) && arts[0]!.includes('fetchpriority="high"') && !/<source|loading=/.test(arts[0]!), arts[0]);
  for (const i of [1, 2, 3, 4, 5]) {
    assert.ok(arts[i]!.includes(`<source media="(width < ${tokens["--breakpoint"]})" srcset="${small(i)}">`) && arts[i]!.includes(large(i)) && arts[i]!.includes('loading="lazy"'), arts[i]);
  }
  for (const i of [6, 7]) assert.ok(arts[i]!.includes(`src="${small(i)}"`) && arts[i]!.includes('loading="lazy"') && !arts[i]!.includes(large(i)), arts[i]);

  const limit = block("browse-faces.md", "頁面").at(-1)!.replace("{上限}", "1,000");
  assert.equal(page.split(limit).length, 2, "only the limited work says so");
});
