// The works wall through the signed-in designer's browser.
import assert from "node:assert/strict";
import { mailedCode } from "../../studio/test/harness.ts";
import { AGREED, uploadFile } from "../../studio/test/work-forms.ts";
import { block } from "../../worker/test/copy.ts";
import { darkPicture, lightPicture } from "../../worker/test/face-pictures.ts";
import { ALICE, REVIEW_TIME, loads, register, withStudio } from "./worker-studio-browser.ts";

await withStudio("worker-studio-wall", async ctx => {
  const { page, studio, ORIGIN, width, keyPress, shot, visible } = ctx;
  const Cookie = await register(ctx);
  const headers = { Cookie, Origin: ORIGIN, "Sec-Fetch-Site": "same-origin" };
  const post = (path: string, fields: Record<string, string>) => studio.fetch(ORIGIN + path, {
    method: "POST", headers, body: new URLSearchParams(fields),
  });
  const dark = await darkPicture();
  const light = await lightPicture();
  async function add(name: string, index: number, ink = "light") {
    await studio.setClock(new Date(REVIEW_TIME.getTime() + index * 1000));
    const response = await uploadFile(studio, ORIGIN + "/works", ink === "light" ? dark : light, headers);
    assert.equal(response.status, 303);
    const path = response.headers.get("Location")!;
    assert.equal((await post(path, { name, ink, shade: "standard", subject: "plants" })).status, 303);
    return path;
  }
  const first = await add("百合", 1);
  const second = await add("海棠", 2, "dark");
  const third = await add("山茶", 3);
  await add("菊花", 4);
  const submitted = await add("梅花", 5);
  assert.equal((await post(submitted + "/submit", { ...AGREED, revision: "2" })).status, 303);
  await studio.setClock(new Date(REVIEW_TIME.getTime() + 6000));
  assert.equal((await post(first, { name: "百合", ink: "light", shade: "deep", subject: "plants" })).status, 303);

  await width(900, 620);
  await page.goto(ORIGIN + "/login");
  await page.type("#email", ALICE.email);
  await loads(page, () => page.click('form[action="/login"] button'));
  await page.type("#code", await mailedCode(studio, ALICE.email));
  await loads(page, () => page.click('form[action="/login/code"] button'));

  const link = (path: string) => `#work-${path.split("/").at(-1)}`;
  const row = (path: string) => `li:has(> ${link(path)})`;
  const moreButton = (path: string) => `${row(path)} .wall-more > button`;
  const actions = (path: string) => `${row(path)} .wall-actions:popover-open`;
  const deleteButton = (path: string) => `${actions(path)} > div > button`;
  const activeFilter = () => page.text('nav[aria-label="作品狀態"] [aria-current="page"]');
  const [, , draftLabel] = block("studio.md", "設計師的作品", 4);
  const inReview = block("studio.md", "設計師的作品", 1)[0];
  assert.equal(await page.text(`${row(submitted)} .work-state`), inReview);
  assert.ok(!(await page.eval(`!!document.querySelector('${row(submitted)} form[action$="/delete"]')`)));
  assert.equal(await page.eval("document.querySelector('#wall-works li > a').pathname"), first, "the edited older work leads the wall");
  assert.deepEqual(await page.eval(`[...document.querySelectorAll("#wall-works .card-account")].map(el => el.innerText)`), Array(5).fill("@alice"));
  const actualInk = await page.eval(`getComputedStyle(document.querySelector('${link(second)} .proof-card')).color`);
  assert.notEqual(actualInk, await page.eval(`getComputedStyle(document.querySelector('${link(first)} .proof-card')).color`));
  const gradient = (path: string) => page.eval<string>(`getComputedStyle(document.querySelector('${link(path)} .shade')).backgroundImage`);
  assert.match(await gradient(first), /gradient/);
  assert.notEqual(await gradient(first), await gradient(third), "the deep and standard gradients differ");
  assert.equal(await page.text(`${link(first)} .preview-mark`), block("studio.md", "預覽標記")[0]);

  async function menuFits(path: string) {
    await page.waitFor(`!!document.querySelector(${JSON.stringify(actions(path))})`, "the work actions open");
    assert.ok(await page.eval(`(() => {
      const button = document.querySelector(${JSON.stringify(moreButton(path))}).getBoundingClientRect();
      const menu = document.querySelector(${JSON.stringify(actions(path))}).getBoundingClientRect();
      return menu.left >= 0 && menu.right <= document.documentElement.clientWidth
        && menu.top >= 0 && menu.bottom <= innerHeight
        && Math.abs(menu.right - button.right) < 2
        && Math.min(Math.abs(menu.top - button.bottom), Math.abs(menu.bottom - button.top)) < 12;
    })()`), "the open menu is anchored to the button and fits in the viewport");
  }

  await width(1440, 900);
  await shot("studio-wall-desktop.png", 1440);
  const wall = await ctx.here();
  await page.click(moreButton(submitted));
  const [, withdrawLabel] = block("studio.md", "設計師的作品", 6);
  assert.equal(await page.text(`${actions(submitted)} button`), withdrawLabel);
  assert.equal(await ctx.here(), wall);
  await menuFits(submitted);
  await shot("studio-wall-desktop-actions.png", 1440);
  await page.click(moreButton(submitted));
  assert.ok(!await visible(actions(submitted)));
  assert.equal(await ctx.here(), wall);
  await page.click(moreButton(submitted));
  await keyPress("Escape", 27);
  await page.waitForFocus(moreButton(submitted));
  assert.ok(!await visible(actions(submitted)));
  await width(900, 620);

  const drafts = 'nav[aria-label="作品狀態"] a[href*="state=draft"]';
  await loads(page, () => page.click(drafts));
  assert.equal((await activeFilter()).replace(/\s+/g, " "), `${draftLabel} 4`);
  // Scroll to an older row that has space above it, then open it and come back.
  await page.eval(`document.querySelector('${link(second)}').scrollIntoView({ block: 'center' })`);
  const yBefore = await page.eval<number>("scrollY");
  assert.ok(yBefore > 0);
  const openWork = () => keyPress("Enter", 13);
  await page.eval(`document.querySelector('${link(second)}').focus({ preventScroll: true })`);
  await loads(page, openWork);
  const name = ".work-toolbar h1 button";
  await page.eval(`document.querySelector('${name}').focus()`);
  await keyPress("Enter", 13);
  assert.equal(await page.eval(`document.querySelector('#work-switcher [aria-current="page"]').pathname`), second);
  await loads(page, () => page.click(`#work-switcher a[href*="${submitted}"]`));
  assert.equal(await page.text("h1"), "梅花");
  await page.click('#desk-nav a[href="/guidelines"]');
  await page.waitForFocus(".desk-guidelines h1");
  await page.eval("window.scrollTo(0, 800)");
  await page.eval("history.back(); void 0");
  await page.waitForFocus('#desk-nav a[href="/guidelines"]');
  await page.click(".work-identity > a");
  await page.waitFor(`location.search === '?state=draft' && document.querySelector('${link(second)}').matches(':target') && Math.abs(scrollY - ${yBefore}) < 3`, "switching to a submitted work keeps the original draft and wall position");
  await loads(page, () => page.click(link(second)));
  await width(390, 844);
  await page.click(name);
  await page.waitFor('[...document.querySelectorAll("#work-switcher img")].every(i => i.naturalWidth > 0)', "switcher thumbnails");
  await shot("studio-work-switcher-390.png", 390);
  await loads(page, () => page.click(`#work-switcher a[href*="${first}"]`));
  await page.click(".desk > .drawer-toggle");
  await page.click('#desk-nav a[href="/guidelines"]');
  await page.waitForFocus(".desk-guidelines h1");
  assert.equal(await page.eval("scrollY"), 800);
  await page.click("[data-resume]");
  await page.waitForFocus(".desk > .drawer-toggle");
  await width(900, 620);
  await page.click("[data-back]");
  await page.waitFor(`location.search === '?state=draft' && document.querySelector('${link(second)}').matches(':target') && Math.abs(scrollY - ${yBefore}) < 3`, "work return restores the filter, work and scroll");
  await page.click('.desk-side a[href="/guidelines"]');
  await page.waitFor('location.pathname === "/guidelines"', "the guidelines open in the desk");
  await page.eval("window.scrollTo(0, 2000)");
  await page.eval(`document.querySelector('.desk-side a[href="/account"]').focus({ preventScroll: true })`);
  await loads(page, openWork);
  await page.click('.desk-side nav a[href="/"]');
  await page.waitFor(`location.search === '?state=draft' && document.querySelector('${link(second)}').matches(':target') && Math.abs(scrollY - ${yBefore}) < 3`, "account return restores the wall");

  await page.goto(ORIGIN + "/?state=all#works");
  await loads(page, () => page.click(drafts));
  await loads(page, () => page.click(link(second)));
  await studio.setClock(new Date(REVIEW_TIME.getTime() + 7000));
  assert.equal((await post(second, { name: "海棠", ink: "dark", subject: "plants" })).status, 303);
  await page.eval("history.back(); void 0");
  await page.waitFor(`(() => {
    const work = document.querySelector('${link(second)}');
    if (!work || location.search !== "?state=draft") return false;
    const box = work.getBoundingClientRect();
    const card = getComputedStyle(work.querySelector(".proof-card"));
    return box.bottom > 0 && box.top < innerHeight
      && card.outlineColor === "rgb(191, 33, 80)" && card.outlineStyle === "solid" && card.outlineWidth === "2px"
      && getComputedStyle(work).outlineStyle === "none";
  })()`, "browser Back highlights the work even after a save can move it");

  const open = moreButton(second);
  await keyPress("Tab", 9);
  await page.eval(`document.querySelector('${link(second)}').focus()`);
  await page.waitForFocus(link(second) + ":focus-visible");
  assert.deepEqual(await page.eval(`(() => {
    const { outlineColor, outlineStyle, outlineWidth } = getComputedStyle(document.querySelector('${link(second)} .proof-card'));
    return { outlineColor, outlineStyle, outlineWidth };
  })()`), { outlineColor: "rgb(26, 26, 26)", outlineStyle: "solid", outlineWidth: "3px" });
  await keyPress("Tab", 9);
  await page.waitForFocus(open + ":focus-visible");
  await keyPress("Enter", 13);
  await page.waitForFocus(deleteButton(second));
  await keyPress("Escape", 27);
  await page.waitForFocus(open);
  assert.ok(!await visible(actions(second)));
  await keyPress("Enter", 13);
  await keyPress("Enter", 13);
  const dialog = `${actions(second)} [popover]:popover-open`;
  const [, , , warning, cancel, confirm] = block("studio.md", "設計師的作品", 5);
  assert.match(await page.text(dialog), /海棠/);
  assert.ok((await page.text(dialog)).includes(warning!));
  assert.equal(await page.text(dialog + ' button[type="button"]'), cancel!.slice(2, -2));
  await page.waitForFocus(dialog + ' button[type="button"]');
  await keyPress("Enter", 13);
  assert.ok(await visible(actions(second)), "cancelling keeps the actions open");
  await page.waitForFocus(deleteButton(second));
  assert.equal(await page.eval(`!!document.querySelector('${dialog}')`), false);
  assert.equal((await activeFilter()).replace(/\s+/g, " "), `${draftLabel} 4`);
  assert.ok(await visible(link(second)));
  await keyPress("Escape", 27);
  await page.waitForFocus(open);

  await width(390, 720);
  await page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  async function tap(selector: string) {
    const find = `document.querySelector(${JSON.stringify(selector)})`;
    await page.waitFor(`${find}?.getClientRects().length`, `visible touch target ${selector}`);
    await page.eval(`${find}.scrollIntoView({ block: "nearest" })`);
    await page.waitForPaint(`touch target ${selector}`);
    const { x, y, hit } = await page.eval<{ x: number; y: number; hit: boolean }>(`(() => {
      const element = ${find};
      const box = element.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      return { x, y, hit: element.contains(document.elementFromPoint(x, y)) };
    })()`);
    assert.ok(hit, `touch reaches ${selector}`);
    await page.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await page.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }
  await tap(open);
  await menuFits(second);
  await tap(deleteButton(second));
  await page.waitFor(`!!document.querySelector('${dialog}')`, "the confirmation opens on touch");
  assert.equal(await page.text(dialog + ' button[type="submit"]'), confirm!.slice(2, -2));
  await shot("studio-wall-phone-delete.png", 390);
  assert.equal((await post(second, { name: "海棠", ink: "dark", subject: "plants" })).status, 303);
  await loads(page, () => tap(dialog + ' button[type="submit"]'));
  const alert = '.work-settings > [role="alert"]';
  assert.ok(await visible(alert), "the stale revision alert is visible on the phone");
  assert.equal(await page.text(alert), block("studio.md", "作品的錯誤訊息").find(line => line.startsWith("未刪除這件作品")));
  await loads(page, () => page.click("[data-back]"));
  await page.waitFor(`location.search === '?state=draft' && !!document.querySelector('${open}')`, "the stale form leaves the work available");
  await tap(open);
  await tap(deleteButton(second));
  await loads(page, () => tap(dialog + ' button[type="submit"]'));
  assert.equal(await page.eval(`!!document.querySelector('${link(second)}')`), false);
  assert.equal((await activeFilter()).replace(/\s+/g, " "), `${draftLabel} 3`);
  assert.equal((await studio.fetch(ORIGIN + second, { headers })).status, 404);

  await page.goto(ORIGIN + "/?state=all#works");
  await tap(moreButton(first));
  await menuFits(first);
  await shot("studio-wall-phone-actions.png", 390);
  await tap(moreButton(first));
  await page.waitFor(`!document.querySelector(${JSON.stringify(actions(first))})`, "touch closes the work actions");

  const reviewing = 'nav[aria-label="作品狀態"] a[href*="state=in_review"]';
  await loads(page, () => tap(reviewing));
  assert.equal((await activeFilter()).replace(/\s+/g, " "), `${inReview} 1`);
  await tap(moreButton(submitted));
  await loads(page, () => tap(`${actions(submitted)} button`));
  assert.equal((await activeFilter()).replace(/\s+/g, " "), `${inReview} 0`);
  assert.ok(!await visible(link(submitted)));
  await loads(page, () => tap(drafts));
  assert.equal((await activeFilter()).replace(/\s+/g, " "), `${draftLabel} 4`);
  const clearDraft = block("studio.md", "設計師的作品").find(line => line.startsWith(`${draftLabel}，`));
  assert.equal(await page.text(`${row(submitted)} .work-state`), clearDraft);
  assert.ok(await visible(link(first)));
});
