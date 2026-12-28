// The faces: the one on the card, choosing one, sharing it, the page of all of them.

import { sleep } from "../cdp.ts";
import { facesLoaded } from "../faces.ts";
import { check } from "./run.ts";
import { C } from "./copy.ts";
import { faceNamed, worker, CATEGORIES, ROW } from "./server.ts";
import { page, browser, sharedTo, windowCalls } from "./browser.ts";
import { waitStep, stepLine, messageText } from "./screen.ts";
import { screenshot } from "./screenshots.ts";
import { intercept } from "./intercept.ts";
import { tooMany } from "./turned-away.ts";
import { allFacesButton, cardFaceNow, chooseRequests, yourCardNow } from "./done.ts";

const designerNotice = () => page.eval<string>(`document.querySelector('[data-face-designer-notice]:not([hidden])')?.innerText ?? ""`);
const faceShown = () => page.eval<{ face: string; credit: string; creditLink: string; pressed: string[] }>(`({
  face: document.querySelector('[data-face-card]').dataset.drawn ?? "(not drawn)",
  credit: document.querySelector('[data-face-credit]').innerText,
  creditLink: document.querySelector('[data-face-credit-link]')?.getAttribute("href") ?? "",
  pressed: [...document.querySelectorAll('[data-face][aria-pressed="true"]')].map((b) => b.dataset.face),
})`);
/** Presses a face's thumbnail and waits for the big card to show it. */
async function pickFace(code: string, label: string): Promise<void> {
  await page.click(`button[data-face="${code}"]`);
  await page.waitFor(`document.querySelector('[data-face-card]')?.dataset.drawn === ${JSON.stringify(code)} || null`, `${label}: the preview of ${code}`, 30_000);
  const f = await faceShown();
  const want = faceNamed(code);
  check(f.credit === `${want.name}\u3000${want.credit}` && f.creditLink === want.creditUrl && JSON.stringify(f.pressed) === JSON.stringify([code]), `${label}: ${code} pressed: the card is its preview, its name and credit under it ${JSON.stringify(f)}`);
}

/** Waits until the server has `code`, and the page shares the link of its version. */
async function chosenOnServer(sid: string, code: string, label: string): Promise<string> {
  for (let i = 0; i < 300; i++) {
    const now = await cardFaceNow(sid);
    if (now.face === code && (await page.eval<string>(`document.querySelector('a[data-share]')?.href ?? ""`)).endsWith(encodeURIComponent(`?v=${now.version}`))) return now.version;
    await sleep(100);
  }
  check(false, `${label}: the server has ${code}, and the link shared its version ${JSON.stringify(await cardFaceNow(sid))}`);
  return "";
}

/** A face pressed, its preview not waited for. */
const pressFace = (code: string) => page.click(`button[data-face="${code}"]`);

/** The tabs of the browser now. */
export const tabsOpen = async (): Promise<number> => ((await browser.send("Target.getTargets")).targetInfos as { type: string }[]).filter((t) => t.type === "page").length;

/**
 * A face pressed and 分享到 Threads right after it, before the face was sent
 * (#879): the tab opens at the click, and goes to Threads once the server has
 * the face, with the link of its version. What that link says: its page's
 * preview is the card with that face.
 */
async function shareFace(sid: string, code: string, label: string): Promise<string> {
  const before = { shared: sharedTo.length, calls: windowCalls.length, chosen: await chooseRequests() };
  await pressFace(code);
  await page.click("a[data-share]");
  for (let i = 0; i < 300 && sharedTo.length === before.shared; i++) await sleep(100);
  if (!check(sharedTo.length === before.shared + 1, `${label}: ${code}, 分享到 Threads: a tab went to Threads`)) return "";
  const { url, referer, sessionId } = sharedTo.at(-1)!;
  check(JSON.stringify(windowCalls.slice(before.calls)) === JSON.stringify([{ url: "about:blank", name: "_blank", features: "undefined", opened: true }]), `${label}: the tab was opened in the click ${JSON.stringify(windowCalls.slice(before.calls))}`);
  check(referer === "", `${label}: no Referer to Threads "${referer}"`);
  check((await chooseRequests()) === before.chosen + 1, `${label}: ${code} was sent once (${(await chooseRequests()) - before.chosen})`);
  const link = (new URL(url).searchParams.get("text") ?? "").split("\n")[1] ?? "";
  const version = new URL(link).searchParams.get("v") ?? "";
  // The link, read as Threads reads it.
  const html = await (await worker.fetch(new URL(link).pathname + new URL(link).search)).text();
  const image = /<meta property="og:image" content="https:\/\/[^/"]+([^"]+)">/.exec(html)?.[1] ?? "";
  const preview = Buffer.from(await (await worker.fetch(image)).arrayBuffer());
  const want = Buffer.from(await (await worker.fetch("/api/v1/face-preview", { method: "POST", body: JSON.stringify({ short_id: sid, face: code }) })).arrayBuffer());
  check(image.endsWith(`?v=${version}`) && preview.length > 10_000 && preview.equals(want), `${label}: the link's preview is the card with ${code} (${image}, ${preview.length} bytes)`);
  check((await faceShown()).pressed.join() === code, `${label}: the page shows ${code} still`);
  const target = browser.sessions.get(sessionId)?.targetId;
  // Closed is answered before the tab is gone: whoever counts the tabs next would count it.
  const open = await tabsOpen();
  if (target) {
    await browser.send("Target.closeTarget", { targetId: target }).catch(() => undefined);
    for (let i = 0; i < 50 && (await tabsOpen()) >= open; i++) await sleep(100);
  }
  await page.send("Page.bringToFront");
  return link;
}

/** How long the server takes to draw a preview in `faceAtOnce`: about what it takes on the maintainer's network (#880). */
const PREVIEW_MS = 1_000;

/**
 * Presses a face and says how long after the press the picture on the big
 * card was another one, by its pixels (#880): whatever drew it.
 */
async function pressedToChanged(code: string): Promise<number> {
  await page.eval(`void (window.changedAfter = new Promise((done) => {
    const canvas = document.querySelector("[data-face-card]");
    // Beside the words: the right half of the card, in its middle.
    const seen = () => canvas.closest("[hidden]") ? "" : canvas.getContext("2d").getImageData(700, 250, 250, 120).data.join();
    const before = seen();
    let at = null;
    document.querySelector('button[data-face="${code}"]').addEventListener("click", () => (at = performance.now()), { once: true, capture: true });
    const look = () => (at !== null && seen() !== before ? done(performance.now() - at) : requestAnimationFrame(look));
    requestAnimationFrame(look);
  }))`);
  await pressFace(code);
  return Math.round(await page.eval<number>(`Promise.race([window.changedAfter, new Promise((done) => setTimeout(() => done(99_999), 10_000))])`));
}

/**
 * A face not pressed before, the server taking its time to draw it (#880):
 * the card is another picture at once; the server's image takes its place
 * when it comes, and one that comes late not the place of a face pressed
 * since. Not drawn at all (too many asked), the card stays the face pressed,
 * and the screen says nothing of it.
 */
async function faceAtOnce(code: string, others: string[], label: string): Promise<void> {
  const drawn = (c: string) => page.waitFor(`document.querySelector('[data-face-card]')?.dataset.drawn === ${JSON.stringify(c)} || null`, `${label}: the server's image of ${c}`, 10_000);
  const before = others.at(-1)!;
  let turnedAway = 0;
  const undoTooMany = await intercept("*/api/v1/face-preview", async (p) => {
    turnedAway++;
    await tooMany(p, 429, "rate_limited");
  });
  try {
    const ms = await pressedToChanged(code);
    await sleep(500);
    await screenshot("first-6-faces-thumbnail");
    const f = await faceShown();
    const blank = await page.eval<boolean>(`document.querySelector("[data-face-card]").getContext("2d").getImageData(700, 250, 250, 120).data.every((x) => x === 0)`);
    check(turnedAway === 1 && ms < 100 && !blank && f.pressed.join() === code && f.credit.startsWith(faceNamed(code).name), `${label}: the preview turned away (${turnedAway}): the card is the face pressed all the same, after ${ms} ms ${JSON.stringify(f)}`);
    check((await page.eval<string>(`document.querySelector("[data-message]")?.innerText ?? ""`)) === "", `${label}: the preview turned away: nothing to say`);
    await pressFace(before);
    await drawn(before);
  } finally {
    await undoTooMany();
  }
  const undo = await intercept("*/api/v1/face-preview", async (p) => {
    await sleep(PREVIEW_MS);
    await page.send("Fetch.continueRequest", { requestId: p.requestId });
  });
  try {
    const ms = await pressedToChanged(code);
    console.log(`   ${label}: the card changed ${ms} ms after the press, the preview asked ${PREVIEW_MS} ms late`);
    check(ms < 100, `${label}: a face not pressed before: the card changed within 100 ms (${ms} ms)`);
    for (const other of others) await pressFace(other);
    const last = others.at(-1)!;
    await drawn(last);
    await sleep(PREVIEW_MS + 300);
    check((await faceShown()).face === last && (await faceShown()).pressed.join() === last, `${label}: the image that came late did not take the place of the face pressed last ${JSON.stringify(await faceShown())}`);
  } finally {
    await undo();
  }
}

/**
 * The first card proof's island proof: a face of the row pressed is chosen,
 * sent on its own; several pressed in a row, the last one only; 分享到 Threads
 * right after a press, twice, with another link each time; a face that was
 * not chosen. 看全部 N 張卡面 opens the page of faces (the card at the top, the
 * categories in the server's order; a face of the row not sent yet is sent
 * first). A face there is only previewed: 上一步 goes back without it,
 * 換成這一張 with it (#1001).
 */
export async function chooseFaces(): Promise<void> {
  const label = "choosing a face";
  // The list as the page has it: read before the card chooses a face, since 熱門 is by the cards that chose each (#899), and the
  // page keeps the list it read when it opened (the answer's `Cache-Control`).
  const listed = (await (await worker.fetch("/api/v1/faces")).json()) as { categories: { code: string; name: string; faces: string[] }[] };
  const y = await yourCardNow();
  check(y.drawn === "" && y.ownCard && y.credit === "", `${label}: at first the card the Worker draws itself: the page's own small card in its place, no name or credit ${JSON.stringify([y.drawn, y.ownCard, y.credit])}`);
  // The short ID is in no address: the card's own link preview is not asked for (#736, 定了的, 25).
  const addressed = await page.eval<string[]>(`performance.getEntriesByType("resource").map((e) => new URL(e.name).pathname).filter((p) => p.startsWith("/p/"))`);
  check(addressed.length === 0, `${label}: nothing asked with the short ID in its address ${JSON.stringify(addressed)}`);
  const sid = /\/p\/([0-9A-Z]{10})/.exec(new URL(y.shares[0]![1]).searchParams.get("text") ?? "")?.[1] ?? "";
  check(await designerNotice() === "", `${label}: the built-in face has no designer notice`);
  const beforeDesigner = await chooseRequests();
  await pickFace("glass-day", `${label}: designer face in the row`);
  await waitStep("faces", `${label}: a designer face is previewed before it is chosen`);
  check(await designerNotice() === C.faces.designer_notice, `${label}: notice before confirming the designer face`);
  await page.eval(`void window.dispatchEvent(new PageTransitionEvent("pagehide"))`);
  check(await chooseRequests() === beforeDesigner, `${label}: leaving does not send a designer preview`);
  await page.clickButton(C.common.back);
  await waitStep("your-card", `${label}: back from the designer preview`);
  check(await designerNotice() === "", `${label}: back without choosing clears the notice`);
  const ms = await pressedToChanged("glass-red");
  console.log(`   ${label}, the row: the card changed ${ms} ms after the press`);
  check(ms < 100, `${label}, the row: the card changed within 100 ms (${ms} ms)`);
  await waitStep("your-card", `${label}: a politics face with no designer notice stays on the quick row`);
  check(!(await yourCardNow()).ownCard, `${label}: a face pressed: the server's preview in place of the small card`);
  await chosenOnServer(sid, "glass-red", `${label}: a politics face is chosen directly from the row`);
  check((await chooseRequests()) === 1, `${label}: a face pressed is chosen, one request (${await chooseRequests()})`);
  // Several in a row: the one they stop at, once.
  for (const code of ["glass-white", "black-bear", "glass-white"]) await pressFace(code);
  await chosenOnServer(sid, "glass-white", `${label}: several in a row`);
  check((await chooseRequests()) === 2, `${label}: several pressed in a row: only the last is sent (${await chooseRequests()})`);
  // The page left right after a press: sent then, not once the presses stop (QUIET_MS).
  for (const code of ["black-bear", "glass-white"]) {
    const before = await chooseRequests();
    await pressFace(code);
    await page.eval(`void window.dispatchEvent(new PageTransitionEvent("pagehide"))`);
    const at = Date.now();
    while ((await chooseRequests()) === before && Date.now() < at + 5_000) await sleep(20);
    check(Date.now() - at < 1_000, `${label}: the page left right after ${code} was pressed: sent at once (${Date.now() - at} ms)`);
    await chosenOnServer(sid, code, `${label}: the page left`);
  }
  // Shared, not posted, another face pressed, shared again (#879).
  const first = await shareFace(sid, "black-bear", `${label}: sharing`);
  const second = await shareFace(sid, "glass-white", `${label}: sharing again`);
  check(first !== "" && second !== "" && first !== second, `${label}: the second link is another (${first}, ${second})`);
  await faceNotChosen(sid, "glass-white", label);
  const openPage = async (what: string): Promise<void> => {
    await page.clickButton(await allFacesButton());
    await waitStep("faces", `${label}: ${what}`);
    await facesLoaded(page, `${label}: ${what}`);
  };
  const leavePage = async (button: string): Promise<void> => {
    await page.clickButton(button);
    await waitStep("your-card", `${label}: ${button}`);
    await facesLoaded(page, `${label}: your island proof again`);
  };
  // A face of the row right before 看全部 N 張卡面: sent first, and the page has it as the card's.
  await pressFace("black-bear");
  await openPage("the page of faces, right after a press");
  await page.waitFor(`document.querySelector('[data-face="black-bear"] [data-face-tag]')?.innerText || null`, `${label}: the face of the row is the card's`, 10_000);
  check((await cardFaceNow(sid)).face === "black-bear" && (await inUse()).join() === "black-bear", `${label}: a face of the row pressed before the button to all the faces: the server has it, and it is the one ${C.faces.in_use}`);
  await leavePage(C.common.back);
  await pickFace("glass-white", `${label}, the row again`);
  await chosenOnServer(sid, "glass-white", `${label}, the row again`);
  await openPage("the page of faces");
  await page.withViewportOverrides(async (resize) => {
    for (const height of [900, 700]) {
      await resize(1280, height);
      const visible = await page.eval<boolean>(`(() => {
        const card = document.querySelector('.face-top > :not([hidden])').getBoundingClientRect();
        const tabs = document.querySelector('[data-face-tabs]').getBoundingClientRect();
        const row = document.querySelector('[data-face-grid] button:nth-child(3)').getBoundingClientRect();
        const actions = document.querySelector('.actions').getBoundingClientRect();
        return card.top >= 0 && card.bottom <= tabs.top && tabs.bottom <= row.top &&
          row.bottom <= actions.top && actions.bottom <= innerHeight;
      })()`);
      check(visible, `${label}: the preview, categories, first row and both buttons fit at 1280 × ${height}`);
    }
  });
  const page1 = await page.eval<{ title: string; where: string; tabs: [string, boolean][]; grid: string[]; fixed: boolean; buttons: string[] }>(`({
    title: document.querySelector('[data-step="faces"] h1').innerText,
    where: document.querySelector('[data-where]').innerText,
    tabs: [...document.querySelectorAll('[data-category]')].map((b) => [b.innerText, b.getAttribute("aria-pressed") === "true"]),
    grid: [...document.querySelectorAll('[data-face-grid] [data-face]')].map((b) => b.dataset.face),
    fixed: (() => {
      const card = document.querySelector('.face-top > :not([hidden])').getBoundingClientRect();
      const actions = document.querySelector('.actions').getBoundingClientRect();
      const last = document.querySelector('[data-face-grid] button:last-child');
      last.focus();
      const row = last.getBoundingClientRect();
      const list = document.querySelector('.face-list').getBoundingClientRect();
      return card.top >= 0 && actions.bottom <= innerHeight &&
        row.top >= list.top && row.bottom <= list.bottom &&
        card.top === document.querySelector('.face-top > :not([hidden])').getBoundingClientRect().top;
    })(),
    buttons: [...document.querySelectorAll('main .actions button')].map((b) => b.textContent),
  })`);
  check(page1.title === C.faces.page_title && page1.where.includes(stepLine(6)), `${label}: the page of faces "${page1.title}" "${page1.where}"`);
  // The categories as the server gave them, in its order: the maintainer's, after the one the server makes itself (熱門).
  const tabs = listed.categories.map((c, i) => [c.name, i === 0]);
  const maintainers = listed.categories.filter((c) => CATEGORIES.some(([code]) => code === c.code));
  check(JSON.stringify(maintainers.map((c) => [c.code, c.name])) === JSON.stringify(CATEGORIES), `${label}: the server's categories ${JSON.stringify(listed.categories)}`);
  check(JSON.stringify(page1.tabs) === JSON.stringify(tabs), `${label}: the categories in the server's order, the first shown ${JSON.stringify(page1.tabs)}`);
  check(JSON.stringify(page1.grid) === JSON.stringify(listed.categories[0]!.faces), `${label}: the first category's faces ${JSON.stringify(page1.grid)}`);
  check(page1.fixed, `${label}: the card, last face and buttons are visible together`);
  check(JSON.stringify(page1.buttons) === JSON.stringify([C.common.back, C.faces.use]), `${label}: two buttons, ${C.common.back} and ${C.faces.use} ${JSON.stringify(page1.buttons)}`);
  const onPage = await faceShown();
  check(onPage.face === "glass-white" && onPage.pressed.join() === "glass-white", `${label}: the page of faces shows the card's face, marked ${JSON.stringify(onPage)}`);
  const named = await page.eval<string>(`document.querySelector('button[data-face="glass-white"]').getAttribute("aria-label")`);
  check((await inUse()).join() === "glass-white" && named === `${faceNamed("glass-white").name} ${C.faces.in_use}`, `${label}: the card's face alone is ${C.faces.in_use}, told to a screen reader too "${named}"`);
  check(!(await canUse()), `${label}: nothing previewed, ${C.faces.use} cannot be pressed`);
  // The faces of a category in the server's order.
  const facesOf = (code: string): string => listed.categories.find((c) => c.code === code)!.faces.join();
  await page.click(`button[data-category="${CATEGORIES[1][0]}"]`);
  await page.waitFor(`[...document.querySelectorAll('[data-face-grid] [data-face]')].map((b) => b.dataset.face).join() === ${JSON.stringify(facesOf(CATEGORIES[1][0]))} || null`, `${label}: ${CATEGORIES[1][1]}`, 5_000);
  await page.click(`button[data-category="${CATEGORIES[0][0]}"]`);
  await page.waitFor(`[...document.querySelectorAll('[data-face-grid] [data-face]')].map((b) => b.dataset.face).join() === ${JSON.stringify(facesOf(CATEGORIES[0][0]))} || null`, `${label}: ${CATEGORIES[0][1]}`, 5_000);
  check((await page.eval<string>(`document.querySelector('[data-category][aria-pressed="true"]').dataset.category`)) === CATEGORIES[0][0], `${label}: the category pressed is marked`);
  // Back to the first category.
  await page.click(`button[data-category="${listed.categories[0]!.code}"]`);
  await page.waitFor(`[...document.querySelectorAll('[data-face-grid] [data-face]')].map((b) => b.dataset.face).join() === ${JSON.stringify(listed.categories[0]!.faces.join())} || null`, `${label}: the first category again`, 5_000);
  await categoriesOnOneLine(label);
  await faceAtOnce("glass-night", ["black-bear", "glass-white"], `${label}, the page of faces`);
  const sent = await chooseRequests();
  // Three previewed, then longer than the row waits for another press (QUIET_MS), the page hidden too: nothing is sent.
  for (const code of ["black-bear", "glass-white", "glass-night"]) await pickFace(code, `${label}, the page of faces`);
  check((await inUse()).join() === "glass-white" && (await canUse()), `${label}: another face previewed: the card's is still the one ${C.faces.in_use}, and ${C.faces.use} can be pressed`);
  check(await designerNotice() === C.faces.designer_notice, `${label}: designer notice below the preview`);
  await screenshot("first-6-faces");
  await page.eval(`void window.dispatchEvent(new PageTransitionEvent("pagehide"))`);
  await sleep(5_000);
  await pickFace("glass-white", `${label}, the page of faces`);
  check(await designerNotice() === "", `${label}: an official face has no notice`);
  check(!(await canUse()), `${label}: the one ${C.faces.in_use} pressed: ${C.faces.use} cannot be pressed`);
  await pickFace("glass-night", `${label}, the page of faces`);
  await leavePage(C.common.back);
  check((await faceShown()).face === "glass-white" && (await cardFaceNow(sid)).face === "glass-white" && (await chooseRequests()) === sent, `${label}: ${C.common.back}: the card is as it was, nothing sent (${(await chooseRequests()) - sent})`);
  await openPage("the page of faces again");
  // Not chosen (too many people): the page stays, the card is the one the server has, and why is written.
  const undo = await intercept("*/api/v1/card-face", (p) => tooMany(p, 503, "busy"));
  try {
    await pickFace("glass-night", `${label}, the page of faces`);
    await page.clickButton(C.faces.use);
    const said = await page.waitFor<string>(`document.querySelector('[data-step="faces"] [data-message]')?.innerText || null`, `${label}: not chosen on the page: the code`, 10_000).catch(() => "");
    await page.waitFor(`document.querySelector('[data-face-card]')?.dataset.drawn === "glass-white" || null`, `${label}: not chosen on the page: the card as it is`, 10_000);
    check(said === "busy" && (await cardFaceNow(sid)).face === "glass-white" && !(await canUse()), `${label}: not chosen on the page of faces: it stays, the card as it was, the code "${said}"`);
  } finally {
    await undo();
  }
  // Chosen: back once the server has it, sent once.
  const tried = await chooseRequests();
  await pickFace("glass-night", `${label}, the page of faces`);
  await leavePage(C.faces.use);
  check((await faceShown()).face === "glass-night" && (await cardFaceNow(sid)).face === "glass-night", `${label}: ${C.faces.use}: your island proof shows the face, and the server has it`);
  await chosenOnServer(sid, "glass-night", `${label}: ${C.faces.use}`);
  check(await designerNotice() === C.faces.designer_notice, `${label}: your island proof shows the notice for the chosen designer face`);
  check((await chooseRequests()) === tried + 1, `${label}: it was sent once (${(await chooseRequests()) - tried})`);
}

/**
 * Too narrow for every category (#2046): they stay on one line with no scroll bar, one cut off at the right edge; by the
 * mouse alone, pressing what is seen of the one at the right edge again and again leads to the last of all; the keyboard's focus is in view.
 */
async function categoriesOnOneLine(label: string): Promise<void> {
  const seen = () => page.eval<{ bar: number; line: boolean; high: boolean; cut: boolean; shown: string; shownIn: boolean; focusIn: boolean; edge: [number, number]; last: string }>(`(() => {
    const strip = document.querySelector("[data-face-tabs]");
    const box = strip.getBoundingClientRect();
    const tabs = [...strip.children].map((b) => ({ b, r: b.getBoundingClientRect() }));
    const inView = ({ r }) => r.left >= box.left - 1 && r.right <= box.right + 1;
    const shown = tabs.find(({ b }) => b.getAttribute("aria-pressed") === "true");
    const focused = tabs.find(({ b }) => b === document.activeElement);
    return {
      bar: strip.offsetHeight - strip.clientHeight - parseFloat(getComputedStyle(strip).borderBottomWidth),
      line: new Set(tabs.map(({ r }) => r.top)).size === 1,
      high: tabs.every(({ r }) => r.height >= 44 && r.width >= 44),
      cut: tabs.some(({ r }) => r.left < box.right - 10 && r.right > box.right + 10),
      shown: shown.b.dataset.category,
      shownIn: inView(shown),
      focusIn: focused !== undefined && inView(focused),
      edge: tabs.filter(({ r }) => r.left < box.right - 10).slice(-1).map(({ r }) => [(r.left + Math.min(r.right, box.right)) / 2, (r.top + r.bottom) / 2])[0],
      last: tabs.at(-1).b.dataset.category,
    };
  })()`);
  await page.withViewportOverrides(async (resize) => {
    await resize(230, 844);
    await sleep(300);
    const first = await seen();
    check(first.bar === 0 && first.line && first.high && first.cut && first.shownIn, `${label}, narrow: the categories on one line, no scroll bar, one cut off at the edge ${JSON.stringify(first)}`);
    let now = first;
    for (let i = 0; i < 10 && now.shown !== now.last; i++) {
      const [x, y] = now.edge;
      for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      await sleep(50);
      now = await seen();
    }
    check(now.shown === now.last && now.shownIn, `${label}, narrow: the mouse alone gets to the last category, in view ${JSON.stringify(now)}`);
    // Back by the keyboard: Shift+Tab from the last to the first, then Space.
    await page.eval(`document.querySelector("[data-face-tabs]").lastElementChild.focus()`);
    for (let i = 1; i < (await page.eval<number>(`document.querySelector("[data-face-tabs]").children.length`)); i++) {
      for (const type of ["keyDown", "keyUp"]) await page.send("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9, modifiers: 8 });
      const at = await seen();
      check(at.focusIn, `${label}, narrow: the category the keyboard is on is in view ${JSON.stringify(at)}`);
    }
    await page.eval(`document.activeElement.click()`);
    const back = await seen();
    check(back.shown === first.shown && back.shownIn, `${label}, narrow: the first category again ${JSON.stringify(back)}`);
  });
}

/** The faces of the page of faces with the tag 使用中. */
const inUse = () => page.eval<string[]>(`[...document.querySelectorAll('[data-face-grid] [data-face]')].filter((b) => b.querySelector('[data-face-tag]').innerText === ${JSON.stringify(C.faces.in_use)}).map((b) => b.dataset.face)`);
/** 換成這一張 can be pressed. */
const canUse = () => page.eval<boolean>(`[...document.querySelectorAll('main .actions button')].some((b) => b.textContent === ${JSON.stringify(C.faces.use)} && !b.disabled)`);

/** Your island proof of a card that had an account: 換一張卡面, a face of the page, 換成這一張 (#1002). */
export async function changeFace(): Promise<void> {
  await page.clickButton(C.faces.change);
  await waitStep("faces", C.faces.change);
  await facesLoaded(page, `${C.faces.change}: the page of faces`);
  await pickFace("glass-night", C.faces.change);
  await page.clickButton(C.faces.use);
  await waitStep("your-card", `${C.faces.change}: ${C.faces.use}`);
  await facesLoaded(page, `${C.faces.change}: your island proof again`);
  check((await chooseRequests()) === 1 && (await faceShown()).face === "glass-night", `${C.faces.change}: the card is the face chosen there, sent once (${await chooseRequests()})`);
  check(await designerNotice() === C.faces.designer_notice, `${C.faces.change}: notice under the chosen face`);
}

/** The server does not take the face (too many people), at 分享到 Threads: no tab goes to Threads, the code is on the screen, and the card is the one the server has. */
async function faceNotChosen(sid: string, has: string, label: string): Promise<void> {
  const before = { shared: sharedTo.length, calls: windowCalls.length };
  const open = await tabsOpen();
  const undo = await intercept("*/api/v1/card-face", (p) =>
    page.send("Fetch.fulfillRequest", { requestId: p.requestId, responseCode: 503, responseHeaders: [{ name: "Content-Type", value: "application/json" }], body: Buffer.from(JSON.stringify({ error: "busy" })).toString("base64") }),
  );
  try {
    await pressFace(ROW.find((code) => code !== has)!);
    await page.click("a[data-share]");
    const said = await page.waitFor<string>(`document.querySelector('[data-step="your-card"] [data-message]')?.innerText || null`, `${label}: not chosen: the code`, 10_000).catch(() => "");
    check(said === "busy", `${label}: not chosen: the code on the screen "${said}"`);
    await page.waitFor(`document.querySelector('[data-face-card]')?.dataset.drawn === ${JSON.stringify(has)} || null`, `${label}: not chosen: the card as it is`, 10_000);
    const f = await faceShown();
    check(f.pressed.join() === has && (await cardFaceNow(sid)).face === has, `${label}: not chosen: the card is the one the server has ${JSON.stringify(f)}`);
    check(await page.eval<boolean>(`(() => { const r = document.querySelector('[data-message]').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`), `${label}: not chosen: the code is in view`);
    for (let i = 0; i < 50 && (await tabsOpen()) > open; i++) await sleep(100);
    const left = await tabsOpen();
    check(windowCalls.length === before.calls + 1 && left === open && sharedTo.length === before.shared, `${label}: not chosen: the tab opened was closed, and went nowhere (${windowCalls.length - before.calls} opened; ${open} tabs before, ${left} after; ${sharedTo.length - before.shared} to Threads)`);
  } finally {
    await undo();
  }
}

/** A face of the row pressed right before 下一步, which waits for it (DoneExpected.chosenOnNext). */
export async function pickForNext(): Promise<void> {
  // One of the row (ROW), not the card's face now.
  await pickFace("black-bear", "a face pressed before 下一步");
}

/** The permit is over (the server says permit_expired): faces.expired, the card as it is; 下一步 again goes on. */
export async function permitExpired(): Promise<void> {
  const label = "the permit expired";
  let refused = 0;
  const undo = await intercept("*/api/v1/card-face", async (p) => {
    refused++;
    await page.send("Fetch.fulfillRequest", { requestId: p.requestId, responseCode: 400, responseHeaders: [{ name: "Content-Type", value: "application/json" }], body: Buffer.from(JSON.stringify({ error: "permit_expired" })).toString("base64") });
  });
  try {
    await pressFace("black-bear");
    await page.clickButton(C.common.next);
    await page.waitFor(`document.querySelector('[data-step="your-card"] [data-message]')?.innerText || null`, `${label}: the sentence`, 10_000);
    check((await messageText()) === C.faces.expired, `${label}: "${await messageText()}"`);
    await page.waitFor(`document.querySelector('[data-face-card]')?.dataset.drawn === "" || null`, `${label}: the card as it is`, 10_000);
    const f = await faceShown();
    check(refused === 1 && f.credit === "" && f.pressed.length === 0, `${label}: one request; the card back as it is ${JSON.stringify(f)}`);
    await screenshot("faces-expired");
  } finally {
    await undo();
  }
}
