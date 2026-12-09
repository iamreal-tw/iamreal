// Day 0: a first declaration, the page's headers, a card proof with nothing changed, a switch, 3 records today.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { COPY, fill } from "../../../src/ui/copy.ts";
import { sleep } from "../cdp.ts";
import { OPENER_HEADERS, TEST_SITE_CONTENT_SECURITY_POLICY } from "../headers.ts";
import { check, EXAMPLE, EXAMPLE_NAME, THREADS, THREADS_NAME, inThisHalf, web } from "../tools/run.ts";
import { A, C, at, K, count } from "../tools/copy.ts";
import { main, DAILY_LIMIT } from "../tools/cards.ts";
import { component, PAGE_ORIGIN, PAGE } from "../tools/server.ts";
import { today } from "../tools/days.ts";
import { page, previews, browser, windowCalls, threadsUrl } from "../tools/browser.ts";
import { componentCount, challengeCount } from "../tools/counts.ts";
import { blockedClick, messageText, step, whereText, stepLine } from "../tools/screen.ts";
import { rowsOnScreen, typeRows, waitConfirm, type AccountsSeen, openEdit, waitAccounts } from "../tools/accounts.ts";
import { screenshot } from "../tools/screenshots.ts";
import { rewrite } from "../tools/intercept.ts";
import { CARD_PROOF_FLOW_PAUSE } from "../skip-flow.ts";
import { tryStep, tryRecordStep } from "../tools/try-step.ts";
import { hangActions } from "../tools/done.ts";
import { chooseFaces } from "../tools/faces.ts";
import { toAccounts, toAccountsWithPrior, checkAccountsNotes, checkRows, checkConfirm, finish, checkDeclared, lastLine, backAtTheBeginning } from "../tools/proof.ts";

component.card = main.spec();

// Day 0 -----------------------------------------------------------------------------

await tryStep("a first declaration of one platform (a wrong PIN first; a blocked window on each click; an empty list; the formats; the preview)", async () => {
  const st = await toAccounts({ wrongPinFirst: true, blockClicks: true, screenshots: "first" });
  check(JSON.stringify(st.lead) === JSON.stringify([A.none_yet, A.fill_one]), `step 4: ${JSON.stringify(st.lead)}`);
  checkAccountsNotes("first", st, "never");
  checkRows("first", st.rows, { [EXAMPLE]: [EXAMPLE_NAME, "", [A.row_unused]], [THREADS]: [THREADS_NAME, "", [A.row_unused]] });
  check(st.buttons.filter((b) => b === A.preview).length === 1, "預覽個人檔案 on the Threads row only (no public page for the other)");
  // Nothing typed: the list is empty and the card declares nothing.
  const signs = componentCount();
  // One challenge for each reading of the card so far (two: the wrong PIN ended the first card proof).
  const challenges = challengeCount();
  await page.clickButton(C.common.next);
  check((await messageText()) === A.need_one && (await page.eval<boolean>(`!!${step("accounts")}`)), `下一步 with no account: "${await messageText()}"`);
  await screenshot("first-4-accounts-need-one");
  // The preview: a name not in the format opens nothing; a good one opens the profile in a new tab.
  const tabs = previews.length;
  await page.type(`#account-${THREADS}`, "al ice");
  await page.clickButton(A.preview);
  await sleep(500);
  const why = (await rowsOnScreen()).find((r) => r.platform === THREADS)!.why;
  check(why === COPY.formats.threads && previews.length === tabs, `preview of an account not in the format: the hint under the row, nothing opened ("${why}")`);
  await screenshot("first-4-accounts-format");
  await page.eval(`document.querySelector('#account-${THREADS}').value = ""`);
  await page.type(`#account-${THREADS}`, "@Alice");
  const requests = browser.requests.length;
  const calls = windowCalls.length;
  await page.clickButton(A.preview);
  for (let i = 0; i < 100 && previews.length === tabs; i++) await sleep(50);
  // The new tab itself does not load under this test's DevTools (it holds every new tab; a
  // noopener tab is not let go even for a local address, tried), so the call is what is checked.
  const call = windowCalls.slice(calls);
  check(
    JSON.stringify(call) === JSON.stringify([{ url: threadsUrl("alice"), name: "_blank", features: "noopener,noreferrer", opened: false }]),
    `the preview: window.open of the profile's page, a new tab, noopener and noreferrer ${JSON.stringify(call)}`,
  );
  check(previews.length === tabs + 1, `the preview opened a tab that cannot reach this page (${previews.length - tabs} tab)`);
  check((await page.eval<boolean>(`!!${step("accounts")}`)) && (await rowsOnScreen()).every((r) => r.why === ""), "the preview: this page stays on step 4, no message");
  const ownRequests = browser.requests.slice(requests).filter((r) => r.sessionId === page.sessionId);
  check(ownRequests.every((r) => new URL(r.url).origin === PAGE_ORIGIN), `the preview: this page itself requested nothing elsewhere ${JSON.stringify(ownRequests.map((r) => r.url))}`);
  for (const p of previews) await browser.send("Target.closeTarget", { targetId: p.targetId }).catch(() => undefined);
  await page.send("Page.bringToFront");
  // A platform the copy has no format hint for: the code, under its row.
  await typeRows({ [EXAMPLE]: "A_B", [THREADS]: "alice" });
  const ex = (await rowsOnScreen()).find((r) => r.platform === EXAMPLE)!.why;
  check(ex === A.format_no_hint && (await page.eval<boolean>(`!!${step("accounts")}`)), `an account not in the format of a platform with no hint in the copy: the general sentence under its row ("${ex}")`);
  await screenshot("first-4-accounts-format-no-hint");
  check(componentCount() === signs && challengeCount() === challenges && challenges === 2, `step 4's messages: nothing signed, no challenge but the readings' (#553) (${challenges})`);
  await typeRows({ [EXAMPLE]: "", [THREADS]: "alice" });
  const c = await waitConfirm();
  check((await whereText()).includes(stepLine(5)), "step 5: 第 5 步，共 7 步");
  checkConfirm("first", c, [[THREADS, THREADS_NAME, at("alice"), [K.first]]], C.confirm.button_declare);
  await screenshot("first-5-confirm");
});

await tryStep("a blocked window on the second signature", async () => {
  const signs = componentCount("MakeSignature");
  await blockedClick(C.confirm.button_declare, "blocked window, the second signature");
  check(componentCount("MakeSignature") === signs, "a blocked second window sends no signature request");
});

await tryRecordStep("first declaration accepted, faces and profile link", async () => {
  await finish({
    label: "first",
    button: C.confirm.button_declare,
    card: [[THREADS_NAME, at("alice")]],
    record: [[THREADS_NAME, at("alice"), [K.first]]],
    screenshots: "first",
    faces: chooseFaces,
    last: hangActions,
  });
});

// The page's headers and isolation, read from the first load.
if (inThisHalf()) {
  const doc = browser.responses.find((r) => r.url === PAGE);
  check(doc?.headers["content-security-policy"] === TEST_SITE_CONTENT_SECURITY_POLICY && readFileSync(join(web, "docs", "page-headers.md"), "utf8").includes(TEST_SITE_CONTENT_SECURITY_POLICY), `the page's Content-Security-Policy: ${doc?.headers["content-security-policy"]}`);
  check(doc?.headers["document-isolation-policy"] === undefined, `the page's Document-Isolation-Policy: ${doc?.headers["document-isolation-policy"]}`);
  check(doc?.headers["cross-origin-opener-policy"] === OPENER_HEADERS["Cross-Origin-Opener-Policy"], `the page's Cross-Origin-Opener-Policy: ${doc?.headers["cross-origin-opener-policy"]}`);
  const api = browser.responses.find((r) => r.url.endsWith("/api/v1/card-state"));
  check(/^[0-9a-f]{16}$/.test(api?.headers["x-request-id"] ?? ""), `an API response carries X-Request-Id ${api?.headers["x-request-id"]}`);
}

const linkedDesignerFace = "glass-day";
await tryStep("show the current declaration, edit and go back, then confirm an unchanged list", async () => {
  // The server's table names the platforms otherwise: the screen writes the page's own names (src/platforms.ts).
  const seenConfig: any[] = [];
  const paths = ["*/api/v1/config"];
  if (CARD_PROOF_FLOW_PAUSE !== null) paths.push("*/api/v1/card-state");
  const undoConfig = await rewrite(paths, (b, url) => {
    if (url.endsWith("/config")) b.platforms.forEach((r: Record<string, string>) => { r.display_name = "Not " + r.display_name; });
    else {
      b.last_card_proof = today();
      b.proofs_on_last_date = 1;
      b.platforms[THREADS] = { current: "alice", last_declared: "alice", switch_count: 0 };
    }
  }, seenConfig);
  let st: AccountsSeen;
  try {
    if (CARD_PROOF_FLOW_PAUSE !== null) await page.goto("about:blank");
    await page.goto(`${PAGE}#face=${linkedDesignerFace}`);
    st = await toAccounts({ screenshots: "refresh", samePage: true });
  } finally {
    await undoConfig();
  }
  check(seenConfig.filter(b => Array.isArray((b as { platforms?: unknown }).platforms)).length === 2 && !st.main.includes("Not "), "the server's display names are not shown; the page's own are (config asked by step 1, whether card proofs are stopped, and by step 2)");
  checkDeclared("refresh", st, [[THREADS_NAME, at("alice")]], 0);
  // 修改帳號清單: each row with its counts, how to change the list; 上一步 goes back.
  const edit = await openEdit();
  check(edit.state === "declared" && JSON.stringify(edit.lead) === JSON.stringify([A.current]), `修改帳號清單: ${edit.state} ${JSON.stringify(edit.lead)}`);
  checkRows("refresh", edit.rows, { [EXAMPLE]: [EXAMPLE_NAME, "", [A.row_unused]], [THREADS]: [THREADS_NAME, "alice", [count(0)]] });
  check(edit.main.includes(A.how_change) && edit.main.includes(A.preview_note), "修改帳號清單: how to change the list, the preview");
  check(JSON.stringify(edit.buttons.filter((b) => b !== A.preview)) === JSON.stringify([C.common.back, C.common.next, C.common.cancel]), `修改帳號清單: the buttons ${JSON.stringify(edit.buttons)}`);
  await screenshot("refresh-4-accounts-edit");
  await page.clickButton(C.common.back);
  checkDeclared("refresh, 上一步", await waitAccounts(), [[THREADS_NAME, at("alice")]], 0);
  // 更新島民證明: the list as it is, nothing typed.
  await page.clickButton(A.refresh);
  checkConfirm("refresh", await waitConfirm(), [[THREADS, THREADS_NAME, at("alice"), [K.unchanged]]], C.confirm.button_refresh);
  await screenshot("refresh-5-confirm");
  if (CARD_PROOF_FLOW_PAUSE !== null) await page.eval("history.replaceState(null, '', location.pathname)");
});
await tryRecordStep("write the unchanged list (the first submission dropped, then 再試一次)", async () => {
  await finish({
    label: "refresh",
    button: C.confirm.button_refresh,
    card: [[THREADS_NAME, at("alice")]],
    record: [[THREADS_NAME, at("alice"), [K.unchanged]]],
    dropFirstSubmission: true,
    screenshots: "refresh",
    linkedDesignerFace,
  });
});

// Another account on the day of the first declaration is a switch like any other (ADR-0018).
await tryStep("confirm a switch on the day of the first declaration (@alice to @alicia)", async () => {
  await toAccountsWithPrior({ last: today(), proofs: 2, accounts: { [THREADS]: { name: "alice", switches: 0 } } });
  await typeRows({ [THREADS]: "alicia" });
  const c = await waitConfirm();
  checkConfirm("same-day switch", c, [[THREADS, THREADS_NAME, at("alicia"), [fill(K.switch, { previous: at("alice") }), fill(C.confirm.uses_switch, { switches_left: 4 })]]], C.confirm.button_declare);
  await screenshot("same-day-switch-5-confirm");
});
await tryRecordStep("a switch on the day of the first declaration is recorded", async () => {
  await finish({
    label: "same-day switch",
    button: C.confirm.button_declare,
    card: [[THREADS_NAME, at("alicia")]],
    record: [[THREADS_NAME, at("alicia"), [fill(K.switch, { previous: at("alice") })]]],
    screenshots: "same-day-switch",
  });
});

await tryStep("3 records today: step 4 keeps the list, says so, and offers the card's page, 重新放上連結 and 回到開頭", async () => {
  const st = await toAccountsWithPrior({ last: today(), proofs: DAILY_LIMIT, accounts: { [THREADS]: { name: "alicia", switches: 1 } } });
  check(st.state === "daily_limit" && st.mode === "declared" && JSON.stringify(st.lead) === JSON.stringify([A.declared_now]) && st.last === lastLine(0), `step 4: ${st.state} ${JSON.stringify(st.lead)} ${st.last}`);
  check(JSON.stringify(st.current) === JSON.stringify([[THREADS_NAME, at("alicia")]]), `3 records today: what the card declares ${JSON.stringify(st.current)}`);
  check((await page.text("[data-daily-limit]")) === fill(C.stops.daily_limit, { daily_limit: DAILY_LIMIT }), "step 4: the sentence of 3 records today, with the Worker's limit");
  check(JSON.stringify(st.buttons) === JSON.stringify([A.restart]), `step 4: one button, 回到開頭 ${JSON.stringify(st.buttons)}`);
  // The card's page, and the page that hangs its link: links, out of this card proof that cannot go on today.
  const links = await page.eval<{ open: string | null; hang: string | null; hangText: string | null }>(`({
    open: document.querySelector('[data-daily-limit] ~ .look [data-open-proof]')?.getAttribute('href') ?? null,
    hang: document.querySelector('[data-hang-again]')?.getAttribute('href') ?? null,
    hangText: document.querySelector('[data-hang-again]')?.textContent ?? null,
  })`);
  check(links.open !== null && /^\/p\/[0-9A-Z]{10}$/.test(links.open) && links.hang === links.open.replace("/p/", "/hang/") && links.hangText === C.hang.rehang, `step 4: 打開你的島民證明 and 重新放上連結 go to the card's pages ${JSON.stringify(links)}`);
  check(!(await page.eval<boolean>(`!!document.querySelector('[data-account-field]')`)), "no field to type in");
  await screenshot("daily-limit-4-accounts");
  const signs = componentCount("MakeSignature");
  const challenges = challengeCount();
  await page.clickButton(A.restart);
  await backAtTheBeginning("回到開頭 on step 4, 3 records today");
  await sleep(500);
  check(componentCount("MakeSignature") === signs && challengeCount() === challenges, "3 records today: no second signature, no challenge");
});
