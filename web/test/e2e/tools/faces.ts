// The faces: the one on the card, choosing one, sharing it, the page of all of them.

import { sleep } from "../cdp.ts";
import { facesLoaded } from "../faces.ts";
import { check } from "./run.ts";
import { C } from "./copy.ts";
import { faceNamed, worker, CATEGORIES } from "./server.ts";
import { page, browser, previews } from "./browser.ts";
import { waitStep, stepLine, messageText } from "./screen.ts";
import { screenshot } from "./screenshots.ts";
import { intercept } from "./intercept.ts";
import { tooMany } from "./turned-away.ts";
import { chooseRequests, yourCardNow } from "./done.ts";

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

/** A face pressed, its preview not waited for. */
const pressFace = (code: string) => page.click(`button[data-face="${code}"]`);

/** The tabs of the browser now. */
export const tabsOpen = async (): Promise<number> => ((await browser.send("Target.getTargets")).targetInfos as { type: string }[]).filter((t) => t.type === "page").length;

/** The last screen shares the confirmed face, with its version. */
export async function shareChosenFace(): Promise<void> {
  const code = "glass-night";
  const label = "share after confirming";
  const before = { tabs: previews.length, chosen: await chooseRequests() };
  const sid = (await page.text("[data-link]")).split("/").at(-1)!;
  // This test's DevTools hold a noopener tab before it loads (as the preview's, sections/first-proof.ts): what is
  // checked is the link, and that pressing it opens a tab.
  const { url, target, rel } = await page.eval<{ url: string; target: string; rel: string }>(`(({ href, target, rel }) => ({ url: href, target, rel }))(document.querySelector("a[data-share]"))`);
  check(url.startsWith("https://www.threads.com/intent/") && target === "_blank" && rel === "noopener noreferrer", `${label}: ${code}, 分享到 Threads: a link to Threads in a new tab, with no Referer ${JSON.stringify([url, target, rel])}`);
  await page.click("a[data-share]");
  for (let i = 0; i < 100 && previews.length === before.tabs; i++) await sleep(50);
  if (!check(previews.length === before.tabs + 1, `${label}: ${code}, 分享到 Threads: a tab opened that cannot reach this page (${previews.length - before.tabs} tab)`)) return;
  check((await chooseRequests()) === before.chosen, `${label}: ${code} no extra request (${(await chooseRequests()) - before.chosen})`);
  const link = (new URL(url).searchParams.get("text") ?? "").split("\n")[1] ?? "";
  const version = new URL(link).searchParams.get("v") ?? "";
  // The link, read as Threads reads it.
  const html = await (await worker.fetch(new URL(link).pathname + new URL(link).search)).text();
  const image = /<meta property="og:image" content="https:\/\/[^/"]+([^"]+)">/.exec(html)?.[1] ?? "";
  const preview = Buffer.from(await (await worker.fetch(image)).arrayBuffer());
  const want = Buffer.from(await (await worker.fetch("/api/v1/face-preview", { method: "POST", body: JSON.stringify({ short_id: sid, face: code }) })).arrayBuffer());
  check(image.endsWith(`?v=${version}`) && preview.length > 10_000 && preview.equals(want), `${label}: the link's preview is the card with ${code} (${image}, ${preview.length} bytes)`);
  // Closed is answered before the tab is gone: whoever counts the tabs next would count it.
  const open = await tabsOpen();
  await browser.send("Target.closeTarget", { targetId: previews.at(-1)!.targetId }).catch(() => undefined);
  for (let i = 0; i < 50 && (await tabsOpen()) >= open; i++) await sleep(100);
  await page.send("Page.bringToFront");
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
  // Drawn while the server still answers: the page keeps the image, so going back to it below asks for nothing.
  await pressFace(before);
  await drawn(before);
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

/** First proof: preview alone sends nothing. The caller confirms and checks the last screen. */
export async function chooseFaces(): Promise<void> {
  const label = "choosing a face";
  const listed = (await (await worker.fetch("/api/v1/faces")).json()) as { categories: { code: string; name: string; faces: string[] }[] };
  const y = await yourCardNow();
  check(!await page.eval<boolean>('!!document.querySelector("[data-face-row], [data-faces-all]")'), "no recommendation row or view-all button");
  check(y.drawn === "" && y.ownCard && y.credit === "", `${label}: the small card before a face is picked`);
  check(y.shares.length === 0 && !y.comeBack && !y.change, `${label}: no sharing or reminder on the picker`);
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
      check(visible, `${label}: the preview, categories, first row and confirmation fit at 1280 × ${height}`);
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
  check(page1.title === C.app_sign.face_title && page1.where.includes(stepLine(6)), `${label}: the page of faces "${page1.title}" "${page1.where}"`);
  // The categories as the server gave them, in its order: the maintainer's, after the one the server makes itself (熱門).
  const tabs = listed.categories.map((c, i) => [c.name, i === 0]);
  const maintainers = listed.categories.filter((c) => CATEGORIES.some(([code]) => code === c.code));
  check(JSON.stringify(maintainers.map((c) => [c.code, c.name])) === JSON.stringify(CATEGORIES), `${label}: the server's categories ${JSON.stringify(listed.categories)}`);
  check(JSON.stringify(page1.tabs) === JSON.stringify(tabs), `${label}: the categories in the server's order, the first shown ${JSON.stringify(page1.tabs)}`);
  check(JSON.stringify(page1.grid) === JSON.stringify(listed.categories[0]!.faces), `${label}: the first category's faces ${JSON.stringify(page1.grid)}`);
  check(page1.fixed, `${label}: the card, last face and buttons are visible together`);
  check(JSON.stringify(page1.buttons) === JSON.stringify([C.app_sign.face_use]), `${label}: one button, ${C.app_sign.face_use} ${JSON.stringify(page1.buttons)}`);
  const onPage = await faceShown();
  check(onPage.face === "" && onPage.pressed.length === 0 && (await inUse()).length === 0, `${label}: no face chosen`);
  check(await page.eval<boolean>('!document.querySelector(".actions button").disabled'), `${label}: confirm without choosing a face`);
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
  await pickFace("glass-night", label);
  check(await designerNotice() === C.faces.designer_notice, `${label}: designer notice below the preview`);
  await page.eval(`void window.dispatchEvent(new PageTransitionEvent("pagehide"))`);
  check(await chooseRequests() === 0, `${label}: preview alone sends nothing`);
  const undo = await intercept("*/api/v1/card-face", (p) => tooMany(p, 503, "busy"));
  try {
    await page.clickButton(C.app_sign.face_use);
    await page.waitFor(`document.querySelector('[data-message]')?.innerText === "busy"`, "the reason for the failure");
    check((await page.text()).includes(C.app_faces.not_changed), `${label}: the reason and retry message`);
    check((await faceShown()).face === "", `${label}: the card is back to its original face`);
  } finally {
    await undo();
  }
  await pickFace("glass-night", label);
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
  check(!(await canUse()), "a change needs a different face");
  await pickFace("glass-night", C.faces.change);
  await page.clickButton(C.common.back);
  await waitStep("your-card", "back without choosing");
  check(await chooseRequests() === 0, "back sends nothing");
  await page.clickButton(C.faces.change);
  await waitStep("faces", C.faces.change);
  await pickFace("glass-night", C.faces.change);
  await page.clickButton(C.faces.use);
  await waitStep("your-card", `${C.faces.change}: ${C.faces.use}`);
  await facesLoaded(page, `${C.faces.change}: your island proof again`);
  check((await chooseRequests()) === 1 && (await faceShown()).face === "glass-night", `${C.faces.change}: the card is the face chosen there, sent once (${await chooseRequests()})`);
  check(await designerNotice() === C.faces.designer_notice, `${C.faces.change}: notice under the chosen face`);
}

/** The permit is over (the server says permit_expired): faces.expired, the card as it is; confirmation again goes on. */
export async function permitExpired(): Promise<void> {
  const label = "the permit expired";
  let refused = 0;
  const undo = await intercept("*/api/v1/card-face", async (p) => {
    refused++;
    await page.send("Fetch.fulfillRequest", { requestId: p.requestId, responseCode: 400, responseHeaders: [{ name: "Content-Type", value: "application/json" }], body: Buffer.from(JSON.stringify({ error: "permit_expired" })).toString("base64") });
  });
  try {
    await pressFace("black-bear");
    await page.clickButton(C.app_sign.face_use);
    await page.waitFor(`document.querySelector('[data-step="faces"] [data-message]')?.innerText || null`, `${label}: the sentence`, 10_000);
    check((await messageText()) === C.faces.expired, `${label}: "${await messageText()}"`);
    await page.waitFor(`document.querySelector('[data-face-card]')?.dataset.drawn === "" || null`, `${label}: the card as it is`, 10_000);
    const f = await faceShown();
    check(refused === 1 && f.credit === "" && f.pressed.length === 0, `${label}: one request; the card back as it is ${JSON.stringify(f)}`);
    await screenshot("faces-expired");
  } finally {
    await undo();
  }
}
