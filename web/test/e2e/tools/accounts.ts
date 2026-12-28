// Steps 4 and 5 as the screen shows them: the rows, the confirmation, and what comes after the submission.

import { C } from "./copy.ts";
import { page } from "./browser.ts";
import { waitStep, buttonTexts, linksOnScreen, whereText, withoutReport, messageText } from "./screen.ts";

/** One row of step 4 as the screen shows it. */
export interface RowSeen {
  platform: string;
  name: string;
  /** The field's value; null for a row without a field. */
  value: string | null;
  fixed: boolean;
  /** The account shown in a row without a field. */
  account: string;
  lines: string[];
  preview: boolean;
  why: string;
}

export interface AccountsSeen {
  state: string;
  /** Which screen of step 4: fill (rows to fill), declared (what the card declares, and the actions), edit (修改帳號清單), switch (改成別的帳號). */
  mode: string;
  /** With the card declaring accounts: [the platform's name, or "" with one platform; the account]. */
  current: [string, string][];
  /** The line of the last card proof, under what the card declares; "" if none. */
  last: string;
  /** The h1 of step 4. */
  title: string;
  lead: string[];
  rows: RowSeen[];
  buttons: string[];
  main: string;
  /** The href of each link on the screen. */
  links: string[];
}

export const rowsOnScreen = () =>
  page.eval<RowSeen[]>(`[...document.querySelectorAll('[data-row]')].map((r) => ({
    platform: r.dataset.row,
    name: r.querySelector('.plat-name').innerText,
    value: r.querySelector('input')?.value ?? null,
    fixed: r.hasAttribute('data-fixed'),
    account: r.querySelector('[data-row-account]')?.innerText ?? "",
    lines: [...r.querySelectorAll('[data-row-line]')].map((e) => e.innerText),
    preview: !!r.querySelector('button.pv'),
    why: r.querySelector('[data-row-message]')?.innerText ?? "",
  }))`);

export async function waitAccounts(): Promise<AccountsSeen> {
  await waitStep("accounts", "step 4");
  return {
    state: await page.eval<string>(`document.querySelector('[data-step="accounts"]').dataset.state`),
    mode: await page.eval<string>(`document.querySelector('[data-step="accounts"]').dataset.mode`),
    current: await page.eval<[string, string][]>(`[...document.querySelectorAll('[data-current-row]')].map((r) => [r.querySelector('.plat-name')?.innerText ?? "", r.querySelector('[data-current-account]').innerText])`),
    last: await page.text("[data-last]"),
    title: await page.text(`[data-step="accounts"] h1`),
    lead: await page.eval<string[]>(`[...document.querySelectorAll('[data-status], [data-fact]')].map((e) => e.innerText)`),
    rows: await rowsOnScreen(),
    buttons: await buttonTexts(),
    main: await page.text(),
    links: await linksOnScreen(),
  };
}

/** One row of step 5: the platform's name and ID, the account, what happens. */
interface ConfirmRowSeen {
  platform: string;
  name: string;
  id: string;
  account: string;
  kinds: string[];
}

export interface ConfirmSeen {
  intro: string;
  rows: ConfirmRowSeen[];
  buttons: string[];
  main: string;
  listedTogether: boolean;
  /** The points under the list. */
  points: string[];
  /** The words in bold ink in the points. */
  heed: string[];
  /** Everything bold in the points. */
  bold: string[];
  withdrawStays: boolean;
  /** One platform, in the frame: the sentence, the account, and each fact's name and value; "" or none when not there. */
  said: string;
  account: string;
  facts: string[][];
  title: string;
  /** The line above the buttons, with links to the terms and privacy statement. */
  agree: string;
  /** The parts of the screen in the document's order, by the attribute each has. */
  order: string[];
  /** Each link of the screen: its words, address, target and rel. */
  links: string[];
  where: string;
}

export async function waitConfirm(): Promise<ConfirmSeen> {
  await waitStep("confirm", "step 5");
  await page.waitFor(`!!document.querySelector('[data-confirm-sign]:enabled') || null`, "step 5 can be confirmed");
  return {
    intro: await page.text("[data-intro]"),
    rows: await page.eval<ConfirmRowSeen[]>(`[...document.querySelectorAll('dt[data-confirm-row]')].map((dt) => {
      const dd = document.querySelector('dd[data-confirm-row="' + dt.dataset.confirmRow + '"]');
      return {
        platform: dt.dataset.confirmRow,
        name: dt.firstChild.textContent.trim(),
        id: dt.querySelector('[data-platform-id]').innerText,
        account: dd.querySelector('[data-account]').innerText,
        kinds: [...dd.querySelectorAll('[data-kind]')].map((e) => e.innerText),
      };
    })`),
    buttons: await buttonTexts(),
    main: await page.text(),
    listedTogether: await page.eval<boolean>(`!!document.querySelector('[data-step="confirm"] [data-listed-together]')`),
    points: await page.eval<string[]>(`[...document.querySelectorAll('[data-points] li')].map((e) => e.innerText)`),
    heed: await page.eval<string[]>(`[...document.querySelectorAll('[data-points] strong.heed')].map((e) => e.innerText)`),
    bold: await page.eval<string[]>(`[...document.querySelectorAll('[data-points] *')].filter((e) => Number(getComputedStyle(e).fontWeight) > 500).map((e) => e.innerText)`),
    withdrawStays: await page.eval<boolean>(`!!document.querySelector('[data-withdraw-stays]')`),
    said: await page.eval<string>(`document.querySelector('[data-step="confirm"] [data-sentence]')?.innerText ?? ""`),
    account: await page.eval<string>(`document.querySelector('[data-step="confirm"] [data-framed-account]')?.innerText ?? ""`),
    facts: await page.eval<string[][]>(`[...document.querySelectorAll('[data-step="confirm"] [data-framed-facts] > div')].map((e) => [...e.children].map((x) => x.innerText))`),
    title: await page.text('[data-step="confirm"] h1'),
    agree: await page.text("[data-agree]"),
    order: await page.eval<string[]>(`[...document.querySelectorAll('[data-step="confirm"] :is(h1, [data-intro], [data-record], [data-points], [data-agree], .actions)')].map((e) => ["data-intro", "data-record", "data-points", "data-agree"].find((a) => e.hasAttribute(a)) ?? (e.tagName === "H1" ? "h1" : "buttons"))`),
    links: await page.eval<string[]>(`[...document.querySelectorAll('#app .col a')].map((a) => [a.textContent, a.getAttribute("href"), a.target, a.rel].join(" "))`),
    where: await whereText(),
  };
}

/** 修改帳號清單 (the card declares accounts, more than one platform): the rows, each changed on its own. */
export async function openEdit(): Promise<AccountsSeen> {
  await page.clickButton(C.accounts.edit_list);
  await page.waitFor(`document.querySelector('[data-step="accounts"][data-mode="edit"]') !== null`, "修改帳號清單", 10_000);
  return waitAccounts();
}

/**
 * Types the rows of step 4 (`entries`: platform → what to type, "" to empty
 * it) and presses 下一步. With the card declaring accounts, 修改帳號清單 first.
 */
export async function typeRows(entries: Record<string, string>): Promise<void> {
  if (!(await page.eval<boolean>(`!!document.querySelector('[data-account-field]')`))) await openEdit();
  for (const [platform, typed] of Object.entries(entries)) {
    await page.eval(`document.querySelector('#account-${platform}').value = ""`);
    if (typed !== "") await page.type(`#account-${platform}`, typed);
  }
  await page.clickButton(C.common.next);
}

/** The page is past the submission. */
export const AFTER_SUBMISSION = `(document.querySelector('[data-step="your-card"], [data-step="faces"], [data-step="face-record"], [data-step="withdrawn"]') || (location.pathname.startsWith("/p/") && document.readyState !== "loading"))`;
/** Where the submission led (your island proof; the card's page, or the screen of a difference, when everything was withdrawn), or where step 5 stopped: the reason under its item, or the message of step 5. */
export async function waitDoneOrMessage(): Promise<{ done: boolean; main: string; message: string; item: string }> {
  const r = await page.waitFor<string>(
    `${AFTER_SUBMISSION} ? "done" : (document.querySelector('[data-why]')?.innerText || document.querySelector('[data-message]')?.innerText ? "message" : null)`,
    "done or a message",
    120_000,
  );
  const halted = await page.eval<string>(`document.querySelector('[data-list="progress"] [data-state="halt"]')?.dataset.item ?? ""`);
  const message = withoutReport(await page.text("[data-why]")) || (await messageText());
  return { done: r === "done", main: await page.text(), message, item: halted };
}
