// Arrange from works management with and without the drag enhancement.
import assert from "node:assert/strict";
import { darkPicture } from "../../worker/test/face-pictures.ts";
import { block } from "../../worker/test/copy.ts";
import { workInReview } from "../../studio/test/work-forms.ts";
import { DESKTOP, PHONE, loads, register, withStudio } from "./worker-studio-browser.ts";

await withStudio("worker-studio-arrange", async ctx => {
  const { studio, page, ORIGIN, here, reviewerHeaders, width, sideways, keyPress } = ctx;
  const Cookie = await register(ctx);
  const local: typeof studio = { ...studio, fetch: (path, init) => studio.fetch(new URL(path, ORIGIN).href, init) };
  const same = { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin" };
  for (const code of ["jia", "yi"]) {
    const work = await workInReview(local, await darkPicture(), { ...same, Cookie });
    const approved = await local.fetch(`/admin/works/${work}/approve`, {
      method: "POST",
      headers: { ...same, ...reviewerHeaders, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ revision: "3", subject: "plants", code }).toString(),
    });
    assert.equal(approved.status, 303, await approved.text());
  }
  await studio.askedOfBackEnd();
  const [name, value] = Cookie.split("=");
  assert.ok(name && value);
  await page.send("Network.setCookie", { name, value, url: ORIGIN, secure: true, httpOnly: true });

  const [title] = block("studio.md", "排列公開作品");
  const [unsaved, save, cancel] = block("studio.md", "排列公開作品", 3);
  const [workManagement] = block("studio.md", "作品管理側欄");
  const label = (line: string) => line.slice(1, line.indexOf("]")).trim();
  const [saved] = block("studio.md", "排列公開作品", 4);
  const wall = ORIGIN + "/?state=listed#works";
  const arrange = () => loads(page, () => page.click('a[href="/?state=listed&arrange"]'));
  const order = () => page.eval<string[]>('[...document.querySelectorAll("[name=face]")].map(input => input.value)');
  const row = (code: string) => `main li:has(input[name=face][value="${code}"])`;
  const first = ["jia", "yi"];
  const second = ["yi", "jia"];

  await width(DESKTOP);
  await page.goto(ORIGIN + "/");
  const selected = await page.eval<string>('"#" + document.querySelector(".works a[id]").id');
  await page.goto(ORIGIN + "/?state=listed" + selected);
  await arrange();
  assert.equal(await page.text("main h2"), title);
  assert.equal(await page.text('aside a[aria-current="page"]'), label(workManagement!));
  await page.waitFor(`document.querySelector('${row("yi")}').draggable`, "arrange mode enables dragging");
  const points = await page.eval<{ x: number; y: number }[]>(`["yi", "jia"].map(code => {
    const row = document.querySelector('main li:has(input[name=face][value="' + code + '"])');
    const rect = row.getBoundingClientRect();
    return { x: rect.left + 12, y: rect.top + rect.height / 2 };
  })`);
  const [from, to] = points;
  assert.ok(from && to);
  await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...from });
  await page.send("Input.dispatchMouseEvent", { type: "mousePressed", ...from, button: "left", buttons: 1, clickCount: 1 });
  for (const fraction of [0.25, 0.5, 0.75, 1, 1]) {
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: to.x, y: from.y + (to.y - from.y) * fraction, button: "left", buttons: 1 });
  }
  await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...to, button: "left" });
  await page.waitFor(`document.querySelector("main [name=face]").value === "yi"`, "dropping the second work makes it first");
  assert.deepEqual(await order(), second);
  assert.equal(await page.text("main form [role=status]"), unsaved);
  assert.ok(await ctx.visible(`${row("yi")} button[value="yi down"]`));
  assert.ok(!await ctx.visible(`${row("yi")} button[value="yi up"]`));
  const cancelLink = 'main a[href="/?state=listed&order=cancelled"]';
  assert.equal(await page.text(cancelLink), label(cancel!));
  await loads(page, () => page.click(cancelLink));
  assert.equal(await here(), ORIGIN + "/?state=listed&order=cancelled");
  await page.waitFor(`document.querySelector('${selected}[data-wall-current]') !== null`, "cancel restores the selected work");
  assert.deepEqual(await studio.askedOfBackEnd(), []);
  await arrange();
  assert.deepEqual(await order(), first);

  await width(PHONE);
  await page.send("Emulation.setScriptExecutionDisabled", { value: true });
  await page.goto(wall);
  await arrange();
  assert.equal(await sideways(), 0);
  const up = 'button[value="yi up"]';
  const down = 'button[value="yi down"]';
  assert.ok(await ctx.visible(up));
  await page.eval(`document.querySelector('${up}').focus()`);
  await loads(page, () => keyPress("Enter", 13));
  await page.waitForFocus(down, "focus follows the work to its remaining button");
  assert.deepEqual(await order(), second);
  assert.equal(await sideways(), 0);
  await loads(page, () => page.clickButton(label(save!)));
  assert.equal(await here(), ORIGIN + "/?state=listed&order=saved");
  assert.ok((await page.text("main [role=status]")).startsWith(saved!));
  await arrange();
  assert.deepEqual(await order(), second);
});
