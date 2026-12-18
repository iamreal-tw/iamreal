// A work a maintainer approves is listed by the back end (src/listing.ts;
// #771), first with both Workers in one local workerd, the studio's binding
// connected to the back end's entrypoint as wrangler.jsonc says, then with
// the stand-in for the back end, for the answers it seldom gives.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "../../worker/test/access.ts";
import { FACES_KEY, facePageCopyKey, faceThumbnailKey, faceSnapshot } from "../../worker/src/face-list.ts";
import type { StudioListing } from "../../worker/src/studio-listing.ts";
import { darkPicture } from "../../worker/test/face-pictures.ts";
import { block } from "../../worker/test/copy.ts";
import type { TestWorker } from "../../worker/test/harness.ts";
import { CARD_A, cardStarting } from "../../worker/test/pages.ts";
import { START, TEST_SCOPE, day, mustSubmit, newCard, publishG3, sub } from "../../worker/test/records.ts";
import { refusedSays } from "../src/review/work-pages.ts";
import { originalTopics } from "../test-build/topics.ts";
import { mailedCode, ORIGIN, VARS, type TestStudio, startStudio, startWithBackEnd } from "./harness.ts";
import { disableFields, confirmRegistration, registrationFields } from "./registration.ts";
import { AGREED, uploadFile, workInReview } from "./work-forms.ts";
import { TERMS_SHA256 } from "../src/terms.ts";

const REVIEW = { team_domain: ADMIN.team_domain, aud: "ab".repeat(32), notify_to: "maintainer@example.com" };
const SAME = { "Sec-Fetch-Site": "same-origin", Origin: ORIGIN };
const LIMITS = { rateLimits: { RATE_STUDIO: 100000, RATE_STUDIO_CODES: 100000 } };
const key = await signingKey("test-key-1");
const dark = await darkPicture();
/** The picture each submitted work was uploaded with: a new one each, as a new code cannot take another face's (#1688). */
const submitted = new Map<string, Uint8Array>();

// The studio timed out. Deliver the captured request to the local ForStudio
// entrypoint, without returning its answer to the studio. The stand-in keeps
// the digest instead of the PNG, so check it before putting the bytes back.
async function deliverAfterTimeout(studio: TestStudio, backEnd: TestWorker, id: string, picture: Uint8Array) {
  const requests = await studio.askedOfBackEnd();
  assert.equal(requests.length, 1);
  const work = requests[0]!;
  assert.equal(work.id, id);
  assert.equal(work.picture, createHash("sha256").update(picture).digest("hex"));
  const answer = await backEnd.faces.listForStudio({ ...work, picture });
  assert.equal(answer.came, "listed");
  return answer;
}

/** What the tests do with one studio. */
function pagesOf(studio: () => TestStudio) {
  let time = START;
  const jwt = async (): Promise<Record<string, string>> => ({ "Cf-Access-Jwt-Assertion": await accessJwt(key, { ...maintainerClaims(time), aud: [REVIEW.aud] }) });
  const post = (path: string, fields: Record<string, string> | [string, string][], headers: Record<string, string>): Promise<Response> =>
    studio().fetch(path, { method: "POST", headers: { ...SAME, ...headers, "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });
  return {
    post, jwt,
    confirmRequest: async (cookie: Record<string, string>) => {
      await confirmRegistration(studio(), cookie.Cookie!, await jwt());
      await studio().mails();
    },
    async setStudioClock(at: Date): Promise<void> {
      await studio().setClock(at);
      time = at;
    },
    async start(): Promise<void> {
      await studio().setAccessCerts(certsOf(key));
      await studio().setSettings({ REVIEW, CODES_PER_DAY: "1000" });
      time = START;
      await studio().setClock(time);
      await studio().empty();
      await studio().mails();
      await studio().failMail(false);
    },
    /** Signs a designer up and returns the login cookie. */
    async designer(email = "alice@example.com"): Promise<Record<string, string>> {
      const who = { email, threads: email.split("@")[0]! };
      assert.equal((await post("/signup", who, {})).status, 200);
      const code = await mailedCode(studio(), email);
      const login = await post("/login/code", { contact_notice: "shown", ...who, code }, {});
      assert.equal(login.status, 303, await login.text());
      const Cookie = login.headers.get("Set-Cookie")!.split(";")[0]!;
      await confirmRegistration(studio(), Cookie, await jwt());
      await studio().mails();
      return { Cookie };
    },
    offer: (id: string, cookie: Record<string, string>, action: string, version: string) => post(`/works/${id}/offering`, { version, action }, cookie),
    deleteAccount: (cookie: Record<string, string>) => post("/account/delete", { confirm: "yes" }, cookie),
    async changeThreads(cookie: Record<string, string>, threads: string, revision?: string, action = "request"): Promise<Response> {
      if (revision === undefined) {
        const form = await studio().fetch("/threads/change", { headers: cookie });
        revision = /name="revision" value="([0-9]+)"/.exec(await form.text())?.[1] ?? "0";
      }
      return post("/threads/change", { threads, revision, action }, cookie);
    },
    async changeRequest(cookie: Record<string, string>): Promise<Record<string, string>> {
      const page = await studio().fetch("/threads/change", { headers: cookie });
      const code = /我申請更換島民證明設計師的 Threads 帳號，代碼：([A-HJ-NP-Z2-9]{6})/.exec(await page.text())?.[1];
      assert.ok(code, "the designer's page has a Threads change code");
      assert.match(page.headers.get("Content-Security-Policy") ?? "", /script-src 'self'/);
      const list = await studio().fetch("/admin/registrations", { headers: await jwt() });
      return registrationFields(await list.text(), code);
    },
    decideChange: async (fields: Record<string, string>, action = "confirm") => post(`/admin/registrations/${action}`, fields, await jwt()),
    async submit(cookie: Record<string, string>, fields: Parameters<typeof workInReview>[3] = {}, picture?: Uint8Array): Promise<string> {
      const bytes = picture ?? await darkPicture();
      const id = await workInReview(studio(), bytes, { ...SAME, ...cookie }, fields);
      submitted.set(id, bytes);
      return id;
    },
    page: async (path: string, cookie: Record<string, string>): Promise<string> => (await studio().fetch(path, { headers: cookie })).text(),
    review: async (path: string): Promise<string> => (await studio().fetch(path, { headers: await jwt() })).text(),
    async approve(id: string, more: Record<string, string> = {}): Promise<Response> {
      return post(`/admin/works/${id}/approve`, { revision: "3", subject: "plants", code: "", ...more }, await jwt());
    },
    list: async (id: string): Promise<Response> => post(`/admin/works/${id}/list`, {}, await jwt()),
    disable: async (email: string): Promise<Response> => post("/admin/designers/disable", await disableFields(studio(), await jwt(), email), await jwt()),
    async remove(id: string, cookie: Record<string, string>): Promise<Response> {
      const work = (await studio().stored()).works.find(work => work.id === id)!;
      return post(`/works/${id}/delete`, { confirm: "yes", revision: String(work.revision) }, cookie);
    },
    stored: async (): Promise<Record<string, unknown>> => (await studio().stored()).works[0]!,
  };
}

/** The sentences of the order's page (design/copy/studio.md, "排列公開作品"). */
const ORDER = (n: number) => block("studio.md", "排列公開作品", n);
/** The faces in the order's form, as its hidden fields have them. */
const orderOf = (page: string): string[] => [...page.matchAll(/name="face" value="([^"]+)"/g)].map((m) => m[1]!);
/** The fields the order's form sends, with `more`. */
const orderFields = (page: string, more: [string, string][]): [string, string][] =>
  [...[...page.matchAll(/<input type="hidden" name="(previous|face|hidden)" value="([^"]+)"/g)].map((m) => [m[1]!, m[2]!] as [string, string]), ...more];

describe("with the back end", () => {
  let studio: TestStudio;
  let backEnd: TestWorker;
  const { start, post, jwt, setStudioClock, designer, confirmRequest, changeThreads, changeRequest, decideChange, submit, page, approve, list, review, disable, stored, offer, deleteAccount } = pagesOf(() => studio);
  before(async () => {
    ({ studio, backEnd } = await startWithBackEnd(LIMITS));
    await backEnd.setVerifier("stand-in");
    await backEnd.setClock(START);
    const root = await publishG3(backEnd);
    for (const username of ["alice", "bob", "carol", "dora"]) {
      await mustSubmit(backEnd, await sub(backEnd, newCard(), root, `threads:${username}`), "threads first");
    }
    for (const { code, name, position } of originalTopics) assert.equal(await backEnd.faces.setCategory(code, name, position, []), "done");
    assert.deepEqual(await (await backEnd.fetch("/__test/faces/topics")).json(), originalTopics);
    assert.equal(await backEnd.faces.removeCategory("food"), "done");
  });
  after(() => studio?.close());
  beforeEach(start);
  const listFile = async (): Promise<string> => new TextDecoder().decode((await backEnd.files(FACES_KEY))[0]?.bytes ?? new Uint8Array());
  const rows = (text: string) => text.trimEnd().split("\n").filter(Boolean).map(line => JSON.parse(line));
  const everything = async (): Promise<unknown> => [(await backEnd.files("")).map((f) => [f.key, createHash("sha256").update(f.bytes).digest("hex")]), await backEnd.faces.now()];

  test("approved, the face is in the list, its picture is in the public data and the public file has one line more; the designer sees it is listed and gets the mail; the code the back end made is the one that is kept", async () => {
    const alice = await designer();
    const id = await submit(alice, { shade: "deep", crop: "0-0-150" });
    const small = `/admin/works/${id}/small.png`;
    assert.ok((await review(`/admin/works/${id}`)).includes(small));
    const digest = async (response: Response) => createHash("sha256").update(new Uint8Array(await response.arrayBuffer())).digest("hex");
    const preview = await studio.fetch(small, { headers: await jwt() });
    assert.equal(preview.status, 200);
    // Read immediately: collecting Miniflare's original response can cancel the shared stream.
    const previewDigest = await digest(preview);
    const whole = Buffer.from(String((await studio.stored()).pictures.find((p) => p.kind === "whole" && p.part === 0)!.bytes), "base64");
    const done = await approve(id, { revision: "4" });
    assert.deepEqual([done.status, done.headers.get("Location")], [303, `/admin/works?listed=${id}`]);

    const now = await backEnd.faces.now();
    assert.equal(now.faces.length, 1);
    const face = now.faces[0]!;
    const { designer: number } = (await studio.stored()).accounts[0]!;
    assert.deepEqual([face.name, face.credit, face.creditUrl, face.shade, face.licence, face.designer, face.unlistedAt], ["海棠花玻璃・夜晚", "@alice", "https://www.threads.com/@alice", "deep", "face-terms", number, null]);
    assert.match(face.code, /^d-[a-z0-9]{8}$/);
    assert.deepEqual(now.categories.find((c) => c.code === "plants")!.faces, [face.code]);
    assert.equal(face.sha256, createHash("sha256").update(whole).digest("hex"), "the picture the studio kept, byte for byte");
    assert.deepEqual((await backEnd.files("faces/")).map((f) => f.key).sort(), [`faces/${face.sha256}.png`, facePageCopyKey(face.sha256), faceThumbnailKey(face.sha256), FACES_KEY].sort());
    const raw = await listFile();
    assert.equal(face.crop, "0-0-150");
    const published = await backEnd.fetch(`/face-img/${face.sha256}.small.${face.crop}.png`);
    assert.equal(published.status, 200);
    assert.equal(await digest(published), previewDigest);
    assert.match(raw, /"shade":"deep"/, "the appended public record writes the actual level");
    assert.equal(raw, faceSnapshot(now.faces));
    assert.ok(!(await listFile()).includes("alice@example.com"));

    const kept = await studio.stored();
    assert.deepEqual([kept.works[0]!.state, kept.works[0]!.code, kept.works[0]!.listed, kept.works[0]!.picture], ["listed", face.code, START.getTime(), `faces/${face.sha256}.png`]);
    assert.ok(!kept.pictures.some((p) => p.kind === "whole"), "the whole picture is public now, and kept here no more");

    const home = await page("/", alice);
    assert.ok(home.includes("已上架的作品") && home.includes(`href="https://test.iamreal.tw/designers/${number}"`) && home.includes(" 上架</p>") && home.includes("還沒上架的作品：0 件"));
    const work = await page(`/works/${id}`, alice);
    const address = `https://test-data.iamreal.tw/faces/${face.sha256}.png`;
    const facePage = `https://test.iamreal.tw/faces/${face.code}`;
    assert.ok(!work.includes(`<a href="${address}">`) && !work.includes('<a href="https://test.iamreal.tw/">'));
    assert.ok(work.includes(`<a href="${facePage}">`));
    assert.ok(!work.replace(facePage, "").includes(face.code), "the code only appears inside the link's address");
    const mails = await studio.mails();
    assert.deepEqual(mails.map((m) => [m.to, m.subject]), [["alice@example.com", "你送審的一件作品已經上架"]]);
    assert.ok(mails[0]!.text.includes(`${address}\n`) && mails[0]!.text.includes("https://test.iamreal.tw/\n") && !mails[0]!.text.includes("海棠花"));
    assert.ok(mails[0]!.text.includes(`${facePage}\n`));

    // A second work is listed under the code the maintainer gives it.
    const second = await submit(alice);
    assert.equal((await approve(second, { code: "qx-dusk" })).status, 303);
    const later = await backEnd.faces.now();
    assert.equal(later.faces.length, 2);
    assert.ok(later.faces.some(f => f.code === "qx-dusk"));
  });

  test("refused: the review page says what did not pass, the work is in review, and the list and the public data have nothing more", async () => {
    // Reserve the code in the back end even when this test runs on its own.
    const taken = await submit(await designer());
    assert.equal((await approve(taken, { code: "qx-night" })).status, 303);
    await start();

    const alice = await designer("bob@example.com");
    const id = await submit(alice);
    const number = (await studio.stored()).accounts[0]!.designer;
    const was = await everything();
    for (const [more, why] of [[{ code: "qx-night" }, "code_taken"], [{ subject: "food" }, "categories"]] as const) {
      const { revision } = await stored();
      const res = await approve(id, { revision: String(revision), ...more });
      assert.equal(res.status, 409);
      const text = await res.text();
      assert.ok(text.includes(refusedSays(why)), why);
      if ("subject" in more) assert.doesNotMatch(text, /name="subject" value="food"/);
      else assert.ok(text.includes('name="subject" value="plants" checked') && text.includes(`value="${more.code}"`));
      const kept = await stored();
      assert.deepEqual([kept.state, kept.code], ["in_review", null]);
    }
    assert.deepEqual(await everything(), was);
    assert.deepEqual(await studio.mails(), []);
    // The page it answered is of the work as it is now: approved from it, without the code, it is listed.
    assert.equal((await approve(id, { revision: String((await stored()).revision) })).status, 303);
    assert.equal((await backEnd.faces.now()).faces.filter((f) => f.code !== "qx-night" && f.designer === number).length, 1);
  });

  test("approving a work whose picture another face has, unlisted too, is refused on the review page and the work stays in review (#1688)", async () => {
    const alice = await designer("dora@example.com");
    const first = await submit(alice);
    assert.equal((await approve(first)).status, 303);
    const code = String((await studio.stored()).works.find((w) => w.id === first)!.code);
    assert.deepEqual((await studio.mails()).map((m) => m.subject), ["你送審的一件作品已經上架"]);
    // Another designer's work: the same PNG is not a second face.
    const bob = await designer("bob@example.com");
    const again = await submit(bob, {}, submitted.get(first));
    const was = await everything();
    for (const unlisted of [false, true]) {
      if (unlisted) assert.equal(await backEnd.faces.ban(code), "done");
      const work = async () => (await studio.stored()).works.find((w) => w.id === again)!;
      const res = await approve(again, { revision: String((await work()).revision) });
      assert.equal(res.status, 409);
      const text = await res.text();
      assert.ok(text.includes(refusedSays("picture_taken")), "the review page says why");
      assert.ok(!text.includes(code), "it does not say which face has it");
      const kept = await work();
      assert.deepEqual([kept.state, kept.code], ["in_review", null]);
      if (!unlisted) assert.deepEqual(await everything(), was);
    }
  });

  test("approved twice at once, one face is listed and one mail is sent", async () => {
    const alice = await designer("carol@example.com");
    const id = await submit(alice);
    const before = (await backEnd.faces.now()).faces.length;
    const both = await Promise.all([approve(id), approve(id)]);
    // The other finds the work approved already: before it looked at the form, or after.
    const [done, other] = both.map((r) => r.status).sort();
    assert.ok(done === 303 && (other === 404 || other === 409), `${done} ${other}`);
    assert.equal((await backEnd.faces.now()).faces.length, before + 1);
    assert.equal((await studio.mails()).length, 1);
    assert.equal((await approve(id)).status, 404);
  });

  for (const failure of ["lost reply", "not written"] as const) {
    test(`first listing: ${failure}, only an unwritten listing can be retried and sends a notice`, async () => {
      const alice = await designer();
      const id = await submit(alice);
      const path = `/works/${id}`;
      const before = await listFile();
      if (failure === "lost reply") {
        await studio.setBackEnd("throws");
        try {
          assert.equal((await approve(id)).status, 502);
          await deliverAfterTimeout(studio, backEnd, id, submitted.get(id)!);
        } finally {
          await studio.setBackEnd("real");
        }
      } else {
        await backEnd.faces.failWrites("before");
        try {
          assert.equal((await approve(id)).status, 502);
        } finally {
          await backEnd.faces.failWrites(false);
        }
      }
      const interrupted = await listFile();
      if (failure === "lost reply") assert.equal(interrupted.split("\n").length, before.split("\n").length + 1);
      else assert.equal(interrupted, before);
      const action = `action="/admin${path}/list"`;
      const queue = await review("/admin/works");
      assert.ok(queue.includes(`name="status" value="${id}"`) && !queue.includes(action));
      const checked = await review(`/admin/works?status=${id}`);
      assert.equal(checked.includes(action), failure === "not written");
      const waiting = await page(path, alice);
      const section = "單件作品的上架結果";
      const message = failure === "lost reply" ? block("studio.md", section)[1]! : block("studio.md", section, 1)[0]!;
      assert.ok(checked.includes(message));
      assert.ok(waiting.includes(message));
      assert.equal(waiting.includes('id="face-page"'), failure === "lost reply");
      assert.doesNotMatch(waiting, /class="proof-uses"|\/offering"/);
      assert.equal(await listFile(), interrupted);
      assert.deepEqual(await studio.mails(), []);

      const retry = await list(id);
      if (failure === "lost reply") {
        // A stale form shows the receipt without completing another listing.
        assert.equal(retry.status, 409);
        assert.ok((await retry.text()).includes(message));
      } else {
        assert.deepEqual([retry.status, retry.headers.get("Location")], [303, `/admin/works?listed=${id}`]);
      }
      assert.equal((await list(id)).status, 409);
      const published = await listFile();
      if (failure === "lost reply") assert.equal(published, interrupted);
      assert.ok(!published.includes(id) && !published.includes("alice@example.com"));
      const faces = rows(published).filter(f => !rows(before).some(old => old.code === f.code));
      assert.equal(faces.length, 1);
      const face = faces[0]!;
      assert.equal(face.credit, "@alice");
      const picture = `faces/${face.sha256}.png`;
      const [file] = await backEnd.files(picture);
      assert.equal(createHash("sha256").update(file!.bytes).digest("hex"), face.sha256);
      const link = `https://test.iamreal.tw/faces/${face.code}`;
      const work = await page(path, alice);
      assert.ok(work.includes(link));
      assert.ok(!work.includes(picture));
      assert.ok((await (await backEnd.fetch(`/faces/${face.code}`)).text()).includes("@alice"));
      const notices = await studio.mails();
      if (failure === "lost reply") {
        assert.deepEqual(notices, []);
        assert.equal((await stored()).state, "approved");
      } else {
        assert.deepEqual(notices.map(({ to, subject }) => [to, subject]), [["alice@example.com", block("studio.md", "信", 10)[0]]]);
        assert.ok(notices[0]!.text.includes(link));
      }
    });
  }

  test("a designer can replace their Threads account without relisting work", async () => {
    const alice = await designer();
    const bob = await designer("bob@example.com");
    const ids = [await submit(alice), await submit(alice)];
    for (const id of ids) assert.equal((await approve(id)).status, 303);
    await studio.mails();
    const { works, accounts } = await studio.stored();
    const urls = works.map(({ code }) => `/faces/${String(code)}`);
    assert.equal(new Set(urls).size, 2);
    const designerNumber = accounts.find((account) => account.threads === "alice")?.designer;
    assert.ok(designerNumber);
    const before = await listFile();
    assert.match(await page("/", alice), /href="\/account"/);
    assert.match(await page("/account", alice), /href="\/threads\/change"/);
    assert.equal((await changeThreads({}, "carol")).headers.get("Location"), "/login");
    assert.equal((await changeThreads(alice, "no_proof")).status, 400);
    assert.equal((await changeThreads(alice, "@BOB")).status, 409);
    assert.equal(await listFile(), before);

    const requested = await changeThreads(alice, " @CAROL ");
    assert.deepEqual([requested.status, requested.headers.get("Location")], [303, "/threads/change"]);
    assert.match(await page("/threads/change", alice), /我申請更換島民證明設計師的 Threads 帳號，代碼：[A-HJ-NP-Z2-9]{6}/);
    assert.match(await page("/account", alice), /<dd>@alice<\/dd>/);
    for (const url of urls) assert.match(await (await backEnd.fetch(url)).text(), />@alice<\/a>/);
    assert.equal(await listFile(), before);

    const queue = await review("/admin/registrations");
    assert.match(queue, /更換 Threads 帳號/);
    assert.match(queue, /原帳號：@alice/);
    assert.match(queue, /@carol/);
    assert.doesNotMatch(queue, /alice@example.com/);
    const request = await changeRequest(alice);
    await backEnd.faces.failWrites("before");
    try {
      assert.equal((await decideChange(request)).status, 503);
      assert.equal((await decideChange(request)).status, 409, "the approval code has been used");
      assert.equal(await listFile(), before);
      assert.match(await page("/account", alice), /<dd>@alice<\/dd>/);
      assert.match(await page("/threads/change", alice), /<input(?=[^>]*\svalue="@carol")(?=[^>]*\sreadonly)[^>]*>/i);
      assert.equal((await changeThreads(alice, "dora")).status, 409);
      assert.equal((await changeThreads(bob, "carol")).status, 409);
    } finally {
      await backEnd.faces.failWrites(false);
    }

    await backEnd.faces.failWrites("unconfirmed");
    let interrupted: string;
    try {
      const retry = await changeThreads(alice, "carol");
      assert.equal(retry.status, 503);
      assert.ok((await retry.text()).includes(block("studio.md", "錯誤訊息")[8]!));
      assert.match(await page("/account", alice), /<dd>@alice<\/dd>/);
      interrupted = await listFile();
      const byDesigner = rows(interrupted).filter(f => f.designer === designerNumber);
      assert.equal(byDesigner.length, rows(before).filter(f => f.designer === designerNumber).length);
      assert.ok(byDesigner.length >= 2 && byDesigner.every(f => f.credit === "@carol" && f.credit_url === "https://www.threads.com/@carol"));
    } finally {
      await backEnd.faces.failWrites(false);
    }

    const changed = await changeThreads(alice, "carol");
    assert.deepEqual([changed.status, changed.headers.get("Location")], [303, "/account"]);
    assert.match(await page("/account", alice), /<dd>@carol<\/dd>/);
    for (const url of urls) {
      const rendered = await backEnd.fetch(url);
      assert.equal(rendered.status, 200);
      assert.ok((await rendered.text()).includes(`<a href="/designers/${designerNumber}">@carol</a>`));
    }
    const designerPage = await backEnd.fetch(`/designers/${designerNumber}`);
    assert.equal(designerPage.status, 200);
    const portfolio = await designerPage.text();
    for (const url of urls) assert.ok(portfolio.includes(`href="${url}"`));
    assert.equal(await listFile(), interrupted, "retry recovers the public attribution without appending it twice");
    assert.equal((await studio.mails()).at(-1)?.to, "alice@example.com");
    await designer("alice@other.example");

    const beforeFirstListing = await listFile();
    assert.equal((await changeThreads(bob, "dora")).status, 303);
    assert.equal(await listFile(), beforeFirstListing);
    assert.equal((await decideChange(await changeRequest(bob))).status, 303);
    assert.equal((await studio.mails()).at(-1)?.to, "bob@example.com");
    assert.equal(await listFile(), beforeFirstListing, "no standalone attribution");
  });

  test("retrying a change cannot publish after proof withdrawal or overwrite a later change", async () => {
    const root = await publishG3(backEnd);
    const card = newCard();
    const otherCard = newCard();
    await mustSubmit(backEnd, await sub(backEnd, card, root, "threads:alice_retry"), "threads first");
    await mustSubmit(backEnd, await sub(backEnd, otherCard, root, "threads:alice_alt"), "threads first");
    const alice = await designer();
    assert.equal((await approve(await submit(alice))).status, 303);
    const before = await listFile();
    assert.equal((await changeThreads(alice, "alice_retry")).status, 303);
    const first = await changeRequest(alice);
    await backEnd.faces.failWrites("before");
    try {
      assert.equal((await decideChange(first)).status, 503);
    } finally {
      await backEnd.faces.failWrites(false);
    }
    try {
      await day(backEnd, 1);
      await mustSubmit(backEnd, await sub(backEnd, card, root), "threads withdraw");
      assert.equal((await changeThreads(alice, "alice_retry")).status, 400);
      assert.equal(await listFile(), before);

      const form = await page("/threads/change", alice);
      assert.match(form, /name="revision" value="2"/);
      assert.doesNotMatch(form, /readonly/i);
      assert.equal((await changeThreads(alice, "alice_alt")).status, 303);
      const second = await changeRequest(alice);
      await backEnd.faces.failWrites("before");
      try {
        assert.equal((await decideChange(second)).status, 503);
      } finally {
        await backEnd.faces.failWrites(false);
      }
      await day(backEnd, 2);
      await mustSubmit(backEnd, await sub(backEnd, otherCard, root), "threads withdraw");
      assert.equal((await changeThreads(alice, "alice_alt")).status, 400);
      await mustSubmit(backEnd, await sub(backEnd, card, root, "threads:alice_retry"), "threads refresh");
      assert.equal((await changeThreads(alice, "alice_retry")).status, 409);
      assert.equal(await listFile(), before);

      assert.equal((await changeThreads(alice, "bob")).status, 303);
      assert.equal((await decideChange(await changeRequest(alice))).status, 303);
      assert.equal((await changeThreads(alice, "alice_retry")).status, 303);
      assert.equal((await decideChange(await changeRequest(alice))).status, 303);
      const newer = await listFile();
      assert.equal((await changeThreads(alice, "bob", "2")).status, 409);
      assert.match(await page("/account", alice), /<dd>@alice_retry<\/dd>/);
      assert.equal(await listFile(), newer);
    } finally {
      await backEnd.setClock(START);
    }
  });

  test("requesting a change does not claim the name, and only a current confirmation can change attribution", async () => {
    const alice = await designer();
    const bob = await designer("bob@example.com");
    const before = await listFile();
    assert.equal((await changeThreads(alice, "carol")).status, 303);
    const original = await changeRequest(alice);
    assert.equal((await changeThreads(alice, "carol", undefined, "renew")).status, 303);
    const renewed = await changeRequest(alice);
    assert.notEqual(renewed.code, original.code);
    assert.equal((await decideChange(original)).status, 409);

    assert.equal((await changeThreads(alice, "carol", undefined, "cancel")).status, 303);
    assert.equal((await decideChange(renewed)).status, 409);
    assert.doesNotMatch(await page("/threads/change", alice), /id="registration-message"/);

    assert.equal((await changeThreads(alice, "carol")).status, 303);
    const rejected = await changeRequest(alice);
    assert.equal((await decideChange(rejected, "reject")).status, 303);
    assert.equal((await decideChange(rejected)).status, 409);
    assert.match(await page("/threads/change", alice), /我們已拒絕這次更換/);
    assert.equal((await changeThreads(alice, "carol", undefined, "cancel")).status, 303);

    try {
      assert.equal((await changeThreads(alice, "carol")).status, 303);
      const expiring = await changeRequest(alice);
      await setStudioClock(new Date(START.getTime() + 7 * 86_400_000));
      assert.equal((await decideChange(expiring)).status, 409);
      assert.match(await page("/threads/change", alice), /這組代碼已過期/);
      assert.equal((await changeThreads(alice, "carol", undefined, "renew")).status, 303);
      const competing = await changeRequest(alice);
      assert.equal((await changeThreads(bob, "carol")).status, 303);
      const winner = await changeRequest(bob);
      assert.equal(await listFile(), before);
      assert.equal((await decideChange(winner)).status, 303);
      assert.equal((await decideChange(competing)).status, 409);
      assert.match(await page("/account", alice), /<dd>@alice<\/dd>/);
      assert.match(await page("/threads/change", alice), /已由另一個設計師帳號確認/);
      assert.equal(await listFile(), before);
    } finally {
      await setStudioClock(START);
    }
  });

  test("proof withdrawn before the first confirmation does not reserve the new name", async () => {
    const root = await publishG3(backEnd);
    const card = newCard();
    await mustSubmit(backEnd, await sub(backEnd, card, root, "threads:alice_lapsed"), "threads first");
    const alice = await designer();
    const bob = await designer("bob@example.com");
    try {
      assert.equal((await changeThreads(alice, "alice_lapsed")).status, 303);
      const requested = await changeRequest(alice);
      const before = await listFile();
      await day(backEnd, 1);
      await mustSubmit(backEnd, await sub(backEnd, card, root), "threads withdraw");
      const declined = await decideChange(requested);
      assert.equal(declined.status, 409);
      assert.match(await declined.text(), /新帳號沒有有效的島民證明/);
      assert.equal(await listFile(), before);
      await day(backEnd, 2);
      await mustSubmit(backEnd, await sub(backEnd, card, root, "threads:alice_lapsed"), "threads refresh");
      assert.equal((await changeThreads(bob, "alice_lapsed")).status, 303);
      assert.equal((await decideChange(await changeRequest(bob))).status, 303);
    } finally {
      await backEnd.setClock(START);
    }
  });

  test("a write left pending by the old flow requires a code before retrying", async () => {
    const alice = await designer();
    assert.equal((await approve(await submit(alice))).status, 303);
    const before = await listFile();
    await studio.beforeThreadsChangesRequiredConfirmation("alice@example.com", "carol");
    assert.match(await page("/threads/change", alice), /<input(?=[^>]*\svalue="@carol")(?=[^>]*\sreadonly)[^>]*>/i);
    assert.equal((await changeThreads(alice, "dora")).status, 409);
    assert.equal((await changeThreads(alice, "carol")).headers.get("Location"), "/threads/change");
    const request = await changeRequest(alice);
    assert.equal(await listFile(), before);
    await backEnd.faces.failWrites("before");
    try {
      const confirmation = await decideChange(request);
      assert.equal(confirmation.status, 503);
      assert.match(await confirmation.text(), /更換結果尚未確認/);
    } finally {
      await backEnd.faces.failWrites(false);
    }
    await studio.failMail(true);
    const retry = await changeThreads(alice, "carol");
    assert.equal(retry.status, 502);
    assert.match(await retry.text(), /Threads 帳號已更換/);
    assert.match(await page("/account", alice), /<dd>@carol<\/dd>/);
    const number = (await studio.stored()).accounts[0]!.designer;
    assert.equal(rows(await listFile()).find(f => f.designer === number)?.credit, "@carol");
  });

  test("renaming a topic changes only the label text in the autosave fragment and editor", async () => {
    const alice = await designer();
    const path = (await uploadFile(studio, "/works", dark, { ...SAME, ...alice })).headers.get("Location")!;
    const save = async (revision: string) => {
      const response = await post(path, { revision, ink: "light", subject: "plants" }, { ...alice, Accept: "application/json" });
      assert.equal(response.status, 200);
      return (await response.json() as { subjects: string }).subjects;
    };
    const before = await save("1");
    assert.match(before, /value="plants" checked> 植物<\/label>/);
    assert.equal(await backEnd.faces.nameCategory("plants", `<b>花</b> & "葉" '芽'`), "done");
    try {
      const expected = before.replace("植物", "&lt;b&gt;花&lt;/b&gt; &amp; &#34;葉&#34; &#39;芽&#39;");
      // Compare the entire fragment that applySavedPreview inserts, including every tag.
      assert.equal(await save("2"), expected);
      assert.ok((await page(path + "/submit", alice)).includes(`id="work-subjects" tabindex="-1">${expected}</div>`));
    } finally {
      assert.equal(await backEnd.faces.nameCategory("plants", "植物"), "done");
    }
  });

  test("an empty new topic, renamed and closed between steps, governs both forms and relisting", async () => {
    const alice = await designer();
    const picture = await darkPicture();
    const path = (await uploadFile(studio, "/works", picture, { ...SAME, ...alice })).headers.get("Location")!;
    const at = "/admin" + path;
    const origin = `https://${ADMIN.host}`;
    await backEnd.setAccessCerts(certsOf(key));
    const headers = { "Cf-Access-Jwt-Assertion": await accessJwt(key, maintainerClaims(START)) };
    const toggle = async (code: string, open: string, status = 200) => {
      const changed = await backEnd.fetch(origin + "/admin/face-settings/category/submissions", {
        method: "POST", redirect: "manual", headers: { ...SAME, ...headers, Origin: origin, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ code, open }).toString(),
      });
      assert.equal(changed.status, status, await changed.text());
    };
    for (const code of ["politics", "official", "default", "curated"]) {
      assert.equal(await backEnd.faces.makeCategory(code, code), "done");
      await toggle(code, "yes", 400);
      assert.equal(await backEnd.faces.removeCategory(code), "done");
    }
    assert.equal(await backEnd.faces.makeCategory("birds", "鳥"), "done");
    assert.doesNotMatch(await page(path + "/submit", alice), /value="birds"/);
    await toggle("birds", "yes");
    assert.match(await page(path + "/submit", alice), /value="birds"> 鳥/);
    assert.equal((await post(path, [["ink", "light"], ["name", "百合"], ["subject", "birds"], ["subject", "plants"]], alice)).status, 303);
    assert.equal(await backEnd.faces.nameCategory("birds", "鳥類"), "done");
    assert.match(await page(path + "/submit", alice), /value="birds" checked> 鳥類/);
    await toggle("birds", "no");
    assert.deepEqual(await backEnd.faces.listForStudio({
      id: "9".repeat(32), code: null, name: "百合", threads: "alice", ink: "light", shade: "standard",
      designer: "ds-7k2q9fm4", categories: ["plants", "birds"], terms: TERMS_SHA256, picture,
    }), { came: "refused", why: "categories" });
    const send = () => post(path + "/submit", { ...AGREED, revision: "2" }, alice);
    const stale = await send();
    assert.equal(stale.status, 409);
    assert.ok((await stale.text()).includes(block("studio-topics.md", "分類提示")[2]!));
    await toggle("birds", "yes");
    assert.equal((await send()).status, 303);
    assert.match(await review(at), /value="birds" checked> 鳥類/);
    const accept = async () => post(at + "/approve", [["revision", "3"], ["code", "birds"], ["subject", "birds"], ["subject", "plants"]], await jwt());
    await toggle("birds", "no");
    assert.equal((await accept()).status, 409);
    assert.doesNotMatch(await review(at), /value="birds"/);
    await toggle("birds", "yes");
    assert.equal((await accept()).status, 303);
    const assigned = async () => (await backEnd.faces.now()).categories.filter(c => c.faces.includes("birds")).map(c => c.code);
    assert.deepEqual(await assigned(), ["plants", "birds"]);
    await toggle("birds", "no");
    await toggle("plants", "no");
    try {
      assert.deepEqual(await assigned(), ["plants", "birds"]);
      assert.equal(await backEnd.faces.takedown("birds"), "done");
      assert.equal(await backEnd.faces.unban("birds"), "authorization_required");
      assert.equal(await backEnd.faces.unban("birds", ["animals", "birds"]), "authorization_required");
      const form = await backEnd.fetch(origin + "/admin/faces/birds/relist", { headers, redirect: "manual" });
      assert.equal(form.status, 303);
      assert.equal(await backEnd.faces.unban("birds", ["animals"]), "authorization_required");
      assert.deepEqual(await assigned(), ["plants", "birds"]);
    } finally {
      await toggle("plants", "yes");
    }
  });

  test("no domain of the back end leads to the entrypoint", async () => {
    const was = await everything();
    for (const host of ["https://test.iamreal.tw", "https://test-app.iamreal.tw", `https://${ADMIN.host}`]) {
      for (const path of ["/list", "/ForStudio", "/ForStudio/list", "/ForStudio/listingStatus", "/ForStudio/topics", "/topics", "/listingStatus", "/for-studio/list", "/faces", "/api/v1/for-studio", "/api/v1/faces"]) {
        const res = await backEnd.fetch(`${host}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
        assert.ok(res.status >= 400, `${host}${path}: ${res.status}`);
      }
    }
    assert.deepEqual(await everything(), was);
  });

  test("a lost reply can be read by the owner and reviewer, even after unlisting, without replay or mail", async () => {
    const alice = await designer();
    const id = await submit(alice);
    const path = `/works/${id}`;
    const check = `/admin/works?status=${id}`;
    await studio.setBackEnd("throws");
    assert.equal((await approve(id)).status, 502);
    const kept = await studio.stored();
    const receipt = await deliverAfterTimeout(studio, backEnd, id, submitted.get(id)!);
    await studio.setBackEnd("real");
    const before = await everything();
    for (const html of [await page(path, alice), await review(check)]) {
      assert.ok(html.includes("首次上架") && html.includes("目前上架中。") && html.includes(`/faces/${receipt.code}`));
      assert.doesNotMatch(html, /\/(list|offering|delete)"|還沒上架的作品：1 件/);
    }
    assert.deepEqual(await everything(), before);
    assert.equal(await backEnd.faces.ban(receipt.code), "done");
    const after = await everything();
    const [, , contact, banned] = block("studio-hold.md", "設計師查看禁止使用");
    for (const html of [await page(path, alice), await review(check)]) {
      assert.match(html, /首次上架[\s\S]*禁止使用/);
      assert.doesNotMatch(html, /還沒上架的作品：1 件/);
      assert.doesNotMatch(html, /\/(list|offering|delete)"|查看公開卡面/);
    }
    // The reason is the designer's to read: the reviewer's page says only that the work is banned.
    assert.ok((await page(path, alice)).replace(/<[^>]+>/g, "").includes(contact!));
    const reviewed = await review(check);
    assert.ok(reviewed.includes(banned!) && !reviewed.includes(contact!) && !reviewed.includes("測試禁止使用的原因。"));
    const stale = await list(id);
    assert.equal(stale.status, 409);
    assert.match(await stale.text(), /首次上架[\s\S]*禁止使用/);
    assert.deepEqual(await everything(), after);
    assert.deepEqual((await studio.stored()).works, kept.works);
    assert.deepEqual(await studio.mails(), []);
    assert.equal((await studio.fetch(path, { headers: await designer("bob@example.com") })).status, 404);
    assert.equal((await disable("alice@example.com")).status, 303);
    assert.equal((await studio.fetch(path, { headers: alice })).headers.get("Location"), "/login");
    assert.doesNotMatch(await review(check), /首次上架/);
  });

  test("a designer stops and resumes offering a reviewed face, cannot resume ours, and account deletion leaves the public listing", async () => {
    const alice = await designer();
    const id = await submit(alice);
    assert.equal((await approve(id, { code: "alice-down" })).status, 303);
    const [notice] = await studio.mails();
    const picture = /https:\/\/test-data.iamreal.tw\/faces\/[^\s]+/.exec(notice?.text ?? "")?.[0];
    assert.ok(picture);
    const other = await designer("bob@example.com");
    const stopped = async () => (await backEnd.faces.now()).stopped.includes("alice-down");
    assert.equal((await offer(id, other, "stop", "1")).status, 404);
    assert.match(await page(`/works/${id}`, alice), /確認停止提供/);
    // The same form twice, as from a resend or a second tab, stops it once.
    const replies = await Promise.all([offer(id, alice, "stop", "1"), offer(id, alice, "stop", "1")]);
    assert.deepEqual(replies.map((response) => response.status), [303, 303]);
    assert.ok(await stopped());
    assert.deepEqual(await studio.mails(), []);
    assert.ok((await page(`/works/${id}`, alice)).includes(block("studio.md", "停止提供和恢復提供", 2)[0]!));
    // A form opened before the stop is stale; the page says the work changed.
    assert.equal((await offer(id, alice, "stop", "1")).status, 303);
    assert.equal((await offer(id, alice, "resume", "1")).status, 409);
    assert.equal((await offer(id, alice, "resume", "2")).status, 303);
    assert.ok(!await stopped());
    assert.equal(await backEnd.faces.changeOffering("alice-down", "stop"), "done");
    const ours = await page(`/works/${id}`, alice);
    assert.ok(ours.includes(block("studio.md", "停止提供和恢復提供", 3)[0]!));
    assert.doesNotMatch(ours, /確認恢復提供/);
    assert.equal((await offer(id, alice, "resume", "4")).status, 409);
    assert.ok(await stopped());
    assert.equal(await backEnd.faces.changeOffering("alice-down", "resume"), "done");
    assert.equal(await backEnd.faces.ban("alice-down"), "done");
    const [heading, , contact, banned] = block("studio-hold.md", "設計師查看禁止使用");
    const own = await page(`/works/${id}`, alice);
    for (const line of [`<h2>${heading}</h2>`, "<p>測試禁止使用的原因。</p>", contact!.replace("隱私權說明", `<a href="https://${VARS.STUDIO.site}/privacy">隱私權說明</a>`)]) assert.ok(own.includes(line), line);
    assert.doesNotMatch(own, /mailto:/);
    const outcome = await review(`/admin/works?listed=${id}`);
    assert.match(outcome, /首次上架/);
    assert.ok(outcome.includes(banned!) && !outcome.includes("測試禁止使用的原因。"));
    assert.doesNotMatch(outcome, /查看公開卡面/);
    const otherWork = await submit(alice);
    for (const path of ["/", `/works/${id}`, `/works/${otherWork}`]) {
      const html = await page(path, alice);
      if (path === "/") assert.doesNotMatch(html, /\/designers\//);
      assert.match(html, new RegExp(`已下架的作品[\\s\\S]*?href="/works/${id}"[\\s\\S]*?曾於 2026-11-20 上架`), path);
    }
    // Banned, its offering is not the designer's to change.
    assert.doesNotMatch(own, /\/offering"|停止提供/);
    assert.equal((await offer(id, alice, "stop", "5")).status, 409);
    const pictureKey = new URL(picture).pathname.slice(1);
    const checksum = pictureKey.slice("faces/".length, -".png".length);
    // No other face has this picture (#1688): banning its only code takes it out of the public bucket.
    const publicKeys = [pictureKey, facePageCopyKey(checksum), faceThumbnailKey(checksum)];
    for (const key of publicKeys) {
      assert.ok(!(await backEnd.files(key)).some((file) => file.key === key), key);
    }
    assert.equal((await studio.fetch(`/works/${id}`, { headers: other })).status, 404);
    // Lifted, the face is offered again, as before the ban, with no new authorization.
    await backEnd.setClock(new Date(START.getTime() + 1_000));
    assert.equal(await backEnd.faces.unban("alice-down"), "done");
    for (const key of publicKeys) assert.ok((await backEnd.files(key)).some((file) => file.key === key), key);
    const lifted = await page(`/works/${id}`, alice);
    assert.ok(lifted.includes("目前上架中。") && lifted.includes("確認停止提供") && !lifted.includes(contact!));
    const before = (await backEnd.faces.now()).faces.find((face) => face.code === "alice-down");
    const draft = await submit(alice);
    assert.equal((await deleteAccount(alice)).status, 303);
    const after = (await backEnd.faces.now()).faces.find((face) => face.code === "alice-down");
    assert.deepEqual(after, before);
    const kept = await studio.stored();
    assert.ok(!kept.accounts.some((account) => account.email === "alice@example.com"));
    assert.ok(!kept.works.some((work) => work.id === draft || work.id === id));
    assert.ok(!kept.pictures.some((part) => part.work === draft || part.work === id));
  });

  test("only the designer sees the current public proofs that chose a listed face", async () => {
    const alice = await designer();
    const id = await submit(alice);
    assert.equal((await approve(id, { code: "alice-usage" })).status, 303);
    await studio.mails();
    const other = await designer("bob@example.com");
    const otherId = await submit(other);
    assert.equal((await approve(otherId, { code: "other-usage" })).status, 303);

    await backEnd.setVerifier("stand-in");
    const root = await publishG3(backEnd);
    await day(backEnd, 0);
    const card = cardStarting(CARD_A);
    const { face_permit } = await mustSubmit(backEnd, await sub(backEnd, card, root, "threads:alice"), "threads first");
    const choose = async (face: string): Promise<void> => {
      const res = await backEnd.fetch("/api/v1/card-face", { method: "POST", body: JSON.stringify({ scope_string: TEST_SCOPE, scoped_id: card, face_permit, face }) });
      assert.equal(res.status, 200, await res.text());
    };
    const path = `/works/${id}`;
    const link = `<a href="https://test.iamreal.tw/p/${CARD_A}">@alice</a>`;
    const sees = async (count: number): Promise<void> => {
      const html = await page(path, alice);
      assert.ok(html.includes(`${count} 張島民證明正在用這張卡面`), html.match(/<section class="proof-uses">[\s\S]*?<\/section>/)?.[0]);
      assert.equal(html.includes(link), count === 1);
    };

    assert.equal(await backEnd.faces.setDefault("alice-usage"), "done");
    await sees(0);
    assert.equal(await backEnd.faces.setDefault(null), "done");
    await choose("alice-usage");
    await sees(1);

    await studio.asLegacyAccount("alice@example.com", true);
    const beforeConfirmation = await studio.fetch(path, { headers: alice });
    assert.deepEqual([beforeConfirmation.status, beforeConfirmation.headers.get("Location")], [303, "/"]);
    assert.doesNotMatch(await beforeConfirmation.text(), /proof-uses/);
    const completionPage = await page("/", alice);
    assert.match(completionPage, /補填 Threads 帳號/);
    assert.ok(!completionPage.includes(link));

    const confirmed = await studio.fetch("/threads", {
      method: "POST",
      headers: { ...SAME, ...alice, "Content-Type": "application/x-www-form-urlencoded" },
      body: "threads=%40alice",
    });
    assert.deepEqual([confirmed.status, confirmed.headers.get("Location")], [303, "/"]);
    await confirmRequest(alice);
    await sees(1);
    assert.ok((await (await backEnd.fetch(`/p/${CARD_A}`)).text()).includes("@alice"));
    assert.equal((await studio.fetch(path, { headers: other })).status, 404);
    assert.equal((await studio.fetch(path)).headers.get("Location"), "/login");
    assert.ok(!(await page(`/works/${otherId}`, other)).includes(link));
    for (const host of ["test.iamreal.tw", "test-app.iamreal.tw", ADMIN.host]) {
      const res = await backEnd.fetch(`https://${host}/api/v1/proofsUsingFace?face=alice-usage`, { redirect: "manual" });
      assert.ok(res.status >= 400, `${host}: ${res.status}`);
      assert.ok(!(await res.text()).includes(CARD_A));
    }
    await choose("other-usage");
    await sees(0);
    assert.ok((await page(`/works/${otherId}`, other)).includes(link));
    await choose("alice-usage");
    await day(backEnd, 1);
    await mustSubmit(backEnd, await sub(backEnd, card, root), "threads withdraw");
    await sees(0);
    assert.equal(await backEnd.faces.takedown("alice-usage"), "done");
    assert.doesNotMatch(await page(path, alice), /proof-uses|\/offering"/);
    assert.equal(await backEnd.faces.unban("alice-usage"), "authorization_required");
    assert.doesNotMatch(await page(path, alice), /proof-uses|\/offering"/);
  });
  test("a designer orders their listed works; the public page takes the order saved, and an order made of an old one is not saved (#1698)", async () => {
    const alice = await designer();
    for (const code of ["jia", "yi", "bing"]) assert.equal((await approve(await submit(alice), { code })).status, 303);
    const number = (await backEnd.faces.now()).faces.find((f) => f.code === "jia")!.designer!;
    const publicPage = async () => (await backEnd.fetch(`/designers/${number}`)).text();
    const faceLinks = (body: string) => [...body.matchAll(/href="\/faces\/([a-z]+)"/g)].map((match) => match[1]!);
    const publicOrder = async () => faceLinks(await publicPage());
    const recommendations = async () => faceLinks(await (await backEnd.fetch("/faces/yi")).text());
    const preview = async () => (await publicPage()).match(/property="og:image" content="([^"]+)"/)?.[1];
    const previewOf = async (code: string) => {
      const face = (await backEnd.faces.now()).faces.find((face) => face.code === code)!;
      return `https://${VARS.STUDIO.site}/face-img/${face.sha256}.png`;
    };
    const wall = await page("/?state=listed", alice);
    assert.doesNotMatch(wall.match(/<aside.*?<\/aside>/s)![0], /排列公開作品/);
    assert.match(wall, new RegExp(`href="/\\?state=listed&amp;arrange"[^>]*>${ORDER(0)[0]}</a>`));
    assert.equal((await studio.fetch("/order", { headers: alice })).headers.get("Location"), "/?arrange");

    const first = await page("/?state=listed&arrange", alice);
    assert.ok(first.includes(`<h2>${ORDER(0)[0]}</h2>`) && first.includes(ORDER(0)[1]!));
    assert.deepEqual(orderOf(first), ["jia", "yi", "bing"]);
    assert.deepEqual(await recommendations(), ["jia", "bing"]);
    assert.equal(await preview(), await previewOf("jia"));
    assert.ok(/value="jia down"[^>]*data-move="down"[^>]*>/.test(first) && /value="jia up"[^>]*hidden=""/.test(first), "the first has no way up");
    const [unsaved, , cancel] = ORDER(3);
    const cancelLabel = cancel!.slice(1, cancel!.indexOf("]"));
    assert.ok(!first.includes(`>${unsaved}<`));
    assert.match(first, new RegExp(`href="/\\?state=listed&amp;order=cancelled"[^>]*>${cancelLabel}</a>`));

    const moved = await post("/?state=listed&arrange", orderFields(first, [["move", "bing up"]]), alice);
    assert.equal(moved.status, 200);
    const draft = await moved.text();
    assert.deepEqual(orderOf(draft), ["jia", "bing", "yi"]);
    assert.ok(draft.includes(`>${unsaved}<`), "not saved yet");
    assert.match(draft, /value="bing up" aria-label="往上：[^"]+" autofocus=""/);
    assert.deepEqual(await publicOrder(), ["jia", "yi", "bing"], "a move saves nothing");
    assert.equal((await post("/?arrange", orderFields(draft, [["move", "jia up"]]), alice)).status, 400);
    const top = await (await post("/?state=listed&arrange", orderFields(draft, [["move", "bing up"]]), alice)).text();
    assert.match(top, /value="bing down" aria-label="往下：[^"]+" autofocus=""/, "at the top, the focus is on the button it still has");

    const cancelled = await page("/?state=listed&order=cancelled", alice);
    assert.deepEqual(orderOf(cancelled), []);
    assert.deepEqual(await publicOrder(), ["jia", "yi", "bing"], "cancel leaves the public order alone");

    const saved = await post("/?state=listed&arrange", orderFields(top, [["save", "yes"]]), alice);
    assert.equal(saved.status, 303);
    assert.equal(saved.headers.get("Location"), "/?state=listed&order=saved");
    const savedWall = await page(saved.headers.get("Location")!, alice);
    assert.ok(savedWall.includes(ORDER(4)[0]!) && savedWall.includes(`/designers/${number}`));
    assert.deepEqual(orderOf(savedWall), [], "saving exits arrange mode");
    const after = await page("/?arrange", alice);
    assert.deepEqual(orderOf(after), ["bing", "jia", "yi"]);
    assert.deepEqual(await publicOrder(), ["bing", "jia", "yi"]);
    assert.deepEqual(await recommendations(), ["bing", "jia"]);
    assert.equal(await preview(), await previewOf("bing"));

    // Another tab still has the first order: what it saves is not taken.
    const stale = await post("/?arrange", orderFields(first, [["save", "yes"]]), alice);
    assert.equal(stale.status, 409);
    const latest = await stale.text();
    assert.ok(latest.includes(ORDER(4)[1]!));
    assert.deepEqual(orderOf(latest), ["bing", "jia", "yi"], "the page has the order as it is now");
    assert.deepEqual(await publicOrder(), ["bing", "jia", "yi"]);

    assert.equal(await backEnd.faces.changeOffering("bing", "stop"), "done");
    const stopped = await page("/?arrange", alice);
    assert.ok(stopped.includes(ORDER(2)[0]!) && stopped.includes('name="hidden" value="bing"'));
    assert.deepEqual(orderOf(stopped), ["bing", "jia", "yi"], "stopping keeps its place");
    assert.deepEqual(await publicOrder(), ["jia", "yi"]);
    assert.deepEqual(await recommendations(), ["jia"]);
    assert.equal(await preview(), await previewOf("jia"));
    assert.equal(await backEnd.faces.ban("jia"), "done");
    assert.deepEqual(await publicOrder(), ["yi"]);
    assert.deepEqual(await recommendations(), []);
    assert.deepEqual(orderOf(await page("/?arrange", alice)), ["bing", "jia", "yi"], "a ban keeps its place");
    assert.equal(await backEnd.faces.changeOffering("yi", "stop"), "done");
    const none = await page("/", alice);
    assert.ok(none.includes('href="/?arrange"') && !none.includes(`/designers/${number}`), "the desk still allows arranging, and omits the unavailable public page");
    for (const code of ["yi", "bing"]) assert.equal(await backEnd.faces.changeOffering(code, "resume"), "done");
    assert.equal(await backEnd.faces.unban("jia"), "done");
    assert.deepEqual(await publicOrder(), ["bing", "jia", "yi"]);
    assert.deepEqual(await recommendations(), ["bing", "jia"]);
    assert.equal(await preview(), await previewOf("bing"));

    assert.equal((await approve(await submit(alice), { code: "ding" })).status, 303);
    const newListing = await post("/?arrange", orderFields(after, [["save", "yes"]]), alice);
    assert.equal(newListing.status, 409);
    assert.deepEqual(orderOf(await newListing.text()), ["bing", "jia", "yi", "ding"]);
    assert.deepEqual(await publicOrder(), ["bing", "jia", "yi", "ding"]);
    await studio.mails();
    const bob = await designer("bob@example.com");
    assert.ok((await page("/?arrange", bob)).includes(ORDER(4)[4]!), "nothing listed, nothing to order");
    assert.equal((await post("/?arrange", orderFields(after, [["save", "yes"]]), bob)).status, 409, "nobody saves an order of another's works");
    for (const fields of [[["previous", "jia"], ["save", "yes"]], [...orderFields(after, [["save", "yes"]]), ["move", "jia down"]], [...orderFields(after, []), ["save", "no"]], [...orderFields(after, [["save", "yes"]]), ["face", "BAD"]]] as [string, string][][]) {
      assert.equal((await post("/?arrange", fields, alice)).status, 400, JSON.stringify(fields));
    }
    assert.deepEqual(await publicOrder(), ["bing", "jia", "yi", "ding"]);

    assert.equal(await backEnd.faces.changeOffering("bing", "stop"), "done");
    const mixed = await page("/?arrange", alice);
    const adjusted = await (await post("/?arrange", orderFields(mixed, [["move", "bing down"]]), alice)).text();
    assert.deepEqual(orderOf(adjusted), ["jia", "bing", "yi", "ding"], "a designer can deliberately move a stopped work");
    assert.equal((await post("/?arrange", orderFields(adjusted, [["save", "yes"]]), alice)).status, 303);
    assert.deepEqual(await publicOrder(), ["jia", "yi", "ding"]);
    assert.equal(await backEnd.faces.changeOffering("bing", "resume"), "done");
    assert.deepEqual(await publicOrder(), ["jia", "bing", "yi", "ding"], "resuming uses the last saved slot");
  });
});

describe("with a stand-in for the back end", () => {
  let studio: TestStudio;
  const { start, post, designer, confirmRequest, submit, page, review, approve, list, disable, remove, stored } = pagesOf(() => studio);
  before(async () => void (studio = await startStudio(LIMITS)));
  after(() => studio?.close());
  beforeEach(async () => {
    await start();
    await studio.setBackEnd(null);
    await studio.askedOfBackEnd();
  });

  /** Approves a work while the back end gives no answer; what comes of it once the test releases one. In an object, or awaiting this would wait for it. */
  const approveAndWait = async (id: string, more: Record<string, string> = {}): Promise<Promise<Response>[]> => {
    await studio.setBackEnd("waits");
    const done = approve(id, more);
    while ((await studio.askedOfBackEnd()).length === 0) await new Promise((r) => setTimeout(r, 10));
    return [done];
  };

  test("old and unavailable services leave approved and listed works read-only, including stale forms", async () => {
    const alice = await designer();
    const listed = await submit(alice);
    assert.equal((await approve(listed)).status, 303);
    await studio.mails();
    const id = await submit(alice);
    await studio.setBackEnd("throws");
    assert.equal((await approve(id)).status, 502);
    await studio.askedOfBackEnd();
    const legacy = { came: "listed", code: "d-standin0", picture: "faces/old.png", at: "2026-12-05T00:00:00Z" };
    for (const reply of [undefined, legacy, { result: "written", first: legacy }, { result: "partial" }, { result: "processing" }]) {
      if (reply) {
        await studio.setBackEnd(null);
        await studio.setSettings({ REVIEW, TEST_STATUS: reply });
      }
      const detail = await page(`/works/${listed}`, alice);
      assert.ok(detail.includes(block("studio-publish.md", "發布結果")[1]!));
      for (const body of [await page(`/works/${id}`, alice), detail, await review(`/admin/works?status=${id}`)]) {
        assert.doesNotMatch(body, /\/(list|offering|delete)"|proof-uses|查看公開卡面|目前上架中/);
        assert.ok(body.includes(body === detail ? 'role="alert"' : 'role="status"'));
      }
      assert.equal((await list(id)).status, 502);
    }
    assert.ok((await page(`/works/${listed}`, alice)).includes(block("studio-publish.md", "發布結果")[1]!));
    assert.deepEqual(await studio.askedOfBackEnd(), []);
    assert.deepEqual(await studio.mails(), []);
  });

  test("a legacy account’s approved work can be retried after the designer confirms Threads", async () => {
    const alice = await designer();
    const id = await submit(alice);
    await studio.asLegacyAccount("alice@example.com", false);
    const blocked = await approve(id);
    assert.equal(blocked.status, 409);
    assert.match(await blocked.text(), /作品已通過審核。設計師的 Threads 帳號確認後，就可以上架。/);
    assert.equal((await stored()).state, "approved");
    assert.deepEqual(await studio.askedOfBackEnd(), []);
    const completed = await studio.fetch("/threads", {
      method: "POST", headers: { ...SAME, ...alice, "Content-Type": "application/x-www-form-urlencoded" },
      body: "threads=%40alice",
    });
    assert.equal(completed.status, 303);
    await confirmRequest(alice);
    assert.equal((await list(id)).status, 303);
    assert.equal((await stored()).state, "listed");
  });

  test("no answer, or a write that failed: the work stays approved and cannot be deleted; the review pages ask again with the same, and it is listed", async () => {
    const alice = await designer();
    const id = await submit(alice);
    await studio.setBackEnd("throws");
    const res = await approve(id, { code: "qx-night" });
    assert.equal(res.status, 502);
    assert.ok((await res.text()).includes("<h1>上架結果尚未確認</h1>"));
    assert.ok((await page(`/works/${id}`, alice)).includes(block("studio-publish.md", "發布結果")[1]!));
    await studio.setBackEnd({ came: "not_written" });
    assert.equal((await list(id)).status, 502);
    assert.deepEqual([(await stored()).state, (await studio.mails()).length], ["approved", 0]);
    assert.ok((await page(`/works/${id}`, alice)).includes(block("studio.md", "設計師的作品", 1).at(-1)!));
    const no = await remove(id, alice);
    assert.equal(no.status, 409);
    assert.ok((await no.text()).includes("這件作品已通過審核，不能刪除。"));
    assert.equal((await stored()).state, "approved");
    const works = await review(`/admin/works?status=${id}`);
    assert.ok(works.includes("現在沒有等待審核的作品。") && works.includes("<h2>已通過審核、待核對的作品</h2>") && works.includes(`action="/admin/works/${id}/list"`));

    await studio.setBackEnd(null);
    assert.equal((await list(id)).status, 303);
    const asked = await studio.askedOfBackEnd();
    assert.equal(asked.length, 3);
    assert.deepEqual(asked[1], asked[0]);
    assert.deepEqual(asked[2], asked[0]);
    const { picture, designer: number, id: asId, ...rest } = asked[0]!;
    assert.equal(asId, id);
    assert.deepEqual(rest, { code: "qx-night", name: "海棠花玻璃・夜晚", threads: "alice", ink: "light", shade: "standard", categories: ["plants"], terms: TERMS_SHA256 }, "and nothing else: no email, no link");
    assert.deepEqual([(await stored()).state, (await stored()).picture, number], ["listed", `faces/${picture}.png`, (await studio.stored()).accounts[0]!.designer]);
    assert.equal((await studio.mails()).length, 1);
    assert.ok(!(await review("/admin/works")).includes(`id="work-${id}"`));
    assert.equal((await list(id)).status, 409, "listed already");
    assert.equal((await remove(id, alice)).status, 409);
    assert.equal((await stored()).state, "listed");
    assert.equal((await studio.askedOfBackEnd()).length, 0);
  });

  test("the order that cannot be read or saved says so, keeps the moves and saves them when asked again; a lost reply is read back (#1698)", async () => {
    const alice = await designer();
    assert.equal((await approve(await submit(alice), { code: "jia" })).status, 303);
    const one = await page("/?arrange", alice);
    assert.deepEqual(orderOf(one), ["jia"]);
    assert.ok(!one.includes('name="move"'), "one work has nowhere to move");
    assert.equal((await approve(await submit(alice), { code: "yi" })).status, 303);
    await studio.setSettings({ REVIEW, TEST_ORDER_UNAVAILABLE: true });
    const unread = await studio.fetch("/?arrange", { headers: alice });
    assert.equal(unread.status, 503);
    assert.ok((await unread.text()).includes(ORDER(4)[3]!));
    await studio.setSettings({ REVIEW });
    const first = await page("/?arrange", alice);
    assert.deepEqual(orderOf(first), ["jia", "yi"]);
    const draft = await (await post("/?arrange", orderFields(first, [["move", "yi up"]]), alice)).text();

    await studio.setBackEnd("throws");
    const failed = await post("/?arrange", orderFields(draft, [["save", "yes"]]), alice);
    assert.equal(failed.status, 503);
    const kept = await failed.text();
    assert.ok(kept.includes(ORDER(4)[2]!));
    assert.deepEqual(orderOf(kept), ["yi", "jia"], "the moves are kept");
    await studio.setBackEnd(null);

    await studio.askedOfBackEnd();
    await studio.setSettings({ REVIEW, TEST_ORDER_LOST: true });
    const lost = await post("/?arrange", orderFields(kept, [["save", "yes"]]), alice);
    assert.equal(lost.status, 303);
    assert.deepEqual((await studio.askedOfBackEnd() as { method: string }[]).map((a) => a.method), ["changeOrder"]);
    await studio.setSettings({ REVIEW });
    assert.deepEqual(orderOf(await page("/?arrange", alice)), ["yi", "jia"]);
  });

  test("a stop whose reply is lost is read back once and answered as made", async () => {
    const alice = await designer();
    const id = await submit(alice);
    assert.equal((await approve(id)).status, 303);
    await studio.askedOfBackEnd();
    await studio.setSettings({ REVIEW, TEST_OFFER_LOST: true });
    const stopped = await post(`/works/${id}/offering`, { version: "1", action: "stop" }, alice);
    assert.equal(stopped.status, 303, await stopped.text());
    assert.deepEqual((await studio.askedOfBackEnd() as { method: string }[]).map(asked => asked.method), ["offer", "offeringStatus"]);
    await studio.setSettings({ REVIEW });
    assert.ok((await page(`/works/${id}`, alice)).includes(block("studio.md", "停止提供和恢復提供", 2)[0]!));
    assert.equal((await post(`/works/${id}/offering`, { version: "2", action: "resume" }, alice)).status, 303);
  });

  test("a usage list from a different listing is hidden when rechecking still disagrees", async () => {
    const alice = await designer();
    const id = await submit(alice);
    assert.equal((await approve(id)).status, 303);
    await studio.setSettings({ REVIEW, TEST_USAGE_AT: "2026-12-10T00:00:00Z" });
    const stale = await page(`/works/${id}`, alice);
    assert.doesNotMatch(stale, /proof-uses|id="copy-face"|\/offering/);
    assert.ok(stale.includes(block("studio-publish.md", "發布結果")[1]!));
  });

  test("an unavailable usage list is not zero, and recovery restores the public status", async () => {
    const alice = await designer();
    const id = await submit(alice);
    assert.equal((await approve(id, { code: "alice-empty" })).status, 303);
    const path = `/works/${id}`;
    const zero = block("studio.md", "誰選用了這張卡面")[1]!.replace("1", "0");
    const missing = block("studio.md", "誰選用了這張卡面", 1)[0]!;
    assert.ok((await page(path, alice)).includes(zero));
    await studio.setSettings({ REVIEW, TEST_USAGE_UNAVAILABLE: true });
    const noUsage = await page(path, alice);
    assert.ok(noUsage.includes(missing) && !noUsage.includes(zero));
    await studio.setSettings({ REVIEW });
    await studio.setBackEnd("throws");
    try {
      const unavailable = await page(path, alice);
      assert.ok(!unavailable.includes("proof-uses") && !unavailable.includes(zero));
      assert.doesNotMatch(unavailable, /查詢上架結果|重試下架/);
      assert.ok(unavailable.includes(block("studio.md", "作品的公開狀態")[2]!));
      assert.ok(!unavailable.includes(`action="${path}/offering"`));
    } finally {
      await studio.setBackEnd(null);
    }
    const recovered = await page(path, alice);
    assert.ok(recovered.includes(zero) && !recovered.includes(missing));
    assert.ok(recovered.includes(`action="${path}/offering"`));
  });

  test("the button that asks again pressed twice at once: one mail", async () => {
    const id = await submit(await designer());
    await studio.setBackEnd("throws");
    await approve(id);
    await studio.setBackEnd(null);
    assert.deepEqual((await Promise.all([list(id), list(id)])).map((r) => r.status).sort(), [303, 409]);
    assert.equal((await studio.mails()).length, 1);
  });

  test("the account is disabled while the back end lists the work: the page says that it is listed, and that nothing of it is kept here", async () => {
    const id = await submit(await designer());
    const [waits] = await approveAndWait(id);
    assert.equal((await disable("alice@example.com")).status, 303);
    await studio.setBackEnd({ release: { came: "listed", code: "d-standin0", picture: `faces/${"0".repeat(64)}.png`, at: "2026-12-05T00:00:00Z" } });
    const res = await waits!;
    assert.equal(res.status, 409);
    assert.ok((await res.text()).includes("作品已經上架，但設計師的帳號在上架的同時停用了"));
    assert.deepEqual([(await studio.stored()).works, await studio.mails()], [[], []]);
  });

  test("a refusal that comes late, after the work was refused, corrected and approved again, does not undo that", async () => {
    const id = await submit(await designer());
    const taken = { came: "refused", why: "code_taken" } as const;
    const [late] = await approveAndWait(id, { code: "taken" });
    await studio.setBackEnd(taken);
    assert.equal((await list(id)).status, 409);
    await studio.setBackEnd("throws");
    assert.equal((await approve(id, { revision: String((await stored()).revision), code: "other" })).status, 502);
    await studio.setBackEnd({ release: taken });
    assert.equal((await late!).status, 409);
    assert.deepEqual([(await stored()).state, (await stored()).code], ["approved", "other"]);
  });

  test("the mail cannot be sent: the work is listed all the same, and the page says the mail did not go", async () => {
    const id = await submit(await designer());
    await studio.failMail(true);
    const res = await approve(id);
    assert.equal(res.status, 502);
    const warning = await res.text();
    assert.ok(warning.includes("作品已經上架，但通知信沒有寄出。"));
    const back = /<a href="([^"]+)">回到清單<\/a>/.exec(warning)![1]!;
    const list = await review(back);
    assert.match(list, /「海棠花玻璃・夜晚」已上架。/);
    assert.match(list, /href="https:\/\/test.iamreal.tw\/faces\/d-standin0">查看公開卡面<\/a>/);
    assert.equal((await stored()).state, "listed");
  });

  test("each refusal has a sentence of its own or names the part that did not pass", async () => {
    const id = await submit(await designer());
    const whys = ["unlisted", "picture_taken", "contrast", "size", "crop", "credit", "official_only"] as const;
    for (const why of whys) {
      await studio.setBackEnd({ came: "refused", why } satisfies StudioListing);
      const res = await approve(id, { revision: String((await stored()).revision) });
      assert.equal(res.status, 409);
      const page = await res.text();
      assert.ok(page.includes(refusedSays(why)), why);
      if (why === "contrast") assert.ok(page.includes(block("studio-contrast.md", "固定帳號的對比")[9]!));
    }
    assert.equal(new Set(whys.map(refusedSays)).size, whys.length);
  });

  test("the listed works are not counted among the ten; the account's disabling deletes what is kept of them here", async () => {
    const alice = await designer();
    const id = await submit(alice);
    assert.equal((await approve(id)).status, 303);
    assert.ok((await page("/", alice)).includes("還沒上架的作品：0 件，最多 10 件。"));
    assert.equal((await disable("alice@example.com")).status, 303);
    const { works, pictures } = await studio.stored();
    assert.deepEqual([works, pictures], [[], []]);
  });
});
