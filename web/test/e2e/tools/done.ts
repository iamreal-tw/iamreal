// After the submission: your island proof, hang it, the record, the card's page, and the checks of them.

import { SITE_DOMAIN, cardPath } from "../../../src/platforms.ts";
import { fill } from "../../../src/ui/copy.ts";
import { sleep } from "../cdp.ts";
import { facesLoaded } from "../faces.ts";
import { THREADS, check, THREADS_NAME, EXAMPLE, EXAMPLE_NAME } from "./run.ts";
import { C, K } from "./copy.ts";
import { PAGE_ORIGIN, worker, ROW, faceNamed } from "./server.ts";
import { page, browser } from "./browser.ts";
import { day } from "./days.ts";
import { step, checkHeader, stepLine, waitStep, buttons } from "./screen.ts";
import { pinGone } from "./steps.ts";
import { screenshot } from "./screenshots.ts";
import { shown } from "./try-step.ts";

/** How many card proofs done were checked to the end. */
export let doneScreens = 0;

/** What step 7 (put it on the profile) shows. */
interface HangSeen {
  title: string;
  link: string;
  /** What the QR code holds. */
  qr: string;
  why: string;
  /** The headings of the two things, the number and the words. */
  parts: string[];
  /** The sentence of the second thing (no demonstration on the web). */
  pasteSteps: string;
  /** The links to the accounts' profiles: [text, what a screen reader is told, href]. */
  profiles: [string, string, string][];
  withdrawnLink: boolean;
  otherCards: string[];
  buttons: string[];
  where: string;
  main: string;
}

/** What was recorded, as the first screen after the submission says it when there is something to say. */
interface RecordSeen {
  rows: [string, string, string[], boolean, string][];
  /** The section of what the proof log recorded is there. */
  shown: boolean;
  kindsUnreadable: boolean;
  /** Under the Threads row: what step 5 said, and that a switch was used. */
  expected: string;
  switchUsed: string;
  /** The first line of the screen itself (under the line of where in the steps). */
  first: string;
  where: string;
  title: string;
  buttons: string[];
  main: string;
}

/** What your island proof shows (card-proof.md, your island proof and the faces). */
interface YourCardSeen {
  title: string;
  where: string;
  /** The faces of the row, by code, in order; null when the list could not be had (faces.unavailable). */
  row: string[] | null;
  /** 換一張卡面 is there. */
  change: boolean;
  /** The button to the page of faces ("" without the row), and what it is to say. */
  allFaces: string;
  allFacesWanted: string;
  /** The face the big card shows ("" for the one the Worker draws itself), once its image is drawn. */
  drawn: string;
  /** The page's own small card is shown in place of the server's image (the face the Worker draws itself). */
  ownCard: boolean;
  /** The mark on it is the animated one. */
  ownMark: boolean;
  /** Its rows: [the platform's name, or "" where the screens speak of one platform; the account]. */
  ownRows: [string, string][];
  /** The line of the face's name and credit under the card. */
  credit: string;
  /** The buttons that share the card's page: [text, href]. */
  shares: [string, string][];
  /** 記得每三個月回來更新島民證明 is there. */
  comeBack: boolean;
  otherCards: string[];
  buttons: string[];
  /** The requests to choose a face the page sent while it was up, before 下一步. */
  chooseRequests: number;
  main: string;
}

export interface DoneSeen {
  yourCard: YourCardSeen | null;
  /** The requests to choose a face that 下一步 on your island proof sent. */
  nextRequests: number;
  /** The requests to draw a face the page sent from the submission until it left your island proof. */
  previews: number;
  /** Null when there is none: no account new or changed, or everything withdrawn. */
  hang: HangSeen | null;
  /** Your island proof, or the screen of a difference when everything was withdrawn; null when the submission led straight to the card's page. */
  record: RecordSeen | null;
  /** What the browser keeps, on the last screen, before its button (storageNow); "" when there was no screen. */
  storage: string;
  /** The path the page went to when the card proof was done, in this tab. */
  landed: string;
  /** The card's short ID, from that path. */
  sid: string;
  /** The card's page on the server. */
  pageHtml: string;
  /** The card's ordinal as its page on the server writes it (the number of 第 N 張島民證明); "" when no card is named. */
  pageOrdinal: string;
  /** The version in the address of the card page's link preview, as the page on the server writes it; "" when it has no image of its own. */
  pageVersion: string;
  /** The card's face as card-page gives it; "" for the one the Worker draws. */
  pageFace: string;
}

const recordRows = `[...document.querySelectorAll('dt[data-done-row]')].map((dt) => {
  const dd = dt.nextElementSibling;
  return [dt.innerText, dd.querySelector('.acct').innerText, [...dd.querySelectorAll('[data-kind]')].map((e) => e.innerText), dd.hasAttribute('data-mismatch'), dd.querySelector('[data-code]')?.innerText ?? ""];
})`;

const hangNow = () =>
  page.eval<HangSeen>(`({
    title: document.querySelector('[data-step="hang"] h1').innerText,
    link: document.querySelector('[data-link]')?.innerText ?? "",
    qr: document.querySelector('[data-qr]')?.dataset.qr ?? "",
    why: document.querySelector('[data-why-hang]')?.innerText ?? "",
    parts: [...document.querySelectorAll('.hang-part')].map((e) => e.innerText.replace(/\\s+/g, " ")),
    pasteSteps: document.querySelector('[data-paste-steps]')?.innerText ?? "",
    profiles: [...document.querySelectorAll('a[data-profile]')].map((a) => [a.innerText, a.getAttribute("aria-label"), a.getAttribute("href")]),
    withdrawnLink: !!document.querySelector('[data-withdrawn-link]'),
    otherCards: [...document.querySelectorAll('[data-other-cards]')].map((e) => e.innerText),
    buttons: [...document.querySelectorAll('[data-step="hang"] button')].map((b) => b.textContent),
    where: document.querySelector('[data-where]').innerText,
    main: document.querySelector('main').innerText,
  })`);

const recordNow = () =>
  page.eval<RecordSeen>(`({
    rows: ${recordRows},
    shown: !!document.querySelector('[data-record]'),
    kindsUnreadable: !!document.querySelector('[data-kinds-unreadable]'),
    expected: document.querySelector('dd[data-done-row="${THREADS}"] [data-expected]')?.innerText ?? "",
    switchUsed: document.querySelector('dd[data-done-row="${THREADS}"] [data-switch-used]')?.innerText ?? "",
    first: document.querySelector('[data-step]').innerText.split("\\n").filter(Boolean)[0],
    where: document.querySelector('[data-where]').innerText,
    title: document.querySelector('[data-step] h1').innerText,
    buttons: [...document.querySelectorAll('main .actions button')].map((b) => b.textContent),
    main: document.querySelector('main').innerText,
  })`);

/** The requests to choose a face the page sent since your island proof came up (`chooseBase`): the browser's, as the page may have left. */
export const chosenInAll = () => browser.requests.filter((x) => x.url === `${PAGE_ORIGIN}/api/v1/card-face`).length;
let chooseBase = 0;
/** The requests to draw a face the page ever sent, and how many of them when the last submission began (finish). */
export const previewsInAll = () => browser.requests.filter((x) => x.url === `${PAGE_ORIGIN}/api/v1/face-preview`).length;
export const tally = { previewsAtSubmission: 0, choicesAtSubmission: 0 };
export const chooseRequests = async () => chosenInAll() - chooseBase;

/** The button to the page of faces: the number is the server's list's, which has no limited face (#2046). */
export const allFacesButton = async (): Promise<string> => {
  const { faces } = (await (await worker.fetch("/api/v1/faces")).json()) as { faces: unknown[] };
  return fill(C.faces.all, { count: faces.length });
};

export const yourCardNow = () =>
  page.eval<Omit<YourCardSeen, "chooseRequests" | "allFacesWanted">>(`({
    title: document.querySelector('[data-step="your-card"] h1').innerText,
    where: document.querySelector('[data-where]').innerText,
    row: document.querySelector('[data-faces-unavailable]') ? null : [...document.querySelectorAll('[data-face-row] [data-face]')].map((b) => b.dataset.face),
    change: !!document.querySelector('[data-faces-change]'),
    allFaces: document.querySelector('[data-faces-all]')?.textContent ?? "",
    drawn: document.querySelector('[data-face-card]').dataset.drawn,
    ownCard: !!document.querySelector('[data-step="your-card"] [data-proof]:not([hidden])') && !!document.querySelector('[data-face-card]').closest('[hidden]'),
    ownMark: !!document.querySelector('[data-step="your-card"] [data-proof] svg.logo-animated'),
    ownRows: [...document.querySelectorAll('[data-proof] [data-card-row]')].map((r) => [r.querySelector('[data-card-platform]')?.innerText ?? "", r.querySelector('[data-card-account]').innerText]),
    credit: document.querySelector('[data-face-credit]').innerText,
    shares: [...document.querySelectorAll('a[data-share]')].map((a) => [a.innerText, a.getAttribute("href")]),
    comeBack: !!document.querySelector('[data-return]'),
    otherCards: [...document.querySelectorAll('[data-other-cards]')].map((e) => e.innerText),
    buttons: [...document.querySelectorAll('main .actions button')].map((b) => b.textContent),
    main: document.querySelector('main').innerText,
  })`);

/** Everything the page's origin keeps in this browser, as one string. */
export const storageNow = () =>
  page.eval<string>(`(async () => {
    const all = (s) => Object.fromEntries(Array.from({ length: s.length }, (_, i) => s.key(i)).sort().map((k) => [k, s.getItem(k)]));
    return JSON.stringify({ local: all(localStorage), session: all(sessionStorage), idb: (await indexedDB.databases()).map((d) => d.name), caches: await caches.keys(), cookies: document.cookie });
  })()`);

/** The measures of the last card proof done, read before the page leaves. */
export let lastTimings: [string, number][] = [];

export interface DoneOptions {
  /** A designer face the entry link must preview before your island proof. */
  linkedDesignerFace?: string;
  /** The screenshots' prefix. */
  shots?: string;
  /** What to do on your island proof before 下一步. */
  faces?: () => Promise<void>;
  /** What to do on the last screen there is (hang it, or your island proof) before its button. */
  last?: () => Promise<void>;
}

/** The card's page the last card proof ended on. */
export let lastLanded = "";

/**
 * After the submission, through every screen there is, to the card's page,
 * which the page goes to in the same tab: your island proof and, with an
 * account new or changed, step 7.
 */
export async function doneSeen(o: DoneOptions = {}): Promise<DoneSeen> {
  let hang: HangSeen | null = null;
  let yourCard: YourCardSeen | null = null;
  let record: RecordSeen | null = null;
  let nextRequests = 0;
  let previews = 0;
  let storage = "";
  lastTimings = [];
  if (o.linkedDesignerFace !== undefined) {
    await waitStep("faces", "the designer face from the entry link");
    await facesLoaded(page, "the linked designer face is drawn");
    const shown = await page.eval<string>(`document.querySelector('[data-face-card]').dataset.drawn`);
    check(shown === o.linkedDesignerFace, `the face from the entry link is previewed (${shown})`);
    check(await page.text("[data-face-designer-notice]:not([hidden])") === C.faces.designer_notice, "the linked designer face shows the notice before confirmation");
    check(chosenInAll() === tally.choicesAtSubmission, "opening the linked designer preview does not choose it");
    await page.clickButton(C.common.back);
    await waitStep("your-card", "back from the linked designer preview");
  }
  if (await page.eval<boolean>(`!!${step("your-card")}`)) {
    await checkHeader("your-card", "your island proof");
    check(await pinGone(), "your island proof: the PIN is nowhere on the page");
    lastTimings = await page.eval<[string, number][]>(`performance.getEntriesByType("measure").map((e) => [e.name, Math.round(e.duration)])`);
    await page.eval(`performance.clearResourceTimings()`);
    chooseBase = chosenInAll();
    const previewsBefore = tally.previewsAtSubmission;
    await facesLoaded(page, "your island proof: the faces and the card");
    await page.waitFor(`!!document.querySelector('[data-display-ready]') || null`, "your island proof: the available sharing links");
    if (o.faces) await o.faces();
    yourCard = { ...(await yourCardNow()), allFacesWanted: await allFacesButton(), chooseRequests: await chooseRequests() };
    record = await recordNow();
    if (o.shots) await sleep(1500); // the mark's animation on the small card, played out
    if (o.shots) await screenshot(`${o.shots}-6-your-card`);
    // Nothing to hang: 完成 goes to the card's page.
    const goesOn = !record.where.includes(stepLine(6, 6));
    if (!goesOn) await o.last?.();
    storage = await storageNow();
    await page.clickButton(goesOn ? C.common.next : C.common.done);
    if (goesOn) await waitStep("hang", "下一步: hang it");
    else await page.waitFor(`location.pathname.startsWith("/p/") || null`, "完成: the card's page", 30_000);
    nextRequests = (await chooseRequests()) - yourCard.chooseRequests;
    previews = previewsInAll() - previewsBefore;
  } else if (await page.eval<boolean>(`!!${step("withdrawn")}`)) {
    record = await recordNow();
    if (o.shots) await screenshot(`${o.shots}-6-withdrawn`);
    await page.clickButton(C.common.next);
  }
  if (await page.eval<boolean>(`!!${step("hang")}`)) {
    hang = await hangNow();
    if (o.shots) await screenshot(`${o.shots}-7-hang`);
    await o.last?.();
    storage = await storageNow();
    await page.clickButton(C.common.done);
  }
  const landed = await page.waitFor<string>(`(location.pathname.startsWith("/p/") && document.readyState !== "loading" && location.pathname + location.search) || null`, "the card's page", 30_000);
  const sid = /^\/p\/([0-9A-Z]{10})$/.exec(landed)?.[1] ?? "";
  lastLanded = landed;
  // Its count would say it was opened from the card proof page (ADR-0039: not joined to a card proof).
  check((await page.eval<string>("document.referrer")) === "", "the card's page was opened without a Referer");
  return { yourCard, nextRequests, previews, hang, record, storage, landed, sid, ...(await cardPage(sid)) };
}

/**
 * What the card's page on the server writes: the proof log's, not the
 * answer's. The ordinal, and the version of its link preview's image.
 */
async function cardPage(sid: string): Promise<{ pageHtml: string; pageOrdinal: string; pageVersion: string; pageFace: string }> {
  if (sid === "" || !/^[0-9A-Z]{10}$/.test(sid)) return { pageHtml: "", pageOrdinal: "", pageVersion: "", pageFace: "" };
  const html = await (await worker.fetch(`/${cardPath(sid)}`)).text();
  return {
    pageHtml: html,
    pageFace: (await cardFaceNow(sid)).face ?? "",
    // On the card (第 N 張), or above the title of a card with no account (第 N 張島民證明): design/copy/proof-page.md sections 1 and 5.
    pageOrdinal: /<p class="(?:card-ordinal">第 ([0-9,]+) 張|ordinal">第 ([0-9,]+) 張島民證明)<\/p>/.exec(html)?.slice(1).find((n) => n !== undefined) ?? "",
    pageVersion: new RegExp(`<meta property="og:image" content="[^"]*/${sid}/card\\.png\\?v=([0-9a-f]+)">`).exec(html)?.[1] ?? "",
  };
}

export interface DoneExpected extends Pick<DoneOptions, "linkedDesignerFace"> {
  label: string;
  /** The card's list after the record: [name, account]; empty when everything was withdrawn. */
  card: [string, string][];
  /**
   * The record's rows: [name, account, kind sentences]; null when the
   * answer's kinds could not be read. The screen shows them only where they
   * differ from what step 5 said (`mismatch`); elsewhere, that they do not
   * differ is what is checked.
   */
  record: [string, string, string[]][] | null;
  /** Step 7 is there; by default by `record` (a row that is not unchanged), and not when the kinds could not be read (the card proofs here whose kinds are not change no account). */
  hangs?: boolean;
  /** The card declared an account before: no row of faces (#1002). By default by `record` (a row recorded as unchanged, a switch or a withdrawal), and so when the kinds could not be read. */
  had?: boolean;
  withdrawnLink?: boolean;
  otherCards?: string[];
  /** Platforms whose recorded kind is not what step 5 said: the code kind_mismatch under them. */
  mismatch?: string[];
  /** The one platform's name, when the screens speak of one platform. */
  single?: string;
  /** The page has no ordinal to share: the answer was not read, or the record was found in the card's state. */
  unnumbered?: boolean;
  /** What to do on your island proof before 下一步: choosing a face (the checks of its own are in it). */
  faces?: () => Promise<void>;
  /** The face the test pressed just before 下一步: one request in all, and the card's page has it. */
  chosenOnNext?: string;
}

/** The title of a card's page with no account (design/copy/proof-page.md, section 5). */
export const NO_ACCOUNT = "這張島民證明現在沒有任何帳號";

/** The version of the link shared, and the day, of each card's last card proof. */
const versions = new Map<string, { day: number; version: string }>();

export function checkDone(o: DoneExpected, d: DoneSeen | null, message = ""): void {
  if (!check(d !== null, `${o.label}: done ${message}`)) return;
  const { hang, record: rec, sid } = d!;
  const withdrawAll = o.card.length === 0;
  const mismatch = o.mismatch ?? [];
  const hangs = !withdrawAll && (o.hangs ?? (o.record !== null && o.record.some(([, , kinds]) => JSON.stringify(kinds) !== JSON.stringify([K.unchanged]))));
  const steps = withdrawAll || !hangs ? 6 : 7;
  check(d!.landed === `/${cardPath(sid)}` && sid !== "", `${o.label}: ends on the card's own page, in this tab ${d!.landed}`);
  check(!/[✓✔]/.test((hang?.main ?? "") + (rec?.main ?? "")), `${o.label}: no check mark`);
  doneScreens++;
  shown.push(sid);
  // The server's page of it (the browser may show one it kept for up to 60 seconds: a card proof by hand takes longer).
  if (withdrawAll) {
    check(d!.pageHtml.includes(NO_ACCOUNT), `${o.label}: the card's page says it has no account now`);
    check(hang === null && d!.yourCard === null, `${o.label}: everything withdrawn, no your island proof, no hang it`);
    if (!check((rec !== null) === mismatch.length > 0, `${o.label}: everything withdrawn, ${mismatch.length ? "a screen for the difference" : "straight to the card's page"}`) || rec === null) return;
    check(rec.title === C.done.withdraw_all && JSON.stringify(rec.buttons) === JSON.stringify([C.common.next]), `${o.label}: "${rec.title}", 下一步 ${JSON.stringify(rec.buttons)}`);
  } else {
    for (const [name, account] of o.card) if (name === THREADS_NAME) check(d!.pageHtml.includes(account), `${o.label}: the card's page has ${account}`);
    if (!check(rec !== null, `${o.label}: your island proof`)) return;
  }
  // What is rare about the record, on the first screen after the submission.
  check(rec!.where.includes(stepLine(6, steps)), `${o.label}: 第 6 步，共 ${steps} 步 "${rec!.where}"`);
  check(rec!.main.includes(C.done.mismatch) === mismatch.length > 0 && rec!.shown === mismatch.length > 0, `${o.label}: what the proof log recorded ${mismatch.length ? "is shown, it differs" : "is not shown: it is what step 5 said"}`);
  if (o.record === null) {
    check(rec!.kindsUnreadable && rec!.first === C.done.kinds_unreadable && rec!.rows.length === 0, `${o.label}: the kinds could not be read: that sentence, first of all "${rec!.first}"`);
  } else if (mismatch.length > 0) {
    check(rec!.first === C.done.mismatch, `${o.label}: the difference, first of all "${rec!.first}"`);
    const rows = rec!.rows.map((x) => [x[0], x[1], x[2]]);
    check(JSON.stringify(rows) === JSON.stringify(o.record), `${o.label}: the record's rows ${JSON.stringify(rows)}`);
    const recordLine = withdrawAll ? C.done.record_withdraw_all : o.single ? C.done.record_single : C.done.record_list;
    check(rec!.main.includes(recordLine), `${o.label}: the record's line "${recordLine}"`);
    const differs = rec!.rows.filter((x) => x[3]).map((x) => x[0]);
    const want = mismatch.map((p) => (p === THREADS ? THREADS_NAME : p === EXAMPLE ? EXAMPLE_NAME : p));
    check(JSON.stringify(differs) === JSON.stringify(want) && rec!.rows.every((x) => x[4] === (x[3] ? "kind_mismatch" : "")), `${o.label}: what the server recorded and what step 5 said differ on ${want.join(", ")} (kind_mismatch)`);
    const sidLine = fill(C.done.short_id, { short_id: sid });
    check(rec!.main.includes(sidLine), `${o.label}: ${sidLine}`);
  } else {
    check(!rec!.kindsUnreadable, `${o.label}: the kinds were read`);
  }
  if (withdrawAll) return;
  // Your island proof: the card, the row of faces or 換一張卡面, sharing, when to come back; 下一步 or 完成 (card-proof.md, your island proof and the faces).
  const y = d!.yourCard;
  if (!check(y !== null, `${o.label}: your island proof`)) return;
  check(y!.title === C.faces.title, `${o.label}: your island proof "${y!.title}"`);
  const had = o.had ?? (o.record === null || o.record.some(([, , kinds]) => kinds.some((k) => k !== K.first && k !== K.again)));
  if (had) {
    check(y!.change && JSON.stringify(y!.row) === "[]", `${o.label}: the card had an account: ${C.faces.change}, no row of faces ${JSON.stringify(y!.row)}`);
    check(!y!.main.includes(C.faces.pick) && !y!.allFaces, `${o.label}: the card had an account: no ${C.faces.pick}, no button to all the faces`);
    // The card itself, where it has a face: the web has the server draw it with `face-preview` too (#736, 25).
    const own = d!.pageFace === "" ? 0 : 1;
    const linked = o.linkedDesignerFace !== undefined && o.linkedDesignerFace !== d!.pageFace ? 1 : 0;
    if (!o.faces) check(d!.previews === own + linked, `${o.label}: no row, only the current and linked faces drawn (${d!.previews}, of ${own + linked})`);
  } else {
    check(!y!.change && JSON.stringify(y!.row) === JSON.stringify(ROW), `${o.label}: the row of faces, as the server gives it ${JSON.stringify(y!.row)}`);
    check(y!.main.includes(C.faces.pick) && y!.allFaces === y!.allFacesWanted, `${o.label}: ${C.faces.pick}, "${y!.allFaces}"`);
  }
  const onward = hangs ? C.common.next : C.common.done;
  check(JSON.stringify(y!.buttons) === JSON.stringify([onward]), `${o.label}: your island proof, ${onward} only ${JSON.stringify(y!.buttons)}`);
  // No face picked: the card's face as card-page gives it (the one the card chose in an earlier card proof, or the one the Worker draws, with no name or credit).
  if (!o.faces) {
    const want = d!.pageFace === "" ? "" : `${faceNamed(d!.pageFace).name}\u3000${faceNamed(d!.pageFace).credit}`;
    check(y!.chooseRequests === 0 && d!.nextRequests === 0 && y!.drawn === d!.pageFace && y!.credit === want, `${o.label}: no face picked: the card's face as card-page gives it (${d!.pageFace || "the Worker's own"}), nothing sent to choose a face, not even by 下一步 (${y!.chooseRequests}, ${d!.nextRequests}, "${y!.drawn}", "${y!.credit}")`);
  }
  if (o.chosenOnNext) check(y!.chooseRequests + d!.nextRequests === 1, `${o.label}: the face pressed before 下一步 was chosen, one request (${y!.chooseRequests}, ${d!.nextRequests})`);
  else if (o.faces) check(d!.nextRequests === 0, `${o.label}: 下一步 sent nothing more (${d!.nextRequests})`);
  // The page's own small card, where the server has no image of it: what the card declares after the record.
  const card = o.single ? o.card.map(([, account]) => ["", account]) : o.card;
  check(!y!.ownCard || (JSON.stringify(y!.ownRows) === JSON.stringify(card) && y!.ownMark), `${o.label}: the small card, with the mark's animation, lists ${JSON.stringify(y!.ownRows)}`);
  if (!o.unnumbered) check(/^[1-9][0-9,]*$/.test(d!.pageOrdinal), `${o.label}: the card's page writes its ordinal "${d!.pageOrdinal}"`);
  // The account the card declares on Threads, as the card writes it; a card with none there has nothing to share on it.
  const threads = o.card.find(([name]) => name === THREADS_NAME)?.[1];
  const sentence = (account: string): string => (o.unnumbered ? fill(C.done.share_text_unnumbered, { platform: THREADS_NAME, account }) : fill(C.done.share_text, { ordinal: d!.pageOrdinal, platform: THREADS_NAME, account }));
  // The card's page with the version of its preview, as the answer gave it: the page's own (card-proof.md, sharing to
  // Threads). An answer that is not read (unnumbered) has none either.
  const version = o.unnumbered ? "" : d!.pageVersion;
  if (!o.unnumbered && (o.single || o.card.some(([name]) => name === THREADS_NAME))) check(version !== "", `${o.label}: the card's page has an image of its own, whose version the link shared carries`);
  // The card's page says another day after a card proof of another day: so does the version, and the link shared is another.
  const before = versions.get(sid);
  if (before !== undefined && before.day < day && version !== "") check(before.version !== version, `${o.label}: ${day - before.day} days after the last card proof the link shared is another (${before.version}, ${version})`);
  if (version !== "") versions.set(sid, { day, version });
  const link = `https://${SITE_DOMAIN}/${cardPath(sid)}${version === "" ? "" : `?v=${version}`}`;
  const shares = threads === undefined ? [] : [[fill(C.done.share, { platform: THREADS_NAME }), `https://www.threads.com/intent/post?text=${encodeURIComponent(`${sentence(threads)}\n${link}`)}`]];
  if (!o.chosenOnNext) check(JSON.stringify(y!.shares) === JSON.stringify(shares), `${o.label}: sharing to Threads on your island proof, the text${o.unnumbered ? " without a number" : " with the card's ordinal"}, its Threads account and the card's page ${JSON.stringify(y!.shares)}`);
  check(y!.comeBack && y!.main.includes(C.done.return_title) && y!.main.includes(C.done.return_note), `${o.label}: your island proof, when to come back`);
  // The other cards that declare an account: on the last screen there is.
  const others = (o.otherCards ?? []).map((a) => fill(C.done.other_cards, { account: a }));
  check(JSON.stringify([y!.otherCards, hang?.otherCards ?? []]) === JSON.stringify(hangs ? [[], others] : [others, []]), `${o.label}: other cards ${JSON.stringify([y!.otherCards, hang?.otherCards])}`);
  if (!check((hang !== null) === hangs, `${o.label}: ${hangs ? "an account new or changed: step 7" : "no account new or changed: no step 7"}`) || hang === null) return;
  const h = hang;
  check(h.where.includes(stepLine(7)), `${o.label}: 第 7 步，共 7 步 "${h.where}"`);
  // No "連結放好了嗎？", no sentence about a new card: two things (card-proof.md, step 6).
  check(!h.main.includes(C.done.open_proof), `${o.label}: step 7 has no link to the card's page`);
  const hangTitle = o.single ? fill(C.hang.title_single, { platform: o.single }) : C.hang.title;
  check(h.title === hangTitle, `${o.label}: step 7's title "${h.title}"`);
  check(h.why === (o.single ? C.hang.why_single : C.done.anyone), `${o.label}: why put it on "${h.why}"`);
  const parts = [`1 ${C.hang.copy}`, `2 ${fill(C.hang.part_paste, { platform: THREADS_NAME })}`];
  check(JSON.stringify(h.parts) === JSON.stringify(parts), `${o.label}: step 7's two things ${JSON.stringify(h.parts)}`);
  check(h.pasteSteps === C.hang.paste_steps, `${o.label}: the second thing in one sentence "${h.pasteSteps}"`);
  check(h.link === `${SITE_DOMAIN}/${cardPath(sid)}`, `${o.label}: the link is the card's page ${h.link}`);
  check(h.qr === `https://${SITE_DOMAIN}/hang/${sid}`, `${o.label}: the QR code holds the card's page to hang it from ${h.qr}`);
  const profiles = o.card
    .filter(([name]) => name === THREADS_NAME)
    .map(([, account]) => [fill(C.hang.open_threads, { platform: THREADS_NAME }), fill(C.done.open_profile, { account, platform: THREADS_NAME }), `https://www.threads.com/${account}`]);
  check(JSON.stringify(h.profiles) === JSON.stringify(profiles), `${o.label}: the links to the profiles ${JSON.stringify(h.profiles)}`);
  check(h.withdrawnLink === !!o.withdrawnLink, `${o.label}: ${o.withdrawnLink ? "says" : "does not say"} the withdrawn account's link can go`);
  check(JSON.stringify(h.buttons) === JSON.stringify([C.hang.copy, C.common.done]), `${o.label}: step 7's buttons ${JSON.stringify(h.buttons)}`);
}

/** The card page as the Worker says it now (docs/api/card-proof.md, card-page): its face's code and its link preview's version. */
export async function cardFaceNow(sid: string): Promise<{ face: string | null; version: string }> {
  const r = await worker.fetch("/api/v1/card-page", { method: "POST", body: JSON.stringify({ short_id: sid }) });
  // No card of the short ID with an account on Threads: no card page to ask about.
  if (r.status === 404) return { face: null, version: "" };
  const b = (await r.json()) as { cards: { face: { code: string } | null; card_image_version: string }[] };
  // An answer of another form fails here, not as a card with no face.
  if (b.cards.length !== 1) throw new Error(`card-page: ${b.cards.length} cards of ${sid}`);
  return { face: b.cards[0]!.face?.code ?? null, version: b.cards[0]!.card_image_version };
}

/** On step 7: 複製連結, the links, the QR code; and the page itself, still the card proof page. */
export async function hangActions(): Promise<void> {
  check(!(await page.eval<boolean>("crossOriginIsolated")), `the page on ${PAGE_ORIGIN} runs without cross-origin isolation`);
  // 複製連結: the whole https:// address of the card's page, to the clipboard.
  const link = await page.text("[data-link]");
  await page.clickButton(C.hang.copy);
  await page.waitFor(`[...document.querySelectorAll('main button')].some((b) => b.textContent === ${JSON.stringify(C.done.copied)}) || null`, "已複製", 5_000).catch(() => undefined);
  const clip = await page.eval<string>(`navigator.clipboard.readText()`).catch((e) => `(${e.message})`);
  check(clip === `https://${link}` && clip.startsWith(`https://${SITE_DOMAIN}/p/`), `複製連結 copied ${clip}`);
  check((await buttons()).some((b) => b.text === C.done.copied), "the button says 已複製");
  // Every link under the header opens a new tab: the steps are still there to come back to.
  const links = await page.eval<string[]>(`[...document.querySelectorAll('main .col a')].map((a) => a.target + " " + a.rel)`);
  check(links.length >= 1 && links.every((h) => h === "_blank noopener noreferrer"), `step 7: every link opens a new tab ${JSON.stringify(links)}`);
  // The QR code is drawn on the page from what it holds, and nothing is asked of another origin for it.
  check(await page.eval<boolean>(`!!document.querySelector('[data-qr] svg path.qr-dark')?.getAttribute("d")`), "step 7: the QR code is an SVG drawn on the page");
}
