import { test } from "node:test";
// One page load: 取消, 上一步 and the PIN's wait, then a card proof.

import { VISIT_ID_KEY } from "iamreal-protocol/counts.ts";
import { sleep } from "../cdp.ts";
import { check, PIN, IDLE_MS, EXAMPLE_NAME, THREADS_NAME } from "../tools/run.ts";
import { C, A, at, K } from "../tools/copy.ts";
import { main } from "../tools/cards.ts";
import { PAGE } from "../tools/server.ts";
import { browser, page } from "../tools/browser.ts";
import { componentCount, challengeCount } from "../tools/counts.ts";
import { step, waitStep, buttons, messageText, whereText, stepLine } from "../tools/screen.ts";
import { readCard, items, readListShown, lastCardProofGone, pinGone } from "../tools/steps.ts";
import { typeRows, waitConfirm } from "../tools/accounts.ts";
import { screenshot } from "../tools/screenshots.ts";
import { tryStep } from "../tools/try-step.ts";
import { backAtTheBeginning, toAccounts, toRead, finish } from "../tools/proof.ts";

// From here to the card proof after the PIN's wait ran out, one page load: 取消, 上一步 and
// the wait start the next card proof on the same page, with the same proof engine (ADR-0013).
const crsG1 = "/crs/bn254_g1_compressed_2p18.dat";
let samePage: { timeOrigin: number; crsFetches: number } | null = null;
const crsFetchCount = () => browser.requests.filter((r) => r.url.endsWith(crsG1)).length;

// Re-enable in #1323 when the browser can submit a SHA-256 scoped-ID proof.
await test.skip("back from the card's page: the beginning, with nothing of the card proof that was done", async () => {
  check((await page.eval<string>("location.pathname")).startsWith("/p/"), "the last card proof left the tab on the card's page");
  await page.eval("history.back()");
  await page.waitFor(`location.href === ${JSON.stringify(PAGE)} || null`, "the card proof page again");
  await backAtTheBeginning("back from the card's page");
  const visit = () => page.eval<string | null>(`sessionStorage.getItem(${JSON.stringify(VISIT_ID_KEY)})`);
  check((await visit()) === null, "back from the card's page: its visit ID is taken away (ADR-0039)");
  // This Chrome may have loaded the page again or kept it whole. A page kept whole is loaded again by itself: the event the
  // browser then sends it, sent here.
  const crsFetches = crsFetchCount();
  await page.eval(`(() => {
    window.__kept = true;
    sessionStorage.setItem(${JSON.stringify(VISIT_ID_KEY)}, "0123456789abcdef0123456789abcdef");
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  })()`);
  await page.waitFor(`window.__kept === undefined && !!${step("before")}`, "the page loaded again");
  check((await visit()) === null, "a page the browser kept whole: loaded again, the visit ID of the page between taken away");
  for (let i = 0; i < 100 && crsFetchCount() === crsFetches; i++) await sleep(100);
});

await tryStep("取消 on step 4", async () => {
  const crsFetches = crsFetchCount();
  await toAccounts();
  samePage = { timeOrigin: await page.eval<number>("performance.timeOrigin"), crsFetches };
  const signs = componentCount("MakeSignature");
  const challenges = challengeCount();
  await page.clickButton(C.common.cancel);
  await backAtTheBeginning("取消 on step 4");
  await sleep(500);
  check(componentCount("MakeSignature") === signs && challengeCount() === challenges, "取消 on step 4: no second signature, no challenge");
});

await tryStep("step 3's 上一步: step 2 again, the card read again", async () => {
  await toRead();
  check((await readCard()).done, "read");
  await page.clickButton(C.common.next);
  await waitStep("pin", "step 3");
  await page.type("#pin", PIN);
  const reads = componentCount("GetUserCert");
  const signs = componentCount("MakeSignature");
  await page.clickButton(C.common.back);
  await waitStep("read", "step 2 again");
  const list = await items("read");
  check(list.every((i) => i.state === "") && (await buttons()).some((b) => b.text === C.read.read_card && !b.disabled), "step 2 again: nothing read, 讀取卡片 can be pressed");
  check(!(await readListShown()), "step 2 again: the list is not on the screen until 讀取卡片 is pressed");
  await lastCardProofGone("step 3's 上一步", main);
  check((await readCard()).done, "read again");
  check(componentCount("GetUserCert") === reads + 1 && componentCount("MakeSignature") === signs, "the card read again; nothing signed");
  await page.clickButton(C.common.next);
  await waitStep("pin", "step 3 again");
  check(await pinGone(), "step 3 again: the PIN field is empty");
  // Back to step 1 for the next case: step 3's back, step 2's back.
  await page.clickButton(C.common.back);
  await waitStep("read", "step 2");
  await page.clickButton(C.common.back);
  await backAtTheBeginning("上一步 to step 1");
});

await tryStep("the PIN's wait runs out: back to step 1", async () => {
  await toAccounts({ samePage: true });
  const signs = componentCount("MakeSignature");
  await page.clickButton(A.refresh);
  await waitConfirm();
  const t0 = Date.now();
  await waitStep("before", "step 1, after the wait", IDLE_MS + 15_000);
  const waited = Date.now() - t0;
  const m = await messageText();
  check(m === C.before.idle, `back to step 1 after ${Math.round(waited / 1000)} s: "${m}"`);
  check((await whereText()).includes(stepLine(1)), "the wait ran out: 第 1 步");
  await screenshot("idle-1-before");
  check(await pinGone(), "the wait ran out: the PIN is nowhere on the page");
  await lastCardProofGone("the wait ran out", main);
  check(componentCount("MakeSignature") === signs, "no second signature");
});

// Re-enable in #1323 when the browser can submit a SHA-256 scoped-ID proof.
await test.skip("the same page after 取消, 上一步 and the wait: a card proof", async () => {
  const state = await toAccounts({ samePage: true });
  if (state.mode === "fill") {
    await typeRows({ threads: "alice" });
    await page.clickButton(C.common.next);
  } else {
    await page.clickButton(A.refresh);
  }
  await waitConfirm();
  let load = { timeOrigin: 0, engineStarts: 0 };
  await finish({
    last: async () => {
      load = await page.eval(`({ timeOrigin: performance.timeOrigin, engineStarts: performance.getEntriesByName("iamreal:engine_engine_total").length })`);
    },
    label: "refresh, same page",
    button: C.confirm.button_refresh,
    card: [
      [EXAMPLE_NAME, "a-b"],
      [THREADS_NAME, at("dave")],
    ],
    record: [
      [EXAMPLE_NAME, "a-b", [K.unchanged]],
      [THREADS_NAME, at("dave"), [K.unchanged]],
    ],
  });
  // One page load, one proof engine: the CRS was fetched once, the engine started once.
  check(
    samePage !== null && load.timeOrigin === samePage.timeOrigin && crsFetchCount() === samePage.crsFetches + 1 && load.engineStarts === 1,
    `one page load, one proof engine: CRS fetched ${crsFetchCount() - (samePage?.crsFetches ?? 0)} time(s), engine started ${load.engineStarts} time(s)`,
  );
});
