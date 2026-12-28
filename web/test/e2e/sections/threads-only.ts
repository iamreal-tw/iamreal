// The server's table with Threads only.

import { fill } from "../../../src/ui/copy.ts";
import { workspace } from "../../../../worker/test/account-workspace.ts";
import { ADMIN, accessJwt, certsOf, maintainerClaims, signingKey } from "../../../../worker/test/access.ts";
import { sleep } from "../cdp.ts";
import { THREADS, check, THREADS_NAME } from "../tools/run.ts";
import { A, C, at, K, count } from "../tools/copy.ts";
import { AHEAD, makeCard, dayOf } from "../tools/cards.ts";
import { component, worker } from "../tools/server.ts";
import { page, windows } from "../tools/browser.ts";
import { day, nextPagesOn, setDay, today } from "../tools/days.ts";
import { componentCount, recordCount, popupCount, challengeCount } from "../tools/counts.ts";
import { messageText, step, waitStep } from "../tools/screen.ts";
import { type AccountsSeen, typeRows, waitConfirm, waitAccounts, rowsOnScreen } from "../tools/accounts.ts";
import { screenshot, screenshotConfirm } from "../tools/screenshots.ts";
import { rewrite, intercept } from "../tools/intercept.ts";
import { tryStep } from "../tools/try-step.ts";
import { tabsOpen, changeFace } from "../tools/faces.ts";
import { toAccounts, checkRows, checkConfirm, finish, pageAtMidnight, checkDeclared } from "../tools/proof.ts";

// The server's table with Threads only (the first release's), and a card with no account
// elsewhere: steps 4, 5 and 7 speak of one platform, by its name. (Step 1 of this build still
// speaks of more than one: it goes by the platforms the build knows, test-example and threads;
// the production build's step 1 is checked last.) One card, from its first declaration to
// everything withdrawn, each by the button step 4 has for it: 下一步 with the field filled,
// 更新島民證明, 改成別的帳號, 停用 @… 的島民證明.
const single = await makeCard({ serial: "0a90567890abcdef1234567890abcdef" });
/** Steps 1 to 4 with the server's table cut to Threads on its way to the page. */
async function toAccountsThreadsOnly(o: {
  screenshots?: string;
  seen?: unknown[];
  beforePin?: () => Promise<void>;
} = {}): Promise<AccountsSeen> {
  const undo = await rewrite("*/api/v1/config", (body) => {
    body.platforms = body.platforms.filter((p: { platform: string }) => p.platform === THREADS);
  }, o.seen);
  try {
    return await toAccounts({ screenshots: o.screenshots, beforePin: o.beforePin });
  } finally {
    await undo();
  }
}

await tryStep("Threads only: a first declaration (the field alone)", async () => {
  component.card = single.spec();
  const seenConfig: unknown[] = [];
  const st = await toAccountsThreadsOnly({ screenshots: "single", seen: seenConfig });
  check(seenConfig.length === 2, `the config was read by step 1 and step 2, and changed on its way (${seenConfig.length})`);
  check(st.state === "never" && st.mode === "fill", `a new card: ${st.state} ${st.mode}`);
  // The field alone: no line under it, no rules of switching, nothing about who owns the account.
  checkRows("one platform", st.rows, { [THREADS]: [THREADS_NAME, "", []] });
  check(st.title === "你的 Threads 帳號" && st.title === fill(A.title_single, { platform: THREADS_NAME }), `step 4, one platform: the title "${st.title}"`);
  check(JSON.stringify(st.lead) === JSON.stringify([A.none_yet, "填上你的 Threads 帳號。"]), `step 4, one platform: ${JSON.stringify(st.lead)}`);
  check(
    !st.main.includes(A.switches_limited) && !st.main.includes(A.one_per_platform) && !st.main.includes(A.fill_one),
    "step 4, one platform, a first declaration: no rules of switching, not the sentences of more than one",
  );
  check(st.main.includes(fill(A.preview_note_single, { platform: THREADS_NAME })), "step 4, one platform: the preview, with the switches a typo costs");
  check((await page.eval<string>("document.title")) === "你的 Threads 帳號", "step 4, one platform: the page's title");
  check(JSON.stringify(st.buttons) === JSON.stringify([A.preview, C.common.next, C.common.cancel]), `step 4, one platform: the buttons ${JSON.stringify(st.buttons)}`);
  await screenshot("single-4-accounts");
  // The longest account, of the widest letters: on one line, inside the frame, at each width.
  const longest = "w".repeat(30);
  await typeRows({ [THREADS]: longest });
  checkConfirm("one platform, 30 letters", await waitConfirm(), [[THREADS, THREADS_NAME, at(longest), [K.first]]], C.app_sign.button_publish_proof, THREADS_NAME);
  await page.withViewportOverrides(async resize => {
    for (const width of [1280, 390, 320]) {
      await resize(width, 844);
      const fits = await page.eval<{ words: number; frame: number; lines: number; page: number }>(`(() => {
        const e = document.querySelector("[data-framed-account]");
        const range = document.createRange();
        range.selectNodeContents(e);
        const words = range.getBoundingClientRect();
        const frame = document.querySelector("[data-record]").getBoundingClientRect();
        return { words: words.right, frame: frame.right, lines: range.getClientRects().length, page: document.documentElement.scrollWidth - innerWidth };
      })()`);
      check(fits.words <= fits.frame - 18 && fits.lines === 1 && fits.page <= 0, `step 5, an account of 30 letters, ${width} wide: on one line inside the frame ${JSON.stringify(fits)}`);
      await screenshot(`single-5-confirm-longest-${width}`);
    }
  });
  await page.clickButton(C.common.back);
  await waitAccounts();
  await typeRows({ [THREADS]: "yui" });
  const c = await waitConfirm();
  checkConfirm("one platform", c, [[THREADS, THREADS_NAME, at("yui"), [K.first]]], C.app_sign.button_publish_proof, THREADS_NAME);
  check(c.intro === "按下後，會公開下列資訊：", `step 5, one platform: "${c.intro}"`);
  check(c.said === "有人用一張自然人憑證，\n表示這個 Threads 帳號是台灣人", `step 5, one platform: "${c.said}"`);
  check(c.buttons.includes("公開島民證明"), `step 5, one platform: the button ${JSON.stringify(c.buttons)}`);
  await screenshotConfirm("single-5-confirm");
});

/** Inspect the page while the browser is holding the display decision. */
async function checkPendingDisplay(label: string): Promise<void> {
  const blocked = await page.eval<boolean>(`new Promise(resolve => requestAnimationFrame(() => {
    resolve(!document.querySelector('[data-share], [data-return], [data-face-grid], [data-step="hang"], [data-step="your-card"] .actions'));
  }))`);
  check(blocked, `${label}: no share, reminder, picker or way forward before card-page answers`);
}

async function whileCheckingDisplay(label: string, run: () => Promise<void>): Promise<void> {
  const undo = await intercept("*/api/v1/card-page", async (p) => {
    try {
      await checkPendingDisplay(label);
    } finally {
      await page.send("Fetch.continueRequest", { requestId: p.requestId });
    }
  });
  try {
    await run();
  } finally {
    await undo();
  }
}

await tryStep("Threads only: first declaration accepted and linked from the profile", () => whileCheckingDisplay("first proof", async () => {
  await finish({
    label: "one platform",
    button: C.app_sign.button_publish_proof,
    card: [[THREADS_NAME, at("yui")]],
    record: [[THREADS_NAME, at("yui"), [K.first]]],
    single: THREADS_NAME,
    screenshots: "single",
    last: async () => {
      // The words of design/copy/card-proof.md, putting it on the profile, as written there.
      const hangTitle = await page.text("[data-step=\"hang\"] h1");
      check(hangTitle === "放到 Threads 個人檔案", `step 7, one platform: the heading "${hangTitle}"`);
      check((await page.text("[data-why-hang]")) === "把連結貼到個人檔案，大家就看得到。", `step 7, one platform: "${await page.text("[data-why-hang]")}"`);
      check((await page.text("[data-paste-steps]")) === "在個人檔案按「編輯個人檔案」、「連結」、「新增連結」，在「網址」貼上剛才複製的連結，再按 Threads 上的「完成」。", "step 7: the second thing in one sentence");
      check(!(await page.text()).includes("如果你換了新的自然人憑證"), "step 7: no sentence of a new card (#739)");
      check((await page.eval<string>("document.title")) === "放到 Threads 個人檔案", "step 7: the page's title");
    },
  });
}));

await tryStep("Threads only: an unused window closes when the challenge crosses midnight (#1031)", async () => {
  // The first signature is made 17 s before midnight; the wait for the second (IDLE_MS) ends as long after it.
  await toAccountsThreadsOnly({ beforePin: () => pageAtMidnight(day, -17_000) });
  await page.clickButton(A.refresh);
  const want: [string, string, string, string[]][] = [[THREADS, THREADS_NAME, at("yui"), [K.unchanged]]];
  checkConfirm("the challenge over midnight, before", await waitConfirm(), want, C.confirm.button_refresh, THREADS_NAME);
  const signs = componentCount("MakeSignature");
  const records = await recordCount();
  const opened = windows.opened;
  const tabs = await tabsOpen();
  const last = day;
  await nextPagesOn(day + 1);
  const loaded = popupCount();
  const undo = await intercept("*/api/v1/challenges", async (p) => {
    // Once the window has loaded: it is counted at the end.
    for (let i = 0; i < 50 && popupCount() === loaded; i++) await sleep(100);
    await pageAtMidnight(last, 500);
    await page.send("Fetch.continueRequest", { requestId: p.requestId });
  });
  try {
    await page.clickButton(C.confirm.button_refresh);
    await page.waitFor(`document.querySelector('[data-step="confirm"] [data-message]')?.innerText || null`, "the challenge over midnight: the sentence", 10_000);
  } finally {
    await undo();
  }
  check((await messageText()) === C.confirm.new_day, `the challenge over midnight: "${await messageText()}"`);
  checkConfirm("the challenge over midnight, after", await waitConfirm(), want, C.confirm.button_refresh, THREADS_NAME);
  // The new confirmation screen is available only after the unused window closes.
  check(windows.opened === opened + 1 && (await tabsOpen()) === tabs, `the challenge over midnight: the window opened was closed (${windows.opened - opened} opened; ${tabs} tabs before, ${await tabsOpen()} after)`);
  check(componentCount("MakeSignature") === signs && (await recordCount()) === records, "the challenge over midnight: no second signature, nothing recorded");
  await screenshot("single-5-confirm-challenge-midnight");
});
await tryStep("Threads only: submit after the challenge crosses midnight (#1031)", async () => {
  const submissions: Record<string, unknown>[] = [];
  await finish({ label: "one platform, the challenge over midnight", button: C.confirm.button_refresh, card: [[THREADS_NAME, at("yui")]], record: [[THREADS_NAME, at("yui"), [K.unchanged]]], single: THREADS_NAME, submissions });
  check(submissions.length === 1 && String(submissions[0]?.challenge).startsWith(`${today()}.`), "the accepted proof used the new day's challenge");
});

await tryStep("Threads only: confirmation after midnight switches to the new date (#1031)", async () => {
  const st = await toAccountsThreadsOnly({ beforePin: () => pageAtMidnight(day, -17_000) });
  checkDeclared("one platform, before midnight", st, [["", at("yui")]], 0);
  await page.clickButton(A.refresh);
  const want: [string, string, string, string[]][] = [[THREADS, THREADS_NAME, at("yui"), [K.unchanged]]];
  const before = await waitConfirm();
  checkConfirm("before midnight", before, want, C.confirm.button_refresh, THREADS_NAME);
  const signs = componentCount("MakeSignature");
  const challenges = challengeCount();
  const records = await recordCount();
  const windowsBefore = windows.opened;
  const last = day;
  await nextPagesOn(day + 1);
  await pageAtMidnight(last, 500);
  await page.clickButton(C.confirm.button_refresh);
  await page.waitFor(`document.querySelector('[data-step="confirm"] [data-message]')?.innerText || null`, "after midnight: the sentence", 10_000);
  check((await messageText()) === "已經過了午夜，簽署日期換成今天。請再確認一次。", `after midnight: "${await messageText()}"`);
  // The same screen, dated the new day (checkConfirm reads the test's day).
  const after = await waitConfirm();
  checkConfirm("after midnight", after, want, C.confirm.button_refresh, THREADS_NAME);
  check(before.facts[0]?.[1] === dayOf(last) && after.facts[0]?.[1] === dayOf(last + 1), `the date in the frame: ${before.facts[0]?.[1]}, then ${after.facts[0]?.[1]}`);
  check(componentCount("MakeSignature") === signs && challengeCount() === challenges && (await recordCount()) === records, "after midnight: no second signature, no challenge, nothing recorded");
  check(windows.opened === windowsBefore, "after midnight: no window of the component was opened");
  await screenshot("single-5-confirm-midnight");
});
await tryStep("Threads only: submit on the newly confirmed date (#1031)", async () => {
  const submissions: Record<string, unknown>[] = [];
  await finish({ label: "one platform, after midnight", button: C.confirm.button_refresh, card: [[THREADS_NAME, at("yui")]], record: [[THREADS_NAME, at("yui"), [K.unchanged]]], single: THREADS_NAME, submissions });
  check(submissions.length === 1 && String(submissions[0]?.challenge).startsWith(`${today()}.`), "the accepted proof used the newly confirmed date");
});

await tryStep("Threads only, declared: 更新島民證明 (the list as it is), 上一步 and again", async () => {
  component.card = single.spec();
  await setDay(day + 1);
  const st = await toAccountsThreadsOnly();
  checkDeclared("one platform, declared yesterday", st, [["", at("yui")]], 1);
  check(st.title === "你的 Threads 帳號", `one platform, declared: the title "${st.title}"`);
  await page.eval(`document.activeElement?.blur()`);
  await screenshot("single-4-accounts-existing");
  const signs = componentCount("MakeSignature");
  await page.clickButton(A.refresh);
  const want: [string, string, string, string[]][] = [[THREADS, THREADS_NAME, at("yui"), [K.unchanged]]];
  checkConfirm("one platform, 更新島民證明", await waitConfirm(), want, C.confirm.button_refresh, THREADS_NAME);
  check(C.confirm.button_refresh === A.refresh, "step 5's button is step 4's word: 更新島民證明");
  await screenshotConfirm("single-5-confirm-refresh");
  await page.clickButton(C.common.back);
  checkDeclared("上一步 from 更新島民證明", await waitAccounts(), [["", at("yui")]], 1);
  await page.clickButton(A.refresh);
  checkConfirm("one platform, 更新島民證明 again", await waitConfirm(), want, C.confirm.button_refresh, THREADS_NAME);
  check(componentCount("MakeSignature") === signs, "back and forth: nothing signed");
  await tryStep("Threads only: refresh is recorded and the face changes", () => whileCheckingDisplay("refresh", async () => {
    await finish({ label: "one platform, 更新島民證明", button: C.confirm.button_refresh, card: [[THREADS_NAME, at("yui")]], record: [[THREADS_NAME, at("yui"), [K.unchanged]]], single: THREADS_NAME, screenshots: "single-refresh", faces: changeFace });
  }));
});

await tryStep("Threads only: 改成別的帳號 (@yui to @yui.tw): the limit said only then; 上一步; an empty field; 上一步", async () => {
  const st = await toAccountsThreadsOnly();
  checkDeclared("one platform, declared today", st, [["", at("yui")]], 0);
  await page.clickButton(A.switch);
  const sw = await waitAccounts();
  check(sw.mode === "switch" && sw.title === "你的 Threads 帳號", `改成別的帳號: ${sw.mode} "${sw.title}"`);
  check(JSON.stringify(sw.lead) === JSON.stringify([fill(A.declared_inline, { account: at("yui") })]), `改成別的帳號: ${JSON.stringify(sw.lead)}`);
  checkRows("改成別的帳號", sw.rows, { [THREADS]: [THREADS_NAME, "", []] });
  const lines = await page.eval<string[]>(`[...document.querySelectorAll('[data-switch-lines] p')].map((e) => e.innerText)`);
  check(JSON.stringify(lines) === JSON.stringify([fill(A.switch_effect, { account: at("yui") }) + fill(A.switch_limit, { switches_left: 4 }), fill(A.preview_note_single_counted, { platform: THREADS_NAME })]), `改成別的帳號: what it does, the switches left after it ${JSON.stringify(lines)}`);
  check(JSON.stringify(sw.buttons) === JSON.stringify([A.preview, C.common.back, C.common.next, C.common.cancel]), `改成別的帳號: the buttons ${JSON.stringify(sw.buttons)}`);
  await page.eval(`document.activeElement?.blur()`);
  await screenshot("single-4-accounts-switch");
  // An empty field: nowhere (withdrawing is the other button).
  await page.clickButton(C.common.next);
  const why = (await rowsOnScreen()).find((r) => r.platform === THREADS)?.why;
  check(why === A.need_one && (await page.eval<boolean>(`!!${step("accounts")}`)), `改成別的帳號, empty: "${why}"`);
  // 上一步: back to what the card declares.
  await page.clickButton(C.common.back);
  checkDeclared("上一步", await waitAccounts(), [["", at("yui")]], 0);
  await page.clickButton(A.switch);
  await waitAccounts();
  await typeRows({ [THREADS]: "yui.tw" });
  const want: [string, string, string, string[]][] = [[THREADS, THREADS_NAME, at("yui.tw"), [fill(K.switch, { previous: at("yui") }), fill(C.confirm.uses_switch, { switches_left: 4 })]]];
  const switchButton = fill(C.confirm.button_switch, { account: at("yui.tw") });
  checkConfirm("one platform, a switch", await waitConfirm(), want, switchButton, THREADS_NAME);
  await screenshotConfirm("single-5-confirm-switch");
  await page.clickButton(C.common.back);
  const again = await waitAccounts();
  check(again.mode === "switch" && again.rows[0]?.value === "yui.tw", `上一步: 改成別的帳號 with what was typed (${again.mode}, ${again.rows[0]?.value})`);
  await page.clickButton(C.common.next);
  checkConfirm("one platform, a switch again", await waitConfirm(), want, switchButton, THREADS_NAME);
  await tryStep("Threads only: the switch is recorded", async () => {
    await finish({
      label: "one platform, 改成別的帳號",
      button: switchButton,
      card: [[THREADS_NAME, at("yui.tw")]],
      record: [[THREADS_NAME, at("yui.tw"), [fill(K.switch, { previous: at("yui") })]]],
      single: THREADS_NAME,
      screenshots: "single-switch",
    });
  });
});

await tryStep("Threads only: the confirmation for 停用 @yui.tw 的島民證明", async () => {
  const st = await toAccountsThreadsOnly();
  checkDeclared("one platform, switched today", st, [["", at("yui.tw")]], 0);
  const withdraw = fill(A.withdraw, { account: at("yui.tw") });
  await page.clickButton(withdraw);
  const button = fill(C.confirm.button_withdraw, { account: at("yui.tw") });
  check(button === withdraw, "step 5's button is step 4's words: 停用 @yui.tw 的島民證明");
  checkConfirm("one platform, withdrawn", await waitConfirm(), [[THREADS, THREADS_NAME, at("yui.tw"), [K.withdraw]]], button, THREADS_NAME);
  await screenshotConfirm("single-5-confirm-withdraw");
  await tryStep("Threads only: withdrawal is recorded and still shown the next day", async () => {
    const submissions: Record<string, unknown>[] = [];
    await finish({ label: "one platform, 停用島民證明", button, card: [], record: [[THREADS_NAME, at("yui.tw"), [K.withdraw]]], single: THREADS_NAME, submissions, screenshots: "single-withdraw" });
    check(JSON.stringify(submissions.map((s) => s.accounts)) === JSON.stringify([[]]), `停用島民證明: the list sent is empty ${JSON.stringify(submissions.map((s) => s.accounts))}`);
    // 3 records today: the next day, step 4 as for a first declaration, with what was withdrawn and the switches left.
    await setDay(day + 1);
    const none = await toAccountsThreadsOnly();
    check(none.state === "nothing" && none.mode === "fill", `everything withdrawn: ${none.state} ${none.mode}`);
    check(JSON.stringify(none.lead) === JSON.stringify([A.nothing_now, "填上你的 Threads 帳號。"]), `everything withdrawn: ${JSON.stringify(none.lead)}`);
    checkRows("one platform, withdrawn", none.rows, { [THREADS]: [THREADS_NAME, "", [fill(A.row_withdrawn, { last_declared: at("yui.tw") }), count(1)]] });
    await screenshot("single-4-accounts-nothing");
    await typeRows({ [THREADS]: "yui.tw" });
    await waitConfirm();
    const undo = await rewrite("*/api/v1/faces", () => ({ faces: null }));
    try {
      const result = await finish({
        label: "the list is unavailable after a withdrawal",
        button: C.app_sign.button_publish_proof,
        card: [[THREADS_NAME, at("yui.tw")]],
        record: [[THREADS_NAME, at("yui.tw"), [K.again]]],
        single: THREADS_NAME,
        faces: async () => {
          check(await page.text("[data-faces-unavailable]") === C.faces.unavailable, "the list could not be loaded");
          check(await page.eval<boolean>('!document.querySelector(".actions button").disabled'), "the current face can still be used");
        },
      });
      check(result?.pageFace === "glass-night" && result.yourCard?.chooseRequests === 0 && result.nextRequests === 0, "the existing face stays without a request");
    } finally {
      await undo();
    }
  });
});

await tryStep("a new card can publish before the owner moves the display setting to it", async () => {
  const first = await makeCard({ serial: "1a90567890abcdef1234567890abcdef" });
  const next = await makeCard({ serial: "2a90567890abcdef1234567890abcdef" });
  const key = await signingKey("web-display-stop");
  await worker.setAccessCerts(certsOf(key));
  const origin = `https://${ADMIN.host}`;
  const headers = { Origin: origin, "Cf-Access-Jwt-Assertion": await accessJwt(key, maintainerClaims(new Date(Date.now() + AHEAD + day * 86_400_000 - 60_000))) };
  const { change } = workspace(worker, origin, headers);
  const choose = async (shortId: string) => {
    const result = await change({ username: "alice", choice: "only", only: `https://iamreal.tw/p/${shortId}` });
    if (result.status !== 200) throw new Error(`could not confirm the account display setting (${result.status})`);
  };
  const idOf = (confirmation: Awaited<ReturnType<typeof waitConfirm>>) => {
    const id = confirmation.facts.find(([label]) => label === C.confirm.short_id_label)?.[1]?.split(" ")[0];
    if (!id) throw new Error("could not read the short ID from the confirmation");
    return id;
  };
  component.card = first.spec();
  await toAccountsThreadsOnly();
  await typeRows({ [THREADS]: "alice" });
  const cardA = idOf(await waitConfirm());
  const stopShowing = await rewrite("*/api/v1/card-page", body => {
    Object.assign(body.cards[0], { account: null, face: null, card_image_version: null, switches_left: 5, display_stop: "redacted" });
  });
  try {
    await page.clickButton(C.app_sign.button_publish_proof);
    await waitStep("accounts", "the choices for the completed redacted proof", 120_000);
    check((await page.text()).includes(C.accounts.redacted_current), "the completed proof offers a fresh start");
    check(await page.eval<boolean>(`!document.querySelector('[data-share]')`), "the completed redacted proof has no share links");
  } finally {
    await stopShowing();
  }
  const publicCard = async (id: string) => (await worker.fetch(`/p/${id}`)).text();
  let cardB: string;
  await choose(cardA);

  try {
    component.card = next.spec();
    await toAccountsThreadsOnly();
    const stopLookup = await intercept("*/api/v1/account-display", (p) =>
      page.send("Fetch.failRequest", { requestId: p.requestId, errorReason: "ConnectionFailed" }));
    try {
      await typeRows({ [THREADS]: "alice" });
      await waitConfirm();
      check((await page.text("[data-before-display-stop]")).includes(C.display_stop.before_unavailable), "a failed lookup is reported before signing");
      await page.clickButton(C.common.back);
      await waitAccounts();
    } finally {
      await stopLookup();
    }
    const bodies: unknown[] = [];
    const undo = await intercept("*/api/v1/account-display", async (p) => {
      bodies.push(JSON.parse(p.request.postData));
      await page.send("Fetch.continueRequest", { requestId: p.requestId });
    });
    try {
      await typeRows({ [THREADS]: "alice" });
      cardB = idOf(await waitConfirm());
    } finally {
      await undo();
    }
    check(JSON.stringify(bodies) === JSON.stringify([{ account: "alice" }]), "the display lookup sends only the account");
    check((await page.text("[data-before-display-stop]")).includes(C.display_stop.before_hidden), "confirmation shows the restriction");
    check(await page.eval<boolean>(`Boolean(document.querySelector('[data-before-display-stop]').compareDocumentPosition(document.querySelector('[data-record]')) & Node.DOCUMENT_POSITION_FOLLOWING)`), "the display warning is before the public record");
    check((await page.text("[data-intro]")) === C.display_stop.record_intro, "confirmation says where the account is published");
    const cardAbsent = () => page.eval<boolean>(`!document.querySelector('[data-proof], [data-face-card], [data-faces], [data-card-account], [data-share]') &&
      !document.querySelector('[data-step="your-card"]').outerHTML.includes("alice")`);
    const stopCardPage = await intercept("*/api/v1/card-page", async (p) => {
      try {
        await checkPendingDisplay("account owner hides the card");
      } finally {
        await page.send("Fetch.failRequest", { requestId: p.requestId, errorReason: "ConnectionFailed" });
      }
    });
    try {
      await page.clickButton(C.app_sign.button_publish_proof);
      await waitStep("your-card", "the new island proof with a stopped account", 120_000);
      await page.waitFor(`!!document.querySelector('[data-display-ready]') || null`, "the stopped account's display decision");
      check(await cardAbsent(), "no local name or image while the display decision is unavailable");
      check((await page.text("[data-display-stop]")).includes(C.display_stop.after_unavailable), "a failed card-page lookup offers a retry");
    } finally {
      await stopCardPage();
    }
    await page.click("[data-display-stop] button");
    await page.waitFor(`document.querySelector('[data-display-stop]')?.textContent?.includes(${JSON.stringify(C.display_stop.owner_hidden)}) || null`, "the retried display lookup");
    check((await page.text("[data-display-stop] p.small")) === C.display_stop.replacement_card, "the new proof asks the owner to include the link");
    check(await cardAbsent(), "the stopped proof has no cached account, card or face picker");
    const proofLink = await page.eval<string>(`document.querySelector('[data-owner-proof-link]').href`);
    check(new URL(proofLink).pathname === `/p/${cardB}`, "the displayed link goes to the new proof");
    await page.click("[data-owner-proof-copy]");
    await page.waitFor(`document.querySelector('[data-owner-proof-copy]').textContent === ${JSON.stringify(C.done.copied)} || null`, "the link was copied");
    check(await page.eval<string>("navigator.clipboard.readText()") === proofLink, "the copied link is the new proof's public link");
    check(await page.eval<boolean>(`[...document.querySelectorAll('main button, .step button')].some((b) => b.textContent === ${JSON.stringify(C.common.done)})`), "the cardholder can finish without putting the proof on Threads");
    await page.clickButton(C.common.done);
    await page.waitFor(`location.pathname === ${JSON.stringify(`/p/${cardB}`)} || null`, "the second cardholder finishes at the new proof's page");
    check(!(await publicCard(cardB)).includes("@alice") && (await publicCard(cardA)).includes("@alice"), "the new proof is public without the account, and the older proof shows it");
    await choose(cardB);
    check((await publicCard(cardB)).includes("@alice") && !(await publicCard(cardA)).includes("@alice"), "changing the setting shows the account on the new proof alone, without another signature");
    check((await change({ username: "alice", choice: "none" })).ok, "the owner hides every proof");
    check(!(await publicCard(cardA)).includes("@alice") && !(await publicCard(cardB)).includes("@alice"), "neither card shows the account");
  } finally {
    const result = await change({ username: "alice", choice: "clear" });
    if (result.status !== 200) throw new Error(`could not clear the test setting (${result.status})`);
  }
  check((await publicCard(cardA)).includes("@alice") && (await publicCard(cardB)).includes("@alice"), "clearing the setting restores both proofs without signing again");
});
