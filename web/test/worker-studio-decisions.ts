// Run with --demo to rehearse in an isolated Chrome profile against the test Worker.
import assert from "node:assert/strict";
import { block } from "../../worker/test/copy.ts";
import { ALICE, BOB, REVIEW_TIME, register, requestRegistration, withStudio, type StudioBrowser } from "./worker-studio-browser.ts";

const demo = process.argv.includes("--demo");
const registrations = "/admin/registrations";
const designers = "/admin/designers";
const action = (name: string) => `[data-decision="${name}"]`;
const submit = "#decision button[type=submit]";
const retry = ".decision-result + button";
const [, changeTitle, , , , unknown, , unread, refreshed, confirmed, , disabled] = block("studio.md", "設計師帳號處理", 3);
const [stale, notMailed] = block("studio.md", "Threads 帳號確認清單", 2);

async function seed(ctx: StudioBrowser) {
  const { studio, ORIGIN } = ctx;
  const cookie = await register(ctx, ALICE);
  const change = await studio.fetch(ORIGIN + "/threads/change", {
    method: "POST", headers: { Cookie: cookie, Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ threads: "alice_new", revision: "0", action: "request" }).toString(),
  });
  assert.equal(change.status, 303);
  await studio.setClock(new Date(REVIEW_TIME.getTime() + 60000));
  await requestRegistration(ctx, BOB);
  await studio.setClock(new Date(REVIEW_TIME.getTime() + 120000));
  await requestRegistration(ctx, { threads: "alice_art", email: "alice+art@example.com" });
}

await withStudio(demo ? "worker-studio-rehearsal" : "worker-studio-decisions", async ctx => {
  const { studio, browser, page, ORIGIN, reviewerHeaders, width, shot, sideways, keyPress } = ctx;
  await seed(ctx);
  await page.send("Network.setExtraHTTPHeaders", { headers: reviewerHeaders });
  await page.goto(ORIGIN + registrations);
  if (demo) {
    console.log("Local review with fake accounts. Press Enter to close Chrome and discard the data.");
    await new Promise(resolve => process.stdin.once("data", resolve));
    process.stdin.pause();
    return;
  }

  async function screenshots(name: string) {
    for (const w of [1440, 390]) {
      await width(w, w === 390 ? 844 : 900);
      assert.equal(await sideways(), 0, name);
      assert.ok(await page.eval("!document.querySelector('dialog[open]') || document.querySelector('dialog').scrollWidth <= document.querySelector('dialog').clientWidth"));
      await shot(`${name}-${w}.png`, w);
    }
  }
  const expect = (text: string) => page.waitFor(`document.querySelector("#review-list").innerText.includes(${JSON.stringify(text)})`, text, 8000);
  const decide = async (which: string) => {
    await page.click(action(which));
    await page.click(submit);
  };
  assert.ok(!(await page.text("main")).includes("@example.com"));
  await screenshots("registrations");
  const [studioName, back] = block("admin.md", "設計師後台導覽");
  assert.ok((await page.text(".place")).includes(studioName!));
  await page.click(".side .menu");
  assert.equal(await page.text('.side a[href="https://test-admin.iamreal.tw/admin/"][rel=noreferrer]'), back);
  assert.equal(await page.eval("document.querySelector('.side [aria-current]').pathname"), registrations);
  await screenshots("navigation");
  await page.click(".side .menu");
  await page.eval(`document.querySelector('${action("change")}').focus()`);
  await keyPress("Enter", 13);
  assert.equal(await page.text("#decision-title"), changeTitle);
  assert.ok(await page.eval("document.activeElement.matches('#decision .quiet')"));
  await screenshots("change");
  await keyPress("Escape", 27);
  assert.ok(await page.eval(`document.activeElement.matches('${action("change")}')`));
  await decide("change");
  await expect(confirmed!);
  assert.equal((await studio.mails()).length, 1);

  // A rejection reaches the Worker but Chrome loses the reply.
  const refused = await page.text(".decisions li:has([data-decision=reject]) h2");
  const oldCode = await page.text(".decisions li:has([data-decision=reject]) strong");
  const reject = ORIGIN + registrations + "/reject";
  await page.send("Fetch.enable", { patterns: [{ urlPattern: reject, requestStage: "Response" }] });
  const paused = new Promise<string>(resolve => {
    const off = browser.on((method, params, session) => {
      if (session === page.sessionId && method === "Fetch.requestPaused") {
        off();
        resolve(params.requestId);
      }
    });
  });
  await page.click(action("reject"));
  await screenshots("reject");
  await page.click(submit);
  await page.waitFor("document.querySelector('#decision button[type=submit]').disabled", "locked submission", 5000);
  await keyPress("Enter", 13);
  await page.send("Fetch.failRequest", { requestId: await paused, errorReason: "Failed" });
  await page.send("Fetch.disable");
  await expect(unknown!);
  await screenshots("unknown");
  await page.send("Network.setBlockedURLs", { urls: [ORIGIN + registrations] });
  await page.click(retry);
  await expect(unread!);
  assert.ok((await page.text("#review-list")).includes(refused));
  await page.send("Network.setBlockedURLs", { urls: [] });
  await page.click(retry);
  await expect(refreshed!);
  await screenshots("recheck");
  const previous = await page.text(".previous");
  assert.ok(previous.includes(refused) && previous.includes(oldCode), "the previous target and code remain available for comparison");
  assert.equal(await page.eval("document.querySelectorAll('.previous [data-decision]').length"), 0);
  await page.click(".previous button");
  assert.ok(!(await page.text("#review-list")).includes(refused));
  assert.equal(browser.requests.filter(r => r.url === reject && r.method === "POST").length, 1);
  assert.deepEqual(await studio.mails(), []);

  await studio.failMail(true);
  await page.click(action("register"));
  await screenshots("register");
  await page.click(submit);
  await expect(notMailed!);
  await expect(block("studio.md", "Threads 帳號確認清單", 1)[0]!);
  await screenshots("not-mailed");
  await studio.failMail(false);
  await page.click('.review-lists a[href="/admin/designers"]');
  await page.waitFor("location.pathname === '/admin/designers' && document.querySelector('.side [aria-current]')?.pathname === location.pathname", "the sidebar follows the studio list");
  assert.ok((await page.text("main")).includes("@alice_new"));
  await screenshots("designers");
  await page.click('form:has(input[value="alice@example.com"]) button');
  await screenshots("disable");
  await page.click("#decision input");
  await keyPress("Escape", 27);
  await page.click('form:has(input[value="alice@example.com"]) button');
  assert.ok(await page.eval("!document.querySelector('#decision input').checked"));
  await keyPress("Escape", 27);

  // Return focus to the outcome near the original row, not the top of a long list.
  for (let i = 0; i < 10; i++) {
    await requestRegistration(ctx, { threads: "alice_" + i, email: "alice+" + i + "@example.com" });
  }
  await page.goto(ORIGIN + designers);
  const at = (n: number) => `form:has(input[value="alice+${n}@example.com"]) button`;
  await page.click(at(5));
  await page.click("#decision input");
  await page.click(submit);
  await expect("alice+5@example.com　" + disabled);
  await keyPress("Tab", 9);
  assert.ok(await page.eval(`document.activeElement.matches('${at(6)}')`));
  await keyPress("Enter", 13);
  await page.click("#decision input");
  await page.click(submit);
  await expect("alice+6@example.com　" + disabled);
  assert.ok(await page.eval("scrollY > 0 && document.activeElement.matches('.decision-result')"));
  assert.equal(await page.eval(`document.querySelectorAll('input[value="alice+6@example.com"]').length`), 0);

  await keyPress("Tab", 9);
  assert.ok(await page.eval(`document.activeElement.matches('${at(7)}')`), "the result does not displace the next row");
  await studio.setClock(new Date(REVIEW_TIME.getTime() + 8 * 86400000));
  await requestRegistration(ctx, { threads: "alice_test", email: "alice+test@example.com" });
  await page.goto(ORIGIN + registrations);
  const code = await page.text(".facts strong");
  await studio.setClock(new Date(REVIEW_TIME.getTime() + 16 * 86400000));
  await decide("register");
  await expect(stale!);
  assert.equal(await page.text(".facts strong"), code);
  assert.equal(await page.eval("document.querySelectorAll('[data-decision]').length"), 0);
  await page.click(retry);
  await expect(block("studio.md", "Threads 帳號確認清單", 1)[0]!);
  // Confirming the later of two requests for one name retires both rows.
  for (const [i, threads] of ["alice_same", "alice_same", "alice_next"].entries()) {
    await studio.setClock(new Date(REVIEW_TIME.getTime() + 17 * 86400000 + i * 60000));
    await requestRegistration(ctx, { threads, email: "alice+same" + i + "@example.com" });
  }
  await page.goto(ORIGIN + registrations);
  await page.click(".decisions li:nth-child(2) [data-decision=register]");
  await page.click(submit);
  await expect(confirmed!);
  assert.equal(await page.eval("document.querySelectorAll('.decisions form').length"), 1);
  await keyPress("Tab", 9);
  assert.ok(await page.eval("document.activeElement.matches('form:has(input[value=alice_next]) [data-decision=register]')"), "the next request is still reachable when two rows leave");
  console.log("ok    Studio review, keyboard, notification failure, expiry and lost response");
}, !demo);
