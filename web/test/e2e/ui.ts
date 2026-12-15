// The whole card proof from the screen, in headless Chrome, against the back
// end: the Worker (worker/) in the local workerd, its test build, with test
// keys, a fake card behind a fake component, a fake MOICA for the mirror.
// Nothing real: no card, no PIN, no certificate, no MOICA key. No Go server
// is built or started; the one Go program here is iamreal-verify, which
// re-verifies what the Worker published.
//
//   node --experimental-strip-types test/e2e/ui.ts [1|2]
//
// In two halves, each with a back end, a component and a browser of its own,
// so that the workflow can run them at the same time (#1034,
// checks-browser.yml): the first is one card's days, to the proof log
// published and re-verified, then card proofs stopped, early access and too many people,
// each with cards of its own; the second is what else stops a card proof, the
// other cards, and the two other builds. The two take about as long on
// GitHub's runner (#1757). Without an argument, one after the other.
// Every step is in one of them (`run.half`, tools/run.ts). Of 6., the headers are looked
// at in the first; the connections, the windows and the storage in both, each
// of its own run.
//
// 1. Makes throwaway issuer keys (G2, G3), cards and CRLs (test/fixtures/).
// 2. Starts the Worker's test build (worker-site.ts, worker/test/harness.ts)
//    with those issuer keys, a fake MOICA, the test log (its platform
//    table: test-example and threads), and the page built in mode "test"
//    (vite.config.ts) as the files of its card proof page (Static Assets).
//    A small server in front of it stands in the place of the data domain:
//    it sends the CRL archive from the Worker's bucket, read-only.
// 3. Runs a fake component (fake-component.ts) on localhost, on a port the
//    system gives, before the page is built: the test build's component
//    address. Two runs at once, each in its own worktree, share no port.
// 4. Clicks through the steps like a cardholder (real mouse events,
//    cdp.ts; design/copy/card-proof.md): one card proof handles the card's
//    whole list of accounts (ADR-0017). With one card: a first declaration
//    of one platform; card proof again with nothing changed; a switch on
//    the day of the first (a switch like any other); 3 records today (step 4 keeps the list and
//    offers nothing but 回到開頭); a second platform added, with 上一步 back
//    and forth; a switch; one account withdrawn; the server finding 3
//    records today when the list is sent; everything withdrawn; an empty
//    list for a card that declares nothing (請至少填一個帳號); both declared
//    again; the third switch, which the server records as a switch where the
//    screen said nothing changes (the card's state changed on its way: the
//    screen tells the cardholder, kind_mismatch); a platform the page does
//    not know (the config without its row): the account kept in the list as
//    it is; then the Worker restarted: the fourth and fifth switches
//    recorded, step 4 saying none is left and refusing another account typed
//    anyway, and a sixth refused by the record rules (switch_limit). Along
//    the way: a submission that did not get through (再試一次), one the
//    server refused (its request ID on the screen); 回到開頭 and 取消 on steps 4 and 5, then card
//    proofs again on the same page with the same proof engine; step 3's
//    上一步; the PIN's wait running out; a window the browser blocked on each
//    of the three clicks; every case that stops before the PIN is asked,
//    each written under its item (and a platform table the page cannot
//    read); a card's state it cannot read; a wrong PIN, a locked card, a PIN
//    that is not sent; 確認卡片 pressed again while the card is confirmed;
//    the preview of a profile (a new tab, nothing else); 複製連結; after the
//    submission, your island proof with the server's list of faces: a face
//    pressed is the one chosen (several pressed in a row: the last), 看全部
//    and the page of faces, where one is only previewed until 換成這一張
//    (#1001), 換一張卡面 in place of the row for a card that had an account
//    (#1002), 分享到 Threads and 下一步 pressed before it was
//    sent, the link shared with the version of the face on the screen, a
//    face not chosen, nothing sent when none is pressed, and a permit that
//    is over; then hang it
//    when an account is new or changed, and the card's page in the same
//    tab, straight from step 5 when everything is withdrawn. The
//    card's records fall on several days: the Worker's clock (its test
//    build's) and the page's (Date.now) move ahead together, and the fake
//    MOICA publishes a CRL each day, fetched by the Worker's mirror.
// 5. Has the Worker publish the proof log as it does when the date changes,
//    and re-verifies everything it wrote with iamreal-verify:
//    every record valid, the kinds those the screens showed, the card's list
//    the one the steps after the submission showed last. Then other cards: two cards declaring the
//    same account (還有別的卡片也宣告了), an answer whose kinds cannot be read
//    (the sentence that says so), and an answer lost after the server appended the
//    record (challenge_used, then the card's state shows the list); a
//    platform table with Threads only (steps 5 and 7 name the one platform).
// 6. Checks the response headers, that the page runs without cross-origin isolation,
//    that no Content-Security-Policy was violated, that the page and its
//    workers connected to nothing but their own origin (the component's
//    window aside), and that the browser's storage holds the CRL numbers
//    and nothing else; that the PIN is in no field, attribute, storage or
//    global after it was used, and neither are the name, the certificates
//    and the card's signatures once a card proof was left.
// 7. Opens the production build at step 1 (nothing clicked): it knows
//    Threads only, so step 1 names the one platform.
// 8. Opens the test site's build (mode "testsite") at step 1, served by a
//    Worker as a deploy serves it: the mark of a test log above the
//    page, the test site's headers, nothing asked of MOICA's component.
//
// The browser resolves no host name but localhost and 127.0.0.1
// (--host-resolver-rules): the preview's new tab, on the platform's
// address, gets no further than its name.
//
// This file is the entry: it loads the files below one after the other, each
// when the one before is done, and that order is the order of the test.
//   tools/     what the steps share: the run, the cards, the Worker, the
//              browser, the day, what is on the screen, a card proof from
//              step 1 (tools/proof.ts), the checks of what comes after
//   sections/  the steps, a file a section: each starts from what the ones
//              before it left (the card's records, the day), and begins
//              with the half and the day it is in when they change

import { fork } from "node:child_process";
import { once } from "node:events";
import type { Browser } from "./cdp.ts";
import { HALF, check, checkpoint } from "./tools/run.ts";

// CDP has its own deadlines. A stalled local Worker, synchronous fixture
// build or shutdown can also stop the run, even blocking Node's event loop.
// Give each phase of half 2 a hard deadline in a separate process.
if (HALF === "2" && !process.send) {
  const group = process.platform !== "win32";
  const child = fork(new URL(import.meta.url), [HALF], { detached: group });
  let phase = "starting the test runner";
  const stop = () => {
    if (!group || !child.pid) return child.kill("SIGKILL");
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
    }
  };
  const timer = setTimeout(() => {
    console.error(`test:ui:2 timed out after 300 s in ${phase} (pid ${child.pid})`);
    stop();
  }, 300_000);
  child.on("message", message => {
    if (typeof message === "string") {
      phase = message;
      timer.refresh();
    }
  });
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  const [status, signal] = await once(child, "exit");
  clearTimeout(timer);
  if (signal) console.error(`test:ui:2 stopped in ${phase} (${signal})`);
  process.exit(status ?? 1);
}

/** Each half runs one build check. Neither needs a card or a proof. */
async function checkBuild(browser: Browser): Promise<void> {
  const build = HALF === "1" ? await import("./sections/production-build.ts") : await import("./sections/test-site-build.ts");
  console.log(`\n== ${build.name}`);
  checkpoint(build.name);
  try {
    await build.checkBuild(browser);
  } catch (e) {
    check(false, `${build.name}: ${e instanceof Error ? e.stack : String(e)}`);
  }
}

await import("./tools/copy.ts");
checkpoint("generating fake cards");
await import("./tools/cards.ts");
checkpoint("building and starting the local site");
await import("./tools/server.ts");
checkpoint("opening Chrome");
await import("./tools/browser.ts");
await import("./tools/days.ts");
await import("./tools/counts.ts");
await import("./tools/screen.ts");
await import("./tools/steps.ts");
await import("./tools/accounts.ts");
await import("./tools/screenshots.ts");
await import("./tools/intercept.ts");
await import("./tools/try-step.ts");
await import("./tools/turned-away.ts");
await import("./tools/done.ts");
await import("./tools/faces.ts");
await import("./tools/proof.ts");
await import("./sections/first-proof.ts");
await import("./sections/second-platform.ts");
await import("./sections/withdrawal.ts");
await import("./sections/recorded-as-switch.ts");
await import("./sections/unknown-platform.ts");
await import("./sections/same-page.ts");
await import("./sections/worker-restarted.ts");
await import("./sections/late-switches.ts");
await import("./sections/proof-log-published.ts");
await import("./sections/after-the-pin.ts");
await import("./sections/confirm-pressed-again.ts");
await import("./sections/stops-before-pin.ts");
await import("./sections/other-cards.ts");
await import("./sections/threads-only.ts");
await import("./sections/stopped-taking-card-proofs.ts");
await import("./sections/early-access.ts");
await import("./sections/too-many-people.ts");
await import("./sections/storage.ts");
await import("./sections/older-crl.ts");
await import("./sections/connections.ts");
await import("./sections/opened-by-another-site.ts");
await checkBuild((await import("./tools/browser.ts")).browser);
checkpoint("closing Chrome and local servers");
await import("./sections/the-end.ts");

export {};
