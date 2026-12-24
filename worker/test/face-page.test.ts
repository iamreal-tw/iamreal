import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { block } from "./copy.ts";
import { darkPicture, lightPicture } from "./face-pictures.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { CARD_A, CARD_B, cardStarting, LARGE_CARD, pagesWorld, r } from "./pages.ts";
import { newCard } from "./records.ts";
import { designerPage } from "../src/pages/designer.tsx";
import { facePage } from "../src/pages/face-page.tsx";
import { STORE_BADGES } from "../src/store-badges.ts";

const FACE = "black-bear";
const ALICE = "ds-7k2q9fm4";
const BOB = "ds-0000zzzz";
const [name, credit] = block("face-page.md", "卡面");
const [use, appStore, googlePlay, hint, trademarks] = block("face-page.md", "使用卡面");
const [openInApp] = block("face-page.md", "在 app 中開啟");
const [viewFace] = block("app-domain.md", "單張卡面連結");
const [unlisted] = block("face-page.md", "已下架");
const [stopped] = block("face-page.md", "停止提供");
const [designerFaces] = block("face-page.md", "其他卡面");
const [missing] = block("not-found.md", "頁面");
const GOOGLE_PLAY = "https://play.google.com/store/apps/details?id=tw.iamreal.app";
const APP_STORE = "https://apps.apple.com/app/id6837606453";
const APP = "https://test-app.iamreal.tw";
const SITE = "https://test.iamreal.tw";
const webEntry = `href="/proof#face=${FACE}" data-count="start_card_proof">${use}</a>`;

let worker: TestWorker;
before(async () => {
  worker = await startWorker();
  const [picture, otherPicture] = await Promise.all([darkPicture(), lightPicture()]);
  // Three of these faces share one picture, as codes could before #1688: a withdrawn one hides its sharers (face-page.md).
  await worker.faces.sharePictures(true);
  assert.equal(await worker.faces.setCategory("animals", "動物", 1, []), "done");
  for (const [code, title] of [[FACE, name], ["sika-deer", "台灣梅花鹿"], ["hare", "山兔"], ["leopard", "石虎"]] as const) {
    const listing = await worker.faces.list({
      code, name: title, credit: credit!.replace("設計：", ""), creditUrl: "https://example.com/bear",
      designer: "official",
      ink: code === "sika-deer" ? "dark" : "light", shade: "standard", licence: "repository",
    }, ["animals"], code === "sika-deer" ? otherPicture : picture);
    assert.ok(listing.listed, JSON.stringify(listing));
  }
  assert.equal(await worker.faces.setCategory("works", "作品", 2, []), "done");
  for (const [code, designer] of [["alice-day", ALICE], ["alice-night", ALICE], ["alice-gone", ALICE], ["bob-only", BOB]] as const) {
    const listing = await worker.faces.list({
      code, name: code, credit: "@alice", creditUrl: "", designer, ink: "dark", shade: "standard", licence: "face-terms",
    }, ["works"], otherPicture);
    assert.ok(listing.listed, JSON.stringify(listing));
  }
  assert.equal(await worker.faces.ban("hare"), "done");
  assert.equal(await worker.faces.ban("alice-gone"), "done");
});
after(() => worker?.close());

test("a designer's face links to the designer's other listed faces", async () => {
  const page = await (await worker.fetch("/faces/alice-day")).text();
  assert.ok(page.includes(`<h2>${designerFaces}</h2>`));
  assert.ok(page.includes('href="/faces/alice-night"'));
  for (const code of ["alice-day", "alice-gone", "bob-only", FACE, "sika-deer", "leopard"]) assert.ok(!page.includes(`href="/faces/${code}"`), code);
  // A designer with one listed face: no list of others.
  assert.ok(!(await (await worker.fetch("/faces/bob-only")).text()).includes('class="face-related"'));
});

test("a stopped face stays on the portfolio but leaves recommendations", async () => {
  const { faces, designerOrder } = await worker.faces.now();
  const day = faces.find((f) => f.code === "alice-day")!;
  const page = String((await facePage(day, { faces, stopped: [], designerOrder }, false, null)).content);
  assert.ok(page.includes(`<h2>${designerFaces}</h2>`));
  // A stopped face is not one to choose: with the designer's only other one stopped, none is listed (#1690).
  assert.ok(!String((await facePage(day, { faces, stopped: ["alice-night"], designerOrder }, false, null)).content).includes('class="face-related"'));
  assert.ok(page.includes('href="/faces/alice-night"') && !page.includes('href="/faces/alice-gone"'));
  const hers = faces.filter((f) => f.designer === ALICE && f.unlistedAt === null);
  const portfolio = String((await designerPage({ threads: "alice", faces: hers })).content);
  assert.ok(!portfolio.includes("<h2>"));
  for (const code of ["alice-day", "alice-night"]) assert.ok(portfolio.includes(`href="/faces/${code}"`), code);
});

test("an official face has its own preview and only its credit links to the portfolio", async () => {
  const response = await worker.fetch(`/faces/${FACE}`);
  assert.equal(response.status, 200);
  const page = await response.text();
  assert.ok(page.includes(`<h1>${name}</h1>`));
  assert.ok(page.includes(`${credit!.replace("設計：", '設計：<a href="/designers/official">')}</a></p>`));
  assert.ok(!page.includes("https://example.com/bear"), "the credit goes to the portfolio");
  assert.ok(!page.includes("card-account") && !page.includes("card-signed"));
  assert.doesNotMatch(page, /class="face-related"|href="\/faces\/sika-deer"/);
  for (const code of [FACE, "hare", "leopard"]) assert.ok(!page.includes(`href="/faces/${code}"`));
  assert.ok(page.includes('src="/count.js" defer data-page="face"'));
  assert.ok(!page.includes("data-short-id"));

  const og = /property="og:image" content="([^"]+)"/.exec(page);
  assert.ok(og);
  const imagePath = new URL(og[1]!).pathname;
  assert.match(imagePath, /^\/face-img\/[a-f0-9]{64}\.png$/);
  assert.ok(page.includes(`src="${imagePath}"`), "the page and the link preview show the same picture");
  assert.ok(page.includes(`property="og:title" content="${name}"`));
  const image = await worker.fetch(imagePath);
  assert.equal(image.status, 200);
  assert.equal(image.headers.get("content-type"), "image/png");
  const png = Buffer.from(await image.arrayBuffer());
  assert.ok(page.includes(`property="og:image:width" content="${png.readUInt32BE(16)}"`));
  assert.ok(page.includes(`property="og:image:height" content="${png.readUInt32BE(20)}"`));
  assert.ok(page.includes(LARGE_CARD));
});

test("Android and iPhone visitors can open the same face in the app or install it; other visitors get the web entry", async () => {
  for (const ua of ["Mozilla/5.0 (Linux; Android 14)", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"]) {
    const response = await worker.fetch(`/faces/${FACE}`, { headers: { "User-Agent": ua } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("vary"), "User-Agent");
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    const page = await response.text();
    assert.ok(page.includes(`href="${APP}/faces/${FACE}">${openInApp}</a>`), "only the face path on this environment's app domain");
    assert.ok(page.includes(`href="${GOOGLE_PLAY}" data-count="download_app_android"><img src="/store-badges/google-play.svg" alt="${googlePlay}"></a>`));
    assert.ok(page.includes(`href="${APP_STORE}" data-count="download_app_ios"><img src="/store-badges/app-store.svg" alt="${appStore}"></a>`));
    assert.ok(page.indexOf(APP_STORE) < page.indexOf(GOOGLE_PLAY), "App Store first (design/store-badges/README.md)");
    assert.ok(page.includes(trademarks!));
    assert.ok(page.includes(hint!.replace("<名稱>", name!)));
    assert.ok(!page.includes(`>${use}</a>`));
  }
  for (const ua of [
    "Mozilla/5.0 (Macintosh; Intel Mac OS X)",
    "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)",
    "Mozilla/5.0 (iPod touch; CPU iPhone OS 15_7 like Mac OS X)",
  ]) {
    const response = await worker.fetch(`/faces/${FACE}`, { headers: { "User-Agent": ua } });
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    const page = await response.text();
    assert.ok(page.includes(webEntry));
    assert.ok(!page.includes(`${APP}/faces/`));
    assert.ok(!page.includes(GOOGLE_PLAY) && !page.includes(APP_STORE) && !page.includes(trademarks!) && !page.includes("/store-badges/"));
  }
});

test("the site sends the badges itself, with a policy of their own", async () => {
  for (const [path, svg] of STORE_BADGES) {
    const response = await worker.fetch(path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get("content-type"), "image/svg+xml");
    assert.equal(response.headers.get("cache-control"), "public, max-age=3600");
    assert.equal(response.headers.get("content-security-policy"), "default-src 'none'; style-src 'unsafe-inline'");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("x-robots-tag"), "noindex");
    assert.equal(await response.text(), svg);
    const head = await worker.fetch(path, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), "");
  }
  const absent = await worker.fetch("/store-badges/other.svg");
  assert.equal(absent.status, 404);
  await absent.body?.cancel();
});

test("the browser fallback for a listed face shows how to find it in the app", async () => {
  const link = `${APP}/faces/${FACE}`;
  const response = await worker.fetch(link, { redirect: "manual" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const page = await response.text();
  assert.ok(page.includes(hint!.replace("<名稱>", name!)));
  assert.ok(page.includes(`href="${SITE}/faces/${FACE}">${viewFace}</a>`));
  assert.ok(page.includes("https://play.google.com/apps/testing/tw.iamreal.app.test\""));
  assert.doesNotMatch(page, /<\s*script|data-count=|http-equiv|og:/i);
  const head = await worker.fetch(link, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("cache-control"), "no-store");
  assert.equal(await head.text(), "");

  const generic = await (await worker.fetch(`${APP}/`)).text();
  for (const path of ["/faces/hare", "/faces/unknown", "/faces/black-bear/extra", `/faces/${FACE}?`, `/faces/${FACE}?from=card`]) {
    assert.equal(await (await worker.fetch(`${APP}${path}`)).text(), generic, path);
  }
});

test("the mobile entry follows the configured app domain and the store links work without one", async () => {
  const mobile = { headers: { "User-Agent": "iPhone" } };
  const appHost = "app-link.example.com";
  try {
    await worker.setSettings({ APP_DOMAIN: { host: appHost, apple_team_id: "A1B2C3D4E5", apps: [{ id: "tw.iamreal.app", android_sha256: [] }] } });
    const moved = await (await worker.fetch(`/faces/${FACE}`, mobile)).text();
    assert.ok(moved.includes(`href="https://${appHost}/faces/${FACE}">${openInApp}</a>`));

    await worker.setSettings({ APP_DOMAIN: null });
    const without = await (await worker.fetch(`/faces/${FACE}`, mobile)).text();
    assert.ok(without.includes(GOOGLE_PLAY) && without.includes(APP_STORE));
    assert.ok(!without.includes(`>${openInApp}</a>`));
  } finally {
    await worker.setSettings({});
  }
});

test("a face whose offering is stopped keeps its page and picture, offers no way to use it, and leaves the official portfolio (#1690)", async () => {
  assert.equal(await worker.faces.changeOffering("sika-deer", "stop"), "done");
  try {
    for (const agent of ["iPhone", "Macintosh"]) {
      const page = await (await worker.fetch("/faces/sika-deer", { headers: { "User-Agent": agent } })).text();
      assert.ok(page.includes("<h1>台灣梅花鹿</h1>") && page.includes(stopped!));
      assert.match(page, /property="og:image" content="[^"]+\/face-img\/[a-f0-9]{64}\.png"/, "the cards that have it still show it, and so does its page");
      assert.ok(!page.includes('class="face-use') && !page.includes("/proof#face=") && !page.includes(trademarks!) && !page.includes(GOOGLE_PLAY) && !page.includes(`${APP}/faces/`), agent);
      assert.doesNotMatch(page, /class="face-related"/);
    }
    assert.ok(!(await (await worker.fetch("/designers/official")).text()).includes('href="/faces/sika-deer"'));
  } finally {
    assert.equal(await worker.faces.changeOffering("sika-deer", "resume"), "done");
  }
  assert.ok((await (await worker.fetch("/designers/official")).text()).includes('href="/faces/sika-deer"'));
});

test("an unlisted face still has its page without a picture or preview, while a missing code gets the existing 404", async () => {
  const response = await worker.fetch("/faces/hare", { headers: { "User-Agent": "iPhone" } });
  assert.equal(response.status, 200);
  const page = await response.text();
  assert.ok(page.includes("<h1>山兔</h1>"));
  assert.ok(page.includes(unlisted!));
  assert.doesNotMatch(page, /class="face-related"|href="\/faces\//);
  assert.ok(page.includes('data-page="face"'));
  assert.doesNotMatch(page, /property="og:|twitter:|class="face-picture|\/face-img\/[a-f0-9]{64}\.png/);
  assert.equal((await (await worker.fetch("/faces/hare", { headers: { "User-Agent": "Macintosh" } })).text()), page);
  assert.ok(!page.includes(trademarks!) && !page.includes(GOOGLE_PLAY) && !page.includes(APP_STORE) && !page.includes("class=\"face-use") && !page.includes(`${APP}/faces/`));
  for (const path of ["/faces/unknown", "/faces/%ZZ", "/faces/black-bear/extra"]) {
    const absent = await worker.fetch(path);
    assert.equal(absent.status, 404, path);
    const body = await absent.text();
    assert.ok(body.includes(missing!));
    assert.ok(!body.includes('data-page="face"'));
  }
});

test("only the official portfolio drops a full limited face, counting withdrawn cards too", async () => {
  await worker.setVerifier("stand-in");
  const listing = await worker.faces.list({
    code: "a-early", name: "千島醬", credit: "島民證明", creditUrl: "", designer: "official",
    ink: "light", shade: "standard", licence: "iamreal-only", maxOrdinal: 2,
  }, ["animals"], await darkPicture());
  assert.ok(listing.listed);
  const [remaining, full, story, home] = block("face-page.md", "限定卡面");
  const card = cardStarting(CARD_A);
  const first = r("2026-11-06", card, "threads:alice");
  const withdrawn = r("2026-11-07", card);
  const holder = cardStarting(CARD_B);
  const second = r("2026-11-08", holder, "threads:alice");
  const third = r("2026-11-09", newCard(), "threads:alice");
  for (const [records, available] of [
    [[first, withdrawn], true],
    [[first, withdrawn, second], false],
    [[first, withdrawn, second, third], false],
  ] as const) {
    await pagesWorld(worker, "2026-11-09", records);
    const [, , , limited, , , badge] = block("browse-faces.md", "頁面");
    const gallery = await (await worker.fetch("/faces")).text();
    assert.equal(gallery.includes(`href="/faces?topic=local:limited">${limited}</a>`), available);
    for (const path of ["/faces", "/faces?topic=animals", "/faces?topic=local:limited"]) {
      const page = path === "/faces" ? gallery : await (await worker.fetch(path)).text();
      assert.equal(page.includes('href="/faces/a-early"'), available, path);
      assert.equal(page.includes(badge!.replace("{上限}", "2")), available, path);
    }
    const portfolio = await (await worker.fetch("/designers/official")).text();
    assert.equal(portfolio.includes('href="/faces/a-early"'), available);
    assert.equal(portfolio.includes('property="og:image:alt" content="千島醬"'), available);
    assert.ok(portfolio.includes(`href="/faces/${FACE}"`));
    if (!available) {
      await worker.faces.choose(holder, "a-early");
      assert.ok((await (await worker.fetch(`/p/${CARD_B}`)).text()).includes('href="/faces/a-early"'));
    }
    for (const agent of ["iPhone", "Macintosh"]) {
      const page = await (await worker.fetch("/faces/a-early", { headers: { "User-Agent": agent } })).text();
      const status = available ? remaining!.replace("{剩餘}", "1") : full!;
      assert.ok(page.includes(status.replace("{上限}", "2")));
      assert.ok(page.includes(story!));
      assert.ok(page.includes(`href="/">${home}</a>`));
      assert.ok(!page.includes(use!));
    }
  }
  const ordinary = [FACE, "sika-deer", "leopard"];
  try {
    for (const code of ordinary) await worker.faces.changeOffering(code, "stop");
    assert.equal((await worker.fetch("/designers/official")).status, 404);
  } finally {
    for (const code of ordinary) await worker.faces.changeOffering(code, "resume");
  }
});
