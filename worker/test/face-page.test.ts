import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { block } from "./copy.ts";
import { darkPicture, lightPicture } from "./face-pictures.ts";
import { type TestWorker, startWorker } from "./harness.ts";
import { CARD_A, cardStarting, getPage, pagesWorld, r } from "./pages.ts";

const FACE = "black-bear";
const [name, credit] = block("face-page.md", "卡面");
const [use, googlePlay, appStore, hint] = block("face-page.md", "使用卡面");
const [openInApp] = block("face-page.md", "在 app 中開啟");
const [viewFace] = block("app-domain.md", "單張卡面連結");
const [unlisted] = block("face-page.md", "已下架");
const [otherFaces] = block("face-page.md", "同系列");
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
  assert.equal(await worker.faces.setCategory("animals", "動物", 1, []), "done");
  const series = await worker.faces.makeSeries("official", "動物");
  assert.ok(series.made);
  for (const [code, title, inSeries] of [[FACE, name, true], ["sika-deer", "台灣梅花鹿", true], ["hare", "山兔", true], ["leopard", "石虎", false]] as const) {
    const listing = await worker.faces.list({
      code, name: title, credit: credit!.replace("繪：", ""), creditUrl: "https://example.com/bear",
      designer: "official", series: inSeries ? series.series.code : null,
      ink: code === "sika-deer" ? "dark" : "light", shade: "standard", licence: "repository",
    }, ["animals"], code === "sika-deer" ? otherPicture : picture);
    assert.ok(listing.listed, JSON.stringify(listing));
  }
  assert.equal(await worker.faces.unlist("hare"), "done");
});
after(() => worker?.close());

test("a listed face has its own preview and links to the other listed faces of its series", async () => {
  const response = await worker.fetch(`/faces/${FACE}`);
  assert.equal(response.status, 200);
  const page = await response.text();
  assert.ok(page.includes(`<h1>${name}</h1>`));
  assert.ok(page.includes(`${credit!.replace("繪：", '繪：<a href="/designers/official">')}</a></p>`));
  assert.ok(!page.includes("https://example.com/bear"), "the credit goes to the portfolio");
  assert.ok(!page.includes("card-account") && !page.includes("card-signed"));
  assert.ok(page.includes(`<h2>${otherFaces}</h2>`));
  assert.ok(page.includes('href="/faces/sika-deer"'));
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
});

test("a paid face keeps its picture and shows its sale status across midnight in Taiwan", async () => {
  const [buy, soldOut] = block("face-page.md", "付費卡面");
  const code = "supporter";
  const scopedId = cardStarting(CARD_A);
  await worker.setVerifier("stand-in");
  await pagesWorld(worker, "2027-12-31", [r("2027-12-31", scopedId, "threads:alice")]);
  assert.equal((await worker.faces.list({
    code, name: "支持者卡面", credit: "島民證明提供", creditUrl: "", designer: "official", series: null,
    ink: "light", shade: "standard", licence: "repository",
    productId: "support.2027", saleEndDate: "2027-12-31",
  }, ["animals"], await darkPicture())).listed, true);
  await worker.faces.choose(scopedId, code);
  for (const [when, words] of [["2027-12-31T15:59:59Z", buy], ["2027-12-31T16:00:00Z", soldOut]] as const) {
    await worker.setClock(new Date(when));
    for (const userAgent of ["Mozilla/5.0 (Linux; Android 14)", "Mozilla/5.0 (Macintosh)"]) {
      const response = await worker.fetch(`/faces/${code}`, { headers: { "User-Agent": userAgent } });
      assert.equal(response.status, 200);
      const page = await response.text();
      assert.ok(page.includes(`>${words}</p>`));
      assert.match(page, /class="proof-card face-picture/);
      assert.ok(!page.includes(use!) && !page.includes(`/proof#face=${code}`));
    }
  }
  const { page: proof } = await getPage(worker, `/p/${CARD_A}`);
  assert.match(proof, /class="proof-card face-picture/);
  assert.ok(proof.includes(`href="/faces/${code}">支持者卡面</a>`));
  for (const words of [buy!, soldOut!, "付費", "support.2027"]) assert.ok(!proof.includes(words));
  assert.equal(await worker.faces.unlist(code), "done");
  assert.ok((await (await worker.fetch(`/faces/${code}`)).text()).includes(`>${unlisted}</p>`));
});

test("Android and iPhone visitors can open the same face in the app or install it; other visitors get the web entry", async () => {
  for (const ua of ["Mozilla/5.0 (Linux; Android 14)", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"]) {
    const response = await worker.fetch(`/faces/${FACE}`, { headers: { "User-Agent": ua } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("vary"), "User-Agent");
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    const page = await response.text();
    assert.ok(page.includes(`href="${APP}/faces/${FACE}">${openInApp}</a>`), "only the face path on this environment's app domain");
    assert.ok(page.includes(`href="${GOOGLE_PLAY}" data-count="download_app_android">${googlePlay}</a>`));
    assert.ok(page.includes(`href="${APP_STORE}" data-count="download_app_ios">${appStore}</a>`));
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
    assert.ok(!page.includes(GOOGLE_PLAY) && !page.includes(APP_STORE));
  }
});

test("the browser fallback for a listed face shows how to find it in the app", async () => {
  const link = `${APP}/faces/${FACE}`;
  const response = await worker.fetch(link, { redirect: "manual" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const page = await response.text();
  assert.ok(page.includes(hint!.replace("<名稱>", name!)));
  assert.ok(page.includes(`href="${SITE}/faces/${FACE}">${viewFace}</a>`));
  assert.ok(page.includes("https://play.google.com/apps/testing/tw.iamreal.app"));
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

test("an unlisted face still has its page without a picture or preview, while a missing code gets the existing 404", async () => {
  const response = await worker.fetch("/faces/hare", { headers: { "User-Agent": "iPhone" } });
  assert.equal(response.status, 200);
  const page = await response.text();
  assert.ok(page.includes("<h1>山兔</h1>"));
  assert.ok(page.includes(unlisted!));
  assert.ok(page.includes('href="/faces/sika-deer"'));
  assert.ok(!page.includes('href="/faces/black-bear"'), "the withdrawn picture does not appear as a related thumbnail");
  assert.ok(page.includes('data-page="face"'));
  assert.doesNotMatch(page, /property="og:|class="face-picture|\/face-img\/[a-f0-9]{64}\.png/);
  assert.equal((await (await worker.fetch("/faces/hare", { headers: { "User-Agent": "Macintosh" } })).text()), page);
  assert.ok(!page.includes(GOOGLE_PLAY) && !page.includes(APP_STORE) && !page.includes("class=\"face-use") && !page.includes(`${APP}/faces/`));
  for (const path of ["/faces/unknown", "/faces/%ZZ", "/faces/black-bear/extra"]) {
    const absent = await worker.fetch(path);
    assert.equal(absent.status, 404, path);
    const body = await absent.text();
    assert.ok(body.includes(missing!));
    assert.ok(!body.includes('data-page="face"'));
  }
});
