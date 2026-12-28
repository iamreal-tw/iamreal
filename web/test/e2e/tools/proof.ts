// A card proof from step 1: to the reading, to the PIN, to the accounts, the checks of steps 4 and 5, to the end; back at the beginning; a case that stops before the PIN.

import { VISIT_ID_KEY } from "iamreal-protocol/counts.ts";
import { fill } from "../../../src/ui/copy.ts";
import { sleep, withCleanup } from "../cdp.ts";
import { type FakeCardSpec } from "../fake-component.ts";
import { check, PIN, SCOPE, THREADS, results } from "./run.ts";
import { C } from "./copy.ts";
import { dayOf, testNow, type TestCard, main } from "./cards.ts";
import { component } from "./server.ts";
import { page } from "./browser.ts";
import { today } from "./days.ts";
import { componentCount, cardStateCount, recordCount } from "./counts.ts";
import { waitStep, step1Links, whereText, stepLine, buttonTexts, open, blockedClick, noLinkOut, buttons, messageText } from "./screen.ts";
import { items, READ_KEYS, readListShown, readCard, listsSeen, listInOrder, confirmPin, pinGone, pinFieldEmpty, reactKept, lastCardProofGone } from "./steps.ts";
import { type AccountsSeen, waitAccounts, type RowSeen, type ConfirmSeen, waitDoneOrMessage, AFTER_SUBMISSION } from "./accounts.ts";
import { screenshot } from "./screenshots.ts";
import { intercept } from "./intercept.ts";
import { shown } from "./try-step.ts";
import { checkReport } from "./turned-away.ts";
import { type DoneExpected, type DoneOptions, type DoneSeen, storageNow, tally, previewsInAll, chosenInAll, doneSeen, checkDone, cardFaceNow, lastTimings } from "./done.ts";

/** From step 1 (after a page load, 取消, 回到開頭 or the wait running out) to step 2. */
export async function toRead(o: { screenshots?: string } = {}): Promise<void> {
  await waitStep("before", "step 1");
  const s1 = await page.text();
  for (const s of [C.before.title, C.before.duration, C.before.prepare_card, C.before.citizens_only, C.before.one_proof, C.before.listed_together, C.before.why_physical, C.before.how_to_get]) check(s1.includes(s), `step 1 says "${s}"`);
  check(s1.indexOf(C.before.duration) < s1.indexOf(C.before.prepare_card), "step 1: how long it takes, first");
  await step1Links("step 1");
  // The test build knows two platforms (test-example and threads): step 1 does not speak of one.
  check((await page.text("[data-one-proof]")) === C.before.one_proof, `step 1: the test build knows more than one platform: "${await page.text("[data-one-proof]")}"`);
  check(!(await page.eval<boolean>(`!!document.querySelector('[data-step="before"] details [data-listed-together]')`)), "step 1: that the accounts are listed together is not in a question to open");
  check((await whereText()).includes(stepLine(1)), `step 1: "${await whereText()}"`);
  check((await page.text("header b")) === C.common.service_name && (await page.text("header [data-site]")) === C.common.site_name, `the header: the mark, "${C.common.service_name}" and the site, as the visitor pages write them`);
  check(!s1.includes(C.choose.title) && !s1.includes(C.choose.use_reader), "step 1: no choice of a way on a site with no app domain");
  check(JSON.stringify(await buttonTexts()) === JSON.stringify([C.common.next]), `step 1: no 上一步 (the first screen on a site with no app domain), only 下一步 ${JSON.stringify(await buttonTexts())}`);
  check(!(await page.eval<boolean>(`!!document.querySelector('#pin') || !!document.querySelector('[data-account-field]')`)), "step 1: no PIN field, no account field");
  if (o.screenshots) {
    await page.eval(`document.querySelectorAll('details').forEach((d) => (d.open = true))`);
    await screenshot(`${o.screenshots}-1-before`);
    await page.eval(`document.querySelectorAll('details').forEach((d) => (d.open = false))`);
  }
  await page.clickButton(C.common.next);
  await waitStep("read", "step 2");
  check((await whereText()).includes(stepLine(2)), "step 2: 第 2 步，共 7 步");
  const list = await items("read");
  check(JSON.stringify(list.map((i) => i.item)) === JSON.stringify(READ_KEYS) && list.every((i) => i.state === "" && i.st === ""), `step 2: the six items, none started ${JSON.stringify(list.map((i) => i.state))}`);
  check(!(await readListShown()), "step 2: before 讀取卡片 is pressed, the list is not on the screen");
  check(JSON.stringify(await buttonTexts()) === JSON.stringify([C.common.back, C.read.read_card]), `step 2: 上一步 and 讀取卡片 ${JSON.stringify(await buttonTexts())}`);
  check(
    await page.eval<boolean>(`[...document.querySelectorAll('main button')].every((b) => b.getBoundingClientRect().bottom <= innerHeight)`),
    "step 2: before 讀取卡片 is pressed, the buttons are seen without scrolling",
  );
  if (o.screenshots) await screenshot(`${o.screenshots}-2-read`);
}

/** The page's clock, until it is set again, as if it were `ms` after the midnight in Taiwan that ends the test's day `n` (before it: negative). */
export async function pageAtMidnight(n: number, ms: number): Promise<void> {
  await page.eval(`window.__iamrealClockDays = ${(Date.parse(`${dayOf(n + 1)}T00:00:00+08:00`) + ms - testNow()) / 86_400_000}`);
}

/** Steps 1 to 3, up to step 4. `beforePin`: on step 3, before the PIN is typed. */
export async function toAccounts(o: { wrongPinFirst?: boolean; blockClicks?: boolean; screenshots?: string; samePage?: boolean; beforePin?: () => Promise<void> } = {}): Promise<AccountsSeen> {
  // samePage: step 1 is on the screen already (after 取消, 回到開頭 or the wait); no new page load.
  if (!o.samePage) await open();
  await toRead(o);
  if (o.blockClicks) {
    await blockedClick(C.read.read_card, "blocked window, reading the card");
    check(!(await readListShown()), "blocked window, reading the card: nothing was read, so no list");
  }
  const signsBefore = componentCount("MakeSignature");
  const cardStates = cardStateCount();
  const reading = readCard();
  if (o.screenshots === "single") {
    const detail = await page.waitFor<string>(`(() => {
      const row = document.querySelector('[data-item="download"][data-state="now"]');
      return row?.querySelector('.task-detail')?.textContent.match(/[1-9]/) ? row.querySelector('.task-detail').textContent : null;
    })()`, "compressed download progress");
    const received = detail.match(/\d+(?:\.\d+)?/)?.[0] ?? "";
    check(received !== "" && detail === fill(C.read.downloaded, { received }), `the streamed key shows received MB with no invented total: ${detail}`);
    await screenshot("single-2-download");
  }
  const r = await reading;
  check(r.done, `the card was read; every item done ${r.item} ${r.why} ${r.message}`);
  const list = await items("read");
  check(await readListShown(), "step 2: once 讀取卡片 is pressed, the list is on the screen");
  check(list.every((i) => i.state === "done" && i.st === C.common.done), `step 2: every item 完成 ${JSON.stringify(list.map((i) => i.st))}`);
  const seen = await listsSeen();
  check(seen.length > 2 && listInOrder(seen), `step 2: read the card first, then prepare the files and check the CRL ${JSON.stringify(seen)}`);
  check(componentCount("MakeSignature") === signsBefore && cardStateCount() === cardStates, "nothing was signed or asked before the PIN");
  check(!(await page.text()).includes("測試用戶"), "step 2 does not show the name");
  await noLinkOut("step 2, read");
  if (o.screenshots) await screenshot(`${o.screenshots}-2-read-done`);
  await page.clickButton(C.common.next);
  await waitStep("pin", "step 3");
  check((await whereText()).includes(stepLine(3)), "step 3: 第 3 步，共 7 步");
  const s3 = await page.text();
  check((await page.text("[data-card-read]")) === [C.pin.card_read, "測試用戶", C.pin.name_note].join("\n"), `step 3: the name, and that it stays here: ${JSON.stringify(await page.text("[data-card-read]"))}`);
  // The test build knows two platforms (test-example too): step 3 does not name one (pinView, ui.test.ts has the one platform).
  for (const s of [C.pin.purpose, C.app_sign.stays]) check(s3.includes(s), `step 3, next to the PIN field: "${s}"`);
  // What React keeps is read (foundOnPage looks there for the PIN and the name): the name it draws on step 3 is in it.
  check((await reactKept()).some((t) => t.includes("測試用戶")), "step 3: React's tree is read, and holds the name it draws");
  await noLinkOut("step 3");
  if (o.screenshots) await screenshot(`${o.screenshots}-3-pin`);
  if (o.wrongPinFirst) {
    await confirmPin("000000");
    // The card proof ends: back at step 2 with nothing read, which says what happened and what the component said is left (#951).
    await waitStep("read", "wrong PIN: back to step 2");
    const m = await page.waitFor<string>(`document.querySelector('[data-message]')?.innerText`, "the wrong PIN's message");
    check(m === [C.read.pin_incorrect, C.read.pin_tries_2, C.read.pin_check].join("\n"), `wrong PIN: "${m}"`);
    check(await pinGone(), "wrong PIN: no PIN field, the PIN nowhere");
    check(!(await page.text()).includes("測試用戶"), "wrong PIN: the name is gone");
    check(!(await readListShown()), "wrong PIN: step 2 as before the card is read, no list");
    check((await buttons()).some((b) => b.text === C.read.read_card && !b.disabled), "wrong PIN: 讀取卡片 can be pressed");
    if (o.screenshots) await screenshot(`${o.screenshots}-2-read-pin-wrong`);
    await sleep(1500);
    check(componentCount("MakeSignature") === signsBefore + 1 && cardStateCount() === cardStates, "wrong PIN: sent once, not again by itself; the card's state not asked");
    // Another try reads the card and shows its name again before a PIN is typed.
    const again = await readCard();
    check(again.done, `wrong PIN: the card is read again ${again.item} ${again.why} ${again.message}`);
    await page.clickButton(C.common.next);
    await waitStep("pin", "wrong PIN: step 3 again");
    check((await page.text("[data-card-read]")).includes("測試用戶"), "wrong PIN: the name is shown again");
    check(await page.eval<boolean>(`document.querySelector('#pin')?.value === ""`), "wrong PIN: the PIN field is empty");
  }
  if (o.blockClicks) {
    // The PIN is typed without a click (a click would give the page a user activation).
    await page.eval(`document.querySelector('#pin').focus()`);
    await page.send("Input.insertText", { text: PIN });
    await blockedClick(C.pin.confirm_card, "blocked window, confirming the card", { pinCleared: true });
    check(await pinFieldEmpty(), "blocked window: the PIN field is empty, and so is React's note of what it holds");
    check(await pinGone(), "blocked window: the PIN field is empty, the PIN nowhere");
    check(await page.eval<boolean>(`document.querySelector('#pin') !== null`), "blocked window: still step 3");
  }
  const signs = componentCount("MakeSignature");
  await watchWorking();
  await o.beforePin?.();
  await confirmPin(PIN);
  const st = await waitAccounts();
  check((await whereText()).includes(stepLine(4)), "step 4: 第 4 步，共 7 步");
  check(await pinGone(), "after the first signature, the PIN is nowhere on the page");
  check(!st.main.includes("測試用戶") && !(await page.eval<boolean>(`document.documentElement.outerHTML.includes("測試用戶")`)), "the name is gone after step 3");
  check(componentCount("MakeSignature") === signs + 1, "the first signature");
  const lastSign = component.requests.filter((x) => x.func === "MakeSignature").at(-1)!;
  check(lastSign.tbs === SCOPE && lastSign.pin === PIN, `the first signature: the test log's public scope string (${lastSign.tbs}), with the PIN`);
  check((await workingSeen()).includes(C.pin.signing), `step 3 said, after 確認卡片, "${C.pin.signing}"`);
  check(!st.main.includes(C.accounts.need_one), "step 4: no message before anything is pressed");
  if (o.screenshots) await screenshot(`${o.screenshots}-4-accounts`);
  return st;
}

/** The status line of step 3 ([data-working]) as it appears, recorded in the page. */
async function watchWorking(): Promise<void> {
  await page.eval(`(() => {
    if (!window.__workingObserver) {
      window.__workingObserver = new MutationObserver(() => {
        const t = document.querySelector('[data-working]')?.textContent;
        if (t && window.__working.at(-1) !== t) window.__working.push(t);
      });
      window.__workingObserver.observe(document.body, { subtree: true, childList: true, characterData: true });
    }
    window.__working = [];
  })()`);
}
const workingSeen = () => page.eval<string[]>(`window.__working ?? []`);

/** A row of step 4 as expected: the name, the account (a field's value, or a fixed row's text), the lines. */
type RowExpected = [name: string, account: string, lines: string[], o?: { fixed?: boolean; preview?: boolean }];

export function checkRows(label: string, rows: RowSeen[], want: Record<string, RowExpected>): void {
  check(JSON.stringify(rows.map((r) => r.platform)) === JSON.stringify(Object.keys(want)), `${label}: one row per platform, in order ${JSON.stringify(rows.map((r) => r.platform))}`);
  for (const r of rows) {
    const w = want[r.platform];
    if (!w) continue;
    const [name, account, lines, o] = w;
    const got = o?.fixed ? r.account : r.value;
    check(
      r.name === name && got === account && JSON.stringify(r.lines) === JSON.stringify(lines) && r.fixed === !!o?.fixed && r.preview === (o?.preview ?? (!o?.fixed && r.platform === THREADS)),
      `${label}: the row ${r.platform}: ${JSON.stringify([r.name, got, r.lines, r.fixed, r.preview])}`,
    );
  }
}

/** Step 4 with rows to fill (more than one platform), by the card's state: the notes below the list. */
export function checkAccountsNotes(label: string, st: AccountsSeen, kind: "never" | "nothing"): void {
  const has = (s: string) => st.main.includes(s);
  const a = C.accounts;
  check(st.state === kind && st.mode === "fill", `${label}: step 4 is "${st.state}", "${st.mode}"`);
  check(st.title === a.title, `${label}: step 4's title "${st.title}"`);
  check(has(a.preview_note) && has(a.switches_limited), `${label}: step 4, the preview, that switches are limited`);
  check(has(a.how_change) === (kind === "nothing") && has(a.one_per_platform) === (kind === "never"), `${label}: how to change the list`);
  check(!has("還有平台沒填"), `${label}: no nudge to fill every platform`);
  check(st.links.length === 0, `${label}: step 4 links to no other page ${JSON.stringify(st.links)}`);
  check(JSON.stringify(st.buttons.filter((b) => b !== C.accounts.preview)) === JSON.stringify([C.common.next, C.common.cancel]), `${label}: step 4 buttons ${JSON.stringify(st.buttons)}`);
}

/** The line of the last card proof on step 4. */
export const lastLine = (daysAgo: number) => (daysAgo === 0 ? C.accounts.last_proof_today : fill(C.accounts.last_proof, { days_ago: daysAgo }));

/**
 * Step 4 with the card declaring accounts: what it declares ([name, account]; the name "" with one
 * platform), the last card proof, 更新島民證明 and the other actions: with one platform 改成別的帳號 and
 * 停用 @… 的島民證明, with more 修改帳號清單.
 */
export function checkDeclared(label: string, st: AccountsSeen, current: [string, string][], daysAgo: number): void {
  const a = C.accounts;
  const single = current.every(([name]) => name === "");
  check(st.state === "declared" && st.mode === "declared", `${label}: step 4 is "${st.state}", "${st.mode}"`);
  check(JSON.stringify(st.lead) === JSON.stringify([a.declared_now]) && JSON.stringify(st.current) === JSON.stringify(current), `${label}: step 4, what the card declares ${JSON.stringify(st.current)}`);
  check(st.last === lastLine(daysAgo), `${label}: step 4, "${st.last}"`);
  check(st.main.includes(a.refresh_note), `${label}: step 4, what 更新島民證明 does`);
  const others = single ? [a.switch, fill(a.withdraw, { account: current[0]![1] })] : [a.edit_list];
  check(JSON.stringify(st.buttons) === JSON.stringify([a.refresh, ...others, C.common.cancel]), `${label}: step 4 buttons ${JSON.stringify(st.buttons)}`);
  check(!st.main.includes(a.switches_limited) && !st.main.includes(a.switch_limit.split("，")[0]!), `${label}: step 4 does not speak of the switches' limit before 改成別的帳號`);
  check(st.links.length === 0, `${label}: step 4 links to no other page ${JSON.stringify(st.links)}`);
  check(st.rows.every((r) => r.value === null), `${label}: no field before an action is chosen`);
}

/**
 * Step 5. With one platform (`single`, its name): the sentence the card's page will show, printed as it is, the
 * date and the island ID under it, and for a switch what anyone can tell afterwards; `want` gives the one row
 * (its account, and what happens: step 5's kinds of a row). With more: the whole list to be signed, each row's
 * platform name and ID and what happens. Then the two points and the buttons.
 */
export function checkConfirm(label: string, c: ConfirmSeen, want: [platform: string, name: string, account: string, kinds: string[]][], button: string, single: string | null = null): void {
  const f = C.confirm;
  const a = C.app_sign;
  const rows = c.rows.map((r) => [r.platform, r.name, r.account, r.kinds]);
  const empty = want.every((r) => r[3].includes(C.kinds.withdraw));
  const agreementLinks = { terms_of_use: f.terms_of_use, privacy_statement: f.privacy_statement };
  check(c.agree === fill(empty ? a.agree_withdraw : a.agree_publish, agreementLinks), `${label}: step 5, the line above the buttons "${c.agree}"`);
  check(c.title === (empty ? a.confirm_title_withdraw : a.confirm_title), `${label}: step 5's heading "${c.title}"`);
  // The order a screen reader has them in; 取消 is the last, in a row of its own.
  check(JSON.stringify(c.order) === JSON.stringify(["h1", "data-intro", "data-record", "data-points", "data-agree", "buttons", "buttons"]), `${label}: step 5, the heading, what is made public, the points, the privacy statement, the buttons ${JSON.stringify(c.order)}`);
  const privacy = `${f.privacy_statement} /privacy _blank noopener noreferrer`;
  const links = empty ? [privacy] : [`${f.terms_of_use} /terms _blank noopener noreferrer`, privacy];
  check(JSON.stringify(c.links) === JSON.stringify(links), `${label}: step 5 agreement links open in new tabs ${JSON.stringify(c.links)}`);
  // Hang it is there only when an account is new or changed; with everything withdrawn step 5 is the last.
  const steps = empty ? 5 : want.every((r) => r[3].includes(C.kinds.unchanged)) ? 6 : 7;
  check(c.where.includes(stepLine(5, steps)), `${label}: 第 5 步，共 ${steps} 步 "${c.where}"`);
  let does: string[] = [];
  if (single !== null) {
    const [, , account, kinds] = want[0]!;
    check(want.length === 1 && rows.length === 0, `${label}: step 5, one platform: no list of rows ${JSON.stringify(rows)}`);
    check(c.intro === (empty ? f.intro_withdraw_all : a.confirm_intro), `${label}: step 5's first sentence "${c.intro}"`);
    const said = fill(empty ? a.withdraw : a.sentence, { platform: single }).replace("，", "，\n");
    check(c.said === said && c.account === account, `${label}: step 5, in the frame "${c.said}" "${c.account}"`);
    check(
      c.facts.length === 2 && c.facts[0]!.join() === [a.date, today()].join() && c.facts[1]![0] === f.short_id_label && /^[0-9A-Z]{10} 開頭$/.test(c.facts[1]![1]!),
      `${label}: step 5, in the frame the date and the island ID ${JSON.stringify(c.facts)}`,
    );
    const switchHead = C.kinds.switch.split("{previous}")[0]!;
    const previous = kinds[0]!.startsWith(switchHead) ? kinds[0]!.slice(switchHead.length, -1) : null;
    does = empty ? [fill(a.withdraw_search, { account })] : previous === null ? [] : [`${fill(f.linked, { previous, account })}${kinds[1]}`];
  } else {
    check(JSON.stringify(rows) === JSON.stringify(want), `${label}: step 5's list ${JSON.stringify(rows)}`);
    check(c.rows.every((r) => r.id === r.platform), `${label}: step 5 shows each platform's ID beside its name`);
    check(c.intro === (empty ? f.intro_withdraw_all : f.intro), `${label}: step 5's first sentence "${c.intro}"`);
    check(c.main.includes(today()) && c.main.includes(f.short_id_label), `${label}: step 5, the date, the short ID`);
    check(c.said === "" && c.account === "", `${label}: step 5, more than one platform: no frame`);
  }
  const points = [...does, a.private, fill(empty ? a.withdraw_kept : a.kept_forever, { cannot_delete: a.cannot_delete })];
  check(JSON.stringify(c.points) === JSON.stringify(points), `${label}: step 5's points ${JSON.stringify(c.points)}`);
  check(c.bold.length === 1, `${label}: step 5, nothing else in the points is bold, an account neither ${JSON.stringify(c.bold)}`);
  check(JSON.stringify(c.heed) === JSON.stringify([a.cannot_delete]), `${label}: step 5, "${a.cannot_delete}" in bold ${JSON.stringify(c.heed)}`);
  check(c.listedTogether === (!empty && single === null), `${label}: step 5 ${!empty && single === null ? "says" : "does not say"} the accounts are listed together`);
  check(c.withdrawStays === (!empty && single === null && want.some((r) => r[3].includes(C.kinds.withdraw))), `${label}: step 5, that a withdrawn account's records stay`);
  check(JSON.stringify(c.buttons) === JSON.stringify([C.common.back, button, C.common.cancel]), `${label}: step 5 buttons ${JSON.stringify(c.buttons)}`);
}

/** From step 5: the last click, in progress, the steps after the submission, to the card's page. */
export async function finish(o: DoneExpected & Pick<DoneOptions, "last"> & { button: string; dropFirstSubmission?: boolean; screenshots?: string; submissions?: Record<string, unknown>[] }): Promise<DoneSeen | null> {
  let seen: DoneSeen | null = null;
  const stored = await storageNow();
  // The request bodies of the submission, as the page sent them.
  const captureProgress = o.screenshots === "single-switch";
  const elapsedSelector = "[data-progress-elapsed]";
  const submitRow = '[data-list="progress"] [data-item="submit"]';
  const submissionDetailVisible = () => page.eval<boolean>(`document.querySelector(${JSON.stringify(`${submitRow} .task-detail`)})?.checkVisibility() ?? false`);
  const showsSubmissionDetail = () => page.eval<boolean>(`(() => {
    const detail = document.querySelector(${JSON.stringify(`${submitRow} .task-detail`)});
    return !!detail?.checkVisibility() && detail.textContent === ${JSON.stringify(C.progress.submit_detail)};
  })()`);
  if (captureProgress || o.dropFirstSubmission) {
    await page.eval(`(() => {
      window.__submissionAnnouncements = 0;
      window.__submissionHiddenWhenDone = false;
      const expected = ${JSON.stringify(C.progress.submit_detail)};
      let sawProgress = false;
      // An announcement is a live region's words changing to new words: counted each time a region's text becomes one
      // that has the detail on a line of its own, however the page changes it (a new text node, or the one there edited).
      const said = new WeakMap();
      const observer = new MutationObserver(() => {
        for (const region of document.querySelectorAll('[role="status"]')) {
          const text = region.textContent;
          if (said.has(region) && said.get(region) === text) continue;
          said.set(region, text);
          if (text.split("\\n").includes(expected)) window.__submissionAnnouncements++;
        }
        const completedDetail = document.querySelector(${JSON.stringify(`${submitRow}[data-state="done"] .task-detail`)});
        if (completedDetail) window.__submissionHiddenWhenDone = !completedDetail.checkVisibility();
        if (document.querySelector('[data-step="progress"]')) sawProgress = true;
        else if (sawProgress) observer.disconnect();
      });
      // Words edited in place and an item shown or hidden are changes too.
      observer.observe(document.body, { childList: true, characterData: true, attributes: true, subtree: true });
    })()`);
  }
  const undoCapture = o.submissions || captureProgress
    ? await intercept("*/api/v1/records", async (p) => {
        try {
          o.submissions?.push(JSON.parse(p.request.postData));
          if (captureProgress) {
            const started = await page.text(elapsedSelector);
            const seconds = Number(started.match(/\d+/)?.[0]);
            const proofMs = await page.eval<number>(`performance.getEntriesByName("iamreal:proof").at(-1).duration`);
            check(
              started === fill(C.progress.elapsed, { seconds }) && seconds >= Math.floor(proofMs / 1000),
              `submission continues the proof clock: ${started} after ${proofMs.toFixed(0)} ms of proving`,
            );
            const submissionStages = (await items("progress")).slice(2).map((i) => i.state);
            check(JSON.stringify(submissionStages) === JSON.stringify(["done", "done", "now"]), `both computing stages finished before submission: ${submissionStages}`);
            check(await page.eval<boolean>(`[...document.querySelectorAll('.proof-stages span')].map((n) => n.dataset.state).join() === 'done,done,now'`), "the three visual segments follow the stages");
            check(await showsSubmissionDetail(), `under 送出 while working: ${C.progress.submit_detail}`);
            await screenshot("single-switch-5-submit");

            // Advance only the displayed clock while the server request is held.
            const announcements = await page.eval<number>(`new Promise((resolve) => {
              const screen = document.querySelector('[data-step="progress"]');
              const expected = ${JSON.stringify(C.progress.longer)};
              let announcements = 0;
              const observer = new MutationObserver((records) => {
                for (const record of records) {
                  for (const node of record.addedNodes) {
                    if (node.textContent === expected) announcements++;
                  }
                }
              });
              for (const region of screen.querySelectorAll('[role="status"]')) observer.observe(region, { childList: true, subtree: true });
              const now = performance.now.bind(performance);
              performance.now = () => {
                if (screen.isConnected) return now() + 61_000;
                delete performance.now;
                return now();
              };
              setTimeout(() => {
                observer.disconnect();
                resolve(announcements);
              }, 2_200);
            })`);
            check(
              (await page.text("[data-progress-expectation]")) === C.progress.longer && announcements === 1,
              `the longer wait message is shown and announced once across ticks: ${announcements}`,
            );
            check(JSON.stringify((await items("progress")).slice(2).map((i) => i.state)) === JSON.stringify(submissionStages), "a longer wait leaves submission in progress");
            check(await page.eval<number>(`window.__submissionAnnouncements`) === 1, "the submission detail is announced once across timer ticks");
          }
        } catch (error) {
          check(false, `checking progress while holding submission: ${error}`);
        } finally {
          await page.send("Fetch.continueRequest", { requestId: p.requestId });
        }
      })
    : null;
  const signs = componentCount("MakeSignature");
  const before = await recordCount();
  tally.previewsAtSubmission = previewsInAll();
  tally.choicesAtSubmission = chosenInAll();
  const readDone = () => doneSeen({ shots: o.screenshots, faces: o.faces, last: o.last, linkedDesignerFace: o.linkedDesignerFace });
  if (o.dropFirstSubmission) {
    let dropped = false;
    const undo = await intercept("*/api/v1/records", async (p) => {
      if (!dropped) {
        check(await showsSubmissionDetail(), "the first attempt shows the submission detail");
        check(await page.eval<number>(`window.__submissionAnnouncements`) === 1, "the first attempt announces the submission detail once");
        dropped = true;
        await page.send("Fetch.failRequest", { requestId: p.requestId, errorReason: "ConnectionFailed" });
      } else {
        try {
          check(await showsSubmissionDetail(), "retrying shows the submission detail again");
          check(await page.eval<number>(`window.__submissionAnnouncements`) === 1, "the retry announces the submission detail once");
        } finally {
          await page.send("Fetch.continueRequest", { requestId: p.requestId });
        }
      }
    });
    try {
      await page.clickButton(o.button);
      const d1 = await waitDoneOrMessage();
      check(d1.item === "submit" && d1.message === C.stops.submit_failed, `a submission that did not get through, under 送出: "${d1.message}" (${d1.item})`);
      check(!(await submissionDetailVisible()), "the submission detail is hidden after a failed submission");
      check(await page.eval<number>(`window.__submissionAnnouncements`) === 1, "stopping the first attempt does not announce the detail again");
      await page.waitFor<boolean>(`!!document.querySelector('[data-progress-actions] button') || null`, "submission retry actions");
      check(JSON.stringify(await buttonTexts()) === JSON.stringify([C.read.read_again, C.progress.retry]), `stopped at 送出 (the PIN dropped after the second signature): 再讀一次卡片 and 再試一次: ${JSON.stringify(await buttonTexts())}`);
      if (o.screenshots) await screenshot(`${o.screenshots}-5-submit-failed`);
      await page.eval(`window.__submissionAnnouncements = 0`);
      await page.clickButton(C.progress.retry);
      const d = await waitDoneOrMessage();
      check(await page.eval<boolean>(`window.__submissionHiddenWhenDone`), "the submission detail is hidden when the retried row reaches done");
      check(await page.eval<number>(`window.__submissionAnnouncements`) === 1, "completing the retry does not announce the detail again");
      seen = d.done ? await readDone() : null;
      checkDone(o, seen, d.message);
    } finally {
      await undo();
    }
  } else {
    const at5 = await whereText();
    await page.clickButton(o.button);
    await waitStep("progress", "in progress");
    check(await page.eval<boolean>(`(() => {
      const row = document.querySelector(${JSON.stringify(submitRow)});
      const detail = row?.querySelector(".task-detail");
      return !!detail && row.dataset.state === "" && !detail.checkVisibility();
    })()`), "the submission row exists with its detail hidden before submission");
    check((await whereText()) === at5 && [5, 6, 7].some((n) => at5.includes(stepLine(5, n))), `in progress: still step 5, of as many "${at5}"`);
    check((await page.text("[data-progress-expectation]")) === C.progress.expect, "in progress: a waiting-time expectation");
    const labels = (await items("progress")).map((i) => i.label);
    check(JSON.stringify(labels.slice(2)) === JSON.stringify([C.progress.witness, C.progress.prove, C.progress.submit]), `in progress: three proving and submission stages ${labels.slice(2)}`);
    await page.waitFor<boolean>(`!!document.querySelector('[data-item="witness"]:is([data-state="now"], [data-state="done"])') || !!(${AFTER_SUBMISSION}) || null`, "witness preparation has started", 120_000);
    await noLinkOut("in progress");
    const threadsUsed = Number(await page.waitFor<string>(`document.querySelector('[data-list="progress"]')?.dataset.threads`, "the engine's threads", 30_000).catch(() => "0"));
    check(threadsUsed === 1, `in progress: the prover uses ${threadsUsed} thread`);
    if (captureProgress) {
      const detail = await page.waitFor<string>(`(() => {
        const text = document.querySelector(${JSON.stringify(elapsedSelector)})?.textContent;
        return text && text !== ${JSON.stringify(fill(C.progress.elapsed, { seconds: 0 }))} ? text : null;
      })()`, "elapsed proving time");
      check(detail === fill(C.progress.elapsed, { seconds: Number(detail.match(/\d+/)?.[0]) }), `the proof shows elapsed time ${detail}`);
    }
    if (o.screenshots) await screenshot(`${o.screenshots}-5-progress`);
    const d = await waitDoneOrMessage();
    if (captureProgress) check(await page.eval<boolean>(`window.__submissionHiddenWhenDone`), "the submission detail is hidden when the row reaches done");
    seen = d.done ? await readDone() : null;
    checkDone(o, seen, d.message);
    check(!(await submissionDetailVisible()), "the submission detail is hidden after submission");
  }
  await undoCapture?.();
  if (o.chosenOnConfirm) {
    const now = await cardFaceNow(shown.at(-1) ?? "");
    check(now.face === o.chosenOnConfirm, `${o.label}: the card's page has the confirmed face ${JSON.stringify(now)}`);
  }
  check((await recordCount()) === before + 1, "one record appended");
  check(componentCount("MakeSignature") === signs + 1, "the second signature, once");
  const sign2 = component.requests.filter((x) => x.func === "MakeSignature").at(-1)!;
  check(/^D[0-9A-Z]{30}$/.test(sign2.tbs ?? "") && sign2.pin === PIN, "the second signature: a declaration code, with the PIN");
  check(await pinGone(), "after the card proof, the PIN is nowhere on the page it went to, nor in the storage");
  // Getting or updating an island proof stores nothing (#736): the same on the last screen as on step 5. The card's page,
  // like any page of a visit, keeps its visit's ID for the tab.
  if (seen?.storage) check(seen.storage === stored, `${o.label}: the browser's storage on the last screen is what it was on step 5 ${seen.storage}, ${stored}`);
  const kept = JSON.parse(await storageNow());
  delete kept.session[VISIT_ID_KEY];
  check(JSON.stringify(kept) === stored, `${o.label}: on the card's page too, but for the visit's ID ${JSON.stringify(kept)}`);
  results[o.label] = { timings: lastTimings };
  return seen;
}

/** Step 1 again, on the same page, with no sentence; nothing of the last card proof on the page. */
export async function backAtTheBeginning(label: string, card: TestCard = main): Promise<void> {
  await waitStep("before", `${label}: step 1`);
  check((await messageText()) === "", `${label}: step 1, with no message`);
  await lastCardProofGone(label, card);
}

/** Step 3 with the card read; `card` is in the component. */
export async function toPin(card: FakeCardSpec): Promise<void> {
  component.card = card;
  await open();
  await toRead();
  check((await readCard()).done, "read");
  await page.clickButton(C.common.next);
  await waitStep("pin", "step 3");
}

/** A case that stops on step 2, before the PIN is asked: the reason under its item. */
export async function stopsBeforePin(label: string, card: FakeCardSpec | null, expected: string, item: string, o: { setup?: () => Promise<() => Promise<void>>; silent?: boolean; screenshot?: string; requestId?: boolean; link?: string } = {}): Promise<void> {
  component.card = card;
  component.silent = o.silent ?? false;
  let undo: (() => Promise<void>) | undefined;
  await withCleanup(async () => {
    await open();
    await toRead();
    undo = await o.setup?.();
    const signs = componentCount("MakeSignature");
    const cardStates = cardStateCount();
    const r = await readCard();
    // An answer of the server the page cannot read: its request ID on the next line.
    const why = o.requestId ? r.why.split("\n")[0] : r.why;
    const idLine = o.requestId ? (r.why.split("\n")[1] ?? "") : "";
    check(!r.done && r.item === item && why === expected, `${label}: under "${item}": "${r.why}"`);
    if (o.requestId) {
      check(new RegExp("^" + fill(C.stops.request_id, { request_id: "[0-9a-f]{16}" }) + "$").test(idLine), `${label}: the request ID on the next line: "${idLine}"`);
      await checkReport(label, await page.text("[data-request-id]"));
    } else await checkReport(label, null);
    const list = await items("read");
    const at = READ_KEYS.indexOf(item);
    check(list[at]?.st === C.common.halted && list.every((i, index) => index === at || i.state === "" || i.state === "done"), `${label}: only its row says 停在這裡, finished checks stay done ${JSON.stringify(list.map((i) => i.state))}`);
    if (o.link) {
      const links = await page.eval<string[]>(`[...document.querySelectorAll('main a:not([data-report])')].map((a) => a.getAttribute("href") + " " + a.target + " " + a.rel)`);
      check(links.length === 1 && links[0] === `${o.link} _blank noopener noreferrer`, `${label}: the one link goes to ${o.link}, in a new tab ${JSON.stringify(links)}`);
    }
    if (o.screenshot) await screenshot(o.screenshot);
    await sleep(300);
    check(!(await page.eval<boolean>(`!!document.querySelector('#pin')`)), `${label}: no PIN field`);
    check(componentCount("MakeSignature") === signs, `${label}: nothing signed`);
    check(cardStateCount() === cardStates, `${label}: no card-state request`);
    check((await buttons()).some((b) => b.text === C.read.read_again && !b.disabled), `${label}: 再讀一次卡片`);
  }, () => {
    component.silent = false;
    return undo?.();
  });
}
