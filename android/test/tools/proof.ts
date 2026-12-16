// One card proof from the home screen to its record, screen by screen, for the card proof flow (../card-proof.ts).
import { sleep } from "../emulator.ts";
import { PIN, card } from "./backend.ts";
import { app, say } from "./copy.ts";
import { RECORD_SENSE } from "./hang.ts";
import { onTop } from "./phone.ts";
import { APP, NAME, NAME_MASKED, SITE, check, emulator, waitUntil } from "./run.ts";
import { field, find, hideKeyboard, press, shot, shows, textsOf, toTop, visible, waitNode, waitScreen, waitText, wholeScreen } from "./screen.ts";
import { designShot, storeShot } from "./screenshots.ts";
import { ASKED_WITHIN, CARD_IMAGE, CARD_PAGE, asked, askings, away, countsOfDone, hold, holdAnswer, pinsHanded, server, turnAway, waitingTaps } from "./server.ts";
import { BEFORE, CARD_STEP, CONFIRM, FIRST_ITEMS, HOME_GET, HOME_TITLE, PANEL, PROGRESS_ITEMS, READ_ITEMS, SIGN, SIGN_ITEMS, THREADS, anyStep, atHome, atHomeButton, atSign, firstTap, framed, framedAs, pressSign, recordsSent, signButton, startFromHome, step, typePin } from "./steps.ts";
import { turnedAwayAtCardState, turnedAwayAtStart, turnedAwayAtSubmission } from "./turned-away.ts";

interface Proof {
  /** For the log, and for the names of the screenshots. */
  what: string;
  name: string;
  /** Reads every screen against the copy (the first card proof); the others read what differs. */
  thorough: boolean;
  /**
   * The four ways (design/copy/card-proof.md, "app 的來意和步數"):
   * get: the card read, the account typed, signed, confirmed; then 選一張卡面.
   * switch (from the settings): the other account typed, signed, confirmed; then 放到 Threads 個人檔案.
   * update: signed, and sent with no confirmation; then the home screen.
   * withdraw (from the settings): signed, confirmed; then the home screen.
   */
  does: "get" | "switch" | "update" | "withdraw";
  /** What is signed: the account typed, or the one the phone keeps. */
  account: string;
  /** The account the card has before: "" for none. */
  current: string;
  /** Begins the card proof from where the screen is, in place of the home screen's button. */
  start?: () => void | Promise<void>;
  /** The name of the face it is for, said above its screen. */
  face?: string;
  /** The card held to the phone, where it is not the first one. */
  held?: string;
  /** An update: how the card's short ID begins, which the phone keeps. */
  shortId?: string;
  /** The server turns requests away as too many people (section 8): the home screen's config, the start, the challenge, the card's state, the submission. */
  turnedAway?: boolean;
  /** An update: while its record is with the server, the system's back, a turn of the phone and the app left change nothing. */
  interrupted?: true;
  /** The submission's answer has a version of the card's image the phone has no image of, which the app asks for with `card-page`. */
  newImage?: true;
  date: string;
}

/** The panel of the first tap and the screen behind it, which a first island proof begins with: the card read, its name, no PIN. */
async function firstTapRead(): Promise<void> {
  const [handed, states] = [pinsHanded, asked.get("POST /api/v1/card-state") ?? 0];
  await waitNode((n) => n.id === "card-start", "開始感應");
  await shot("step-card");
  {
    const s = await wholeScreen();
    await shows(s, "感應卡片", [CARD_STEP, say("app_read.title"), say("app_sign.card_step_1"), say("app_sign.card_start"), say("app_sign.card_step_2_android"), say("app_demo.stop"), say("common.cancel")]);
    await check(!s.includes(say("common.back")) && !FIRST_ITEMS.some((x) => s.includes(x)) && !(await visible()).some((n) => n.id === "pin"), "感應卡片, the first screen: no 上一步, no list yet, and no PIN asked for");
    // Where on its back differs from one Android phone to another: nothing here says the iPhone's place.
    await check(!s.some((t) => t.includes(say("app_read.spot_iphone"))), "感應卡片 does not say the iPhone's place");
  }
  // The demonstration of where the card goes (design/copy/card-proof.md, "示範"): one element to a screen reader; it plays by itself
  // when the screen comes up, three rounds, and 停止播放 goes straight to its rest: the card in place.
  {
    const picture = await find((n) => n.id === "sense-demo", "the demonstration of 感應卡片");
    await check(picture.description === say("app_demo.sense_android"), `the demonstration of 感應卡片 reads as its one sentence of the copy ("${picture.description.slice(0, 20)}…")`);
    const [stop, replay] = [say("app_demo.stop"), say("app_demo.replay")];
    const playing = await visible();
    const words = textsOf(playing);
    await check(words.includes(stop) && !words.includes(replay), "感應卡片: the demonstration plays by itself, and its button says 停止播放");
    await press(stop, playing);
    const stopped = textsOf(await waitScreen(replay, "the demonstration of 感應卡片 stopped", 10_000));
    await check(stopped.includes(replay) && !stopped.includes(stop), "感應卡片: 停止播放 stops the demonstration, and its button says 再看一次");
    // Pressing the picture itself does what its words in the corner say.
    await emulator.tap(await find((n) => n.id === "sense-demo", "the demonstration of 感應卡片"));
    const replaying = await waitScreen(stop, "the demonstration of 感應卡片 played again by pressing it", 10_000);
    await emulator.tap(await find((n) => n.id === "sense-demo", "the demonstration of 感應卡片", replaying));
    await waitText(replay, "the demonstration of 感應卡片 stopped by pressing it", 10_000);
    await check(true, "感應卡片: pressing the demonstration plays it again, and stops it");
    if (RECORD_SENSE !== undefined) {
      await emulator.adb("emu", "screenrecord", "start", "--fps", "60", "--bit-rate", "12M", "--time-limit", "40", RECORD_SENSE);
      await sleep(1_000);
      await press(replay);
      await sleep(28_000);
      await emulator.adb("emu", "screenrecord", "stop");
      await waitText(replay, "the demonstration of 感應卡片 at rest after its three rounds", 10_000);
      await check(true, `感應卡片: the demonstration came to rest by itself after its rounds, recorded as ${RECORD_SENSE}`);
    }
  }
  await toTop();
  await designShot("card-proof-app-2-read-android-phone.png");
  {
    // The button before the demonstration, both on the first screen.
    const now = await visible();
    const [start, picture] = [now.find((n) => n.id === "card-start"), now.find((n) => n.id === "sense-demo")];
    await check(start !== undefined && picture !== undefined && start.bottom < picture.top, "感應卡片: 開始感應 is above the demonstration, without scrolling");
  }
  await emulator.tap(await field("card-start"));
  await waitText(PANEL, "the panel");
  await shot("panel-waiting");
  await storeShot("phone-1-read.png", false);
  await shows(textsOf(await visible()), "the panel, waiting for the card,", [PANEL, say("common.cancel")]);
  await hold(await card(6_000));
  const reading = say("app_panel.reading");
  const panel = await waitScreen(reading, "the panel while the card is read", 20_000);
  await shows(textsOf(panel), "the panel, reading,", [say("app_panel.android_busy_title"), reading]);
  await waitText(say("app_sign.panel_read"), "the panel when the card was read", 20_000);
  await shot("panel-read");
  await waitNode((n) => n.id === "card-name", "the name of the card", 60_000);
  await shot("step-card-read");
  {
    const s = await wholeScreen();
    const change = say("app_sign.change_card");
    await shows(s, "感應卡片, the card read,", [CARD_STEP, ...FIRST_ITEMS, say("common.done"), say("pin.card_read"), NAME_MASKED, say("app_sign.card_not_this", { change_card: change }), say("common.next"), say("common.cancel")]);
    await check(!s.some((t) => t.includes(NAME)) && !s.includes(say("common.halted")), "感應卡片, the card read: the whole name is nowhere, and nothing stopped");
  }
  await check(pinsHanded === handed && (asked.get("POST /api/v1/card-state") ?? 0) === states, "感應卡片: the card was handed no PIN, and the server was asked nothing of it");
}

/** The account typed before the PIN, of a first island proof or another account. Leaves it typed, 下一步 not pressed. */
async function typedBefore(p: Proof): Promise<void> {
  const at = p.does === "get" ? BEFORE : step(1, 4);
  await waitText(at, "the account before the PIN");
  await shot(`before-${p.name}`);
  const s = await wholeScreen();
  await shows(s, "the account before the PIN", [say("accounts.title_single", { platform: THREADS }), THREADS, "@", say("app_accounts.preview"), say("accounts.preview_note_single", { platform: THREADS }), say("common.next"), say("common.cancel")]);
  // The card's state is not known yet: nothing of what the card has now, nor of how many changes are left; and no name of the card beside the account.
  for (const a of [say("accounts.none_yet"), say("accounts.nothing_now"), say("accounts.declared_now"), say("accounts.refresh"), say("accounts.title"), say("accounts.edit_list"), say("accounts.preview"), NAME_MASKED]) await check(!s.includes(a), `the account before the PIN does not say "${a.slice(0, 40)}"`);
  if (p.does === "switch") {
    await shows(s, "the account before the PIN, for another account,", [say("app_sign.switch_now", { account: `@${p.current}` }), say("app_accounts.switches_later")]);
    await check(!s.includes(say("common.back")), "the account before the PIN, the first screen of another account: no 上一步");
  } else {
    await shows(s, "the account before the PIN, of a first island proof,", [say("accounts.fill_one_single", { platform: THREADS }), say("common.back")]);
    await check(!s.includes(say("app_accounts.switches_later")), "the account before the PIN, of a first island proof, says nothing of changing it");
  }
  await check((await field("account-threads")).text === "", "the account before the PIN: the field is empty");
  // Nothing typed: 下一步 goes nowhere.
  await press(say("common.next"));
  await waitText(say("accounts.need_one"), "the account before the PIN: the sentence for an empty field", 10_000);
  await typeAccount(p.account);
  if (p.thorough) await designShot("card-proof-app-4-accounts-phone.png");
  if (p.thorough) await storeShot("phone-3-accounts.png");
}

/** Types an account into the Threads field, which is empty. */
export async function typeAccount(account: string): Promise<void> {
  await emulator.tap(await field("account-threads"));
  await emulator.type(account);
  await hideKeyboard();
  await check((await field("account-threads")).text === account, `the accounts: the field now holds "${account}"`);
  await check(!textsOf(await visible()).includes(say("accounts.need_one")), "the accounts: once an account is typed, 請至少填一個帳號。 is gone");
}

/** 用自然人憑證簽署 before its tap: what is signed, in the frame, and the PIN's field. */
async function signScreen(p: Proof, at: string | undefined): Promise<void> {
  await atSign("用自然人憑證簽署");
  await shot(`sign-${p.name}`);
  const s = await wholeScreen();
  await toTop();
  const update = p.does === "update";
  await shows(s, "用自然人憑證簽署", [say("app_sign.title"), say(update ? "app_sign.intro_publish" : "app_sign.intro_sign"), say("app_sign.pin_label"), say("app_sign.stays"), say(update ? "app_sign.button_publish" : "app_sign.button_sign")]);
  const said = p.does === "withdraw" ? `${say("app_sign.withdraw", { platform: THREADS })}\n@${p.account}` : framedAs(`@${p.account}`);
  await check(await framed() === said, `用自然人憑證簽署: the frame is ${JSON.stringify(said)}`);
  if (at === undefined) await check(!anyStep(s), "用自然人憑證簽署 of an update says no step");
  else await shows(s, "用自然人憑證簽署", [at]);
  const published = [say("app_sign.date_today", { date: p.date }), say("app_sign.private"), say("app_sign.cannot_delete"), say("app_sign.agree_sign", { terms_of_use: say("confirm.terms_of_use"), privacy_statement: say("confirm.privacy_statement") })];
  if (update) await shows(s, "用自然人憑證簽署, which makes it public,", [say("app_sign.date"), say("confirm.short_id_label"), say("confirm.short_id", { short_id: p.shortId! }), ...published]);
  else for (const a of [say("app_sign.date"), say("confirm.short_id_label"), ...published]) await check(!s.includes(a), `用自然人憑證簽署, with a confirmation to come, does not say "${a.slice(0, 40)}"`);
  // 上一步 where a screen came before this one; 取消 on every one.
  await check(s.includes(say("common.back")) === (p.does === "get" || p.does === "switch") && s.includes(say("common.cancel")), "用自然人憑證簽署: 取消, and 上一步 where the account came before it");
  await check(s.includes(say("app_faces.under_way_title", { face: p.face ?? "" })) === (p.face !== undefined), "用自然人憑證簽署: what it is for is above it for a face, and for nothing else");
  await check(!s.some((t) => t.includes(NAME) || t.includes(NAME_MASKED)), "用自然人憑證簽署: no name of a card beside the account");
  await check((await field("pin")).text === "", "用自然人憑證簽署: the PIN's field is empty");
}

/** The PIN's field: none typed, one no card takes, 上一步 and the account still there. */
async function pinField(p: Proof): Promise<void> {
  await pressSign();
  const empty = await waitScreen(say("app_pin.need_pin"), "the sentence for an empty PIN", 10_000);
  await check(empty.some(signButton) && waitingTaps.length === 0, "用自然人憑證簽署: with no PIN typed, the button asks for no card");
  // A PIN no card takes: not sent, and gone (the right PIN typed next into an empty field signs below).
  await typePin("12345");
  await pressSign();
  const invalid = await waitScreen(say("app_pin.pin_format"), "the sentence for a PIN no card takes", 10_000);
  await check(invalid.some(signButton) && invalid.find((n) => n.id === "pin")?.text === "" && waitingTaps.length === 0, "用自然人憑證簽署: with a PIN of 5 characters, no card is asked for, and the field is empty");
  await press(say("common.back"));
  await waitText(BEFORE, "the account before the PIN again, from the signing", 10_000);
  await check((await field("account-threads")).text === p.account, `用自然人憑證簽署: 上一步 goes back to the account, "${p.account}" still in the field`);
  // 上一步 there: the card that was read, not read again; 下一步 twice, and the PIN's field again.
  const before = server.taps;
  await press(say("common.back"));
  await waitNode((n) => n.id === "card-name", "the card that was read, from the account", 10_000);
  await press(say("common.next"));
  await waitText(BEFORE, "the account before the PIN, from the card", 10_000);
  await press(say("common.next"));
  await atSign("用自然人憑證簽署 again");
  await check(server.taps === before, "上一步 twice and back: the card was not read again");
}

/** The confirmation, as the card has signed and nothing is sent. Returns how the card's short ID begins. */
async function confirmScreen(p: Proof, at: string): Promise<string> {
  const empty = p.does === "withdraw";
  await waitText(say(empty ? "app_sign.confirm_title_withdraw" : "app_sign.confirm_title"), "the confirmation", 120_000);
  await shot(`confirm-${p.name}`);
  if (p.thorough) await designShot("card-proof-app-5-confirm-phone.png");
  const s = await wholeScreen();
  await toTop();
  const account = `@${p.account}`;
  const cannotDelete = say("app_sign.cannot_delete");
  const does = {
    get: [],
    update: [],
    switch: [say("confirm.linked", { previous: `@${p.current}`, account }) + say("confirm.uses_switch", { switches_left: 4 })],
    withdraw: [say("app_sign.withdraw_search", { account })],
  }[p.does];
  const points = [...does, say("app_sign.private"), say(empty ? "app_sign.withdraw_kept" : "app_sign.kept_forever", { cannot_delete: cannotDelete })];
  const button = { get: say("app_sign.button_publish_proof"), update: say("app_sign.button_publish_proof"), switch: say("confirm.button_switch", { account }), withdraw: say("confirm.button_withdraw", { account }) }[p.does];
  await shows(s, "the confirmation", [at, say(empty ? "confirm.intro_withdraw_all" : "app_sign.confirm_intro"), say("app_sign.date"), p.date, say("confirm.short_id_label"), ...points, say(empty ? "app_sign.agree_withdraw" : "app_sign.agree_publish", { terms_of_use: say("confirm.terms_of_use"), privacy_statement: say("confirm.privacy_statement") }), button, say("common.back"), say("common.cancel")]);
  await check(points.every((t, i) => i === 0 || s.indexOf(t) > s.indexOf(points[i - 1]!)), "the confirmation: first what this one does, then what is so of every record");
  await check(await framed() === (empty ? `${say("app_sign.withdraw", { platform: THREADS })}\n${account}` : framedAs(account)), "the confirmation: the frame is what was signed");
  for (const a of [say("app_sign.date_today", { date: p.date }), say("confirm.intro"), say("confirm.listed_together"), say("confirm.withdraw_stays"), say("confirm.date"), THREADS]) await check(!s.includes(a), `the confirmation does not say "${a.slice(0, 40)}"`);
  const opening = new RegExp(`^${say("confirm.short_id", { short_id: "([0-9A-Z]{10})" })}$`);
  const shortId = s.map((t) => opening.exec(t)?.[1]).find((x) => x !== undefined) ?? "";
  await check(shortId !== "", `the confirmation shows how the card's short ID begins: ${shortId}`);
  if (p.thorough) {
    for (const [link, path] of [[0, "terms"], [1, "privacy"]] as const) {
      await emulator.tap(await agreementLink(link));
      await sleep(2_000);
      await check((await onTop()).includes(`dat=http://${SITE}/${path}`), `the confirmation opens the site's /${path} in the browser`);
      await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
      await waitText(say("app_sign.confirm_title"), "the confirmation again, from the browser", 10_000);
    }
  }
  return shortId;
}

/** UI Automator exposes the sentence as one node. Find the two underlines in the first confirmation's single line. */
async function agreementLink(index: number): Promise<{ x: number; y: number }> {
  const line = await find((n) => n.id === "agreement", "the agreement sentence");
  const pixels = await emulator.pixels();
  for (let y = line.top; y < line.bottom; y++) {
    const runs: number[] = [];
    let start = line.left;
    for (let x = line.left; x <= line.right; x++) {
      const [r, g, b] = x < line.right ? pixels.at(x, y) : [0, 0, 0];
      if (r > 160 && g < 100 && b > g + 25) continue;
      if (x - start > 20) runs.push(Math.floor((start + x) / 2));
      start = x + 1;
    }
    if (runs.length === 2) return { x: runs[index]!, y: y - 2 };
  }
  throw new Error("the agreement sentence has two underlined links");
}

/** 上一步 of the confirmation, and the list the card signed chosen again there: the confirmation, and the card is not held to the phone again. Returns the confirmation's step. */
async function backAndAgain(p: Proof, at: string): Promise<string> {
  const before = server.taps;
  await press(say("common.back"));
  if (p.does === "get") {
    // The card has no account: its field, with what was typed before the PIN.
    await waitText(say("accounts.none_yet"), "the accounts as the card has them, from the confirmation", 10_000);
    const s = await wholeScreen();
    await shows(s, "the accounts as the card has them, from the confirmation,", [BEFORE, say("accounts.none_yet"), say("accounts.fill_one_single", { platform: THREADS }), say("common.next"), say("common.cancel")]);
    for (const a of [say("accounts.row_unused"), say("accounts.nothing_now"), say("app_accounts.tap_again")]) await check(!s.includes(a), `the accounts as the card has them, from the confirmation, do not say "${a.slice(0, 40)}"`);
    await check((await field("account-threads")).text === p.account, `the confirmation: 上一步 goes back to the accounts with "${p.account}" in the field`);
    await press(say("common.next"));
  } else if (p.does === "switch") {
    // The card's account, the field of 改成別的帳號 with what was typed before the PIN, and what the change does and uses up.
    const inline = say("accounts.declared_inline", { account: `@${p.current}` });
    await waitText(inline, "the accounts as the card has them, from the confirmation", 10_000);
    {
      await shot(`accounts-${p.name}-field`);
      const s = await wholeScreen();
      await shows(s, "the accounts, from the confirmation of another account,", [step(1, 4), say("accounts.title_single", { platform: THREADS }), inline, THREADS, "@", say("app_accounts.preview"), say("accounts.switch_effect", { account: `@${p.current}` }) + say("accounts.switch_limit", { switches_left: 4 }), say("accounts.preview_note_single_counted", { platform: THREADS }), say("common.next"), say("common.back"), say("common.cancel")]);
      await check(!s.includes(say("accounts.refresh")) && !s.includes(say("accounts.declared_now")) && !s.includes(say("app_accounts.tap_again")), "the accounts, from the confirmation of another account: no 更新島民證明, and no tap again for the list the card signed");
      await check((await field("account-threads")).text === p.account, `the confirmation: 上一步 goes back to the accounts with "${p.account}" in the field`);
    }
    // 上一步 there: what the card has, with the three choices; then 改成別的帳號, its field empty.
    await press(say("common.back"));
    await waitText(say("accounts.refresh"), "the three choices, after 上一步", 10_000);
    await shows(await wholeScreen(), "the three choices,", [say("accounts.last_proof_today"), say("accounts.switch"), say("accounts.withdraw", { account: `@${p.current}` }), say("app_accounts.tap_again")]);
    await press(say("accounts.switch"));
    await waitText(inline, "the accounts after 改成別的帳號", 10_000);
    await check((await field("account-threads")).text === "", "the accounts after 改成別的帳號: the field is empty");
    // An empty field goes nowhere: withdrawing is another thing to do.
    await press(say("common.next"));
    await waitText(say("accounts.need_one"), "the accounts: the sentence for an empty field", 10_000);
    await typeAccount(p.account);
    await press(say("common.next"));
  } else {
    // What the card has, and 停用 alone. The accounts are a screen of this card proof from here on: one step more.
    await waitNode((n) => n.id === "accounts-withdraw", "the accounts as the card has them, from the confirmation", 10_000);
    await shot(`accounts-${p.name}`);
    await designShot("card-proof-app-4-withdraw-phone.png");
    const s = await wholeScreen();
    await shows(s, "the accounts, from the confirmation of a withdrawal,", [step(2, 3), say("accounts.title_single", { platform: THREADS }), say("accounts.declared_now"), `@${p.current}`, say("accounts.last_proof_today"), say("accounts.withdraw", { account: `@${p.current}` }), say("common.cancel")]);
    for (const a of [say("accounts.refresh"), say("accounts.refresh_note"), say("accounts.switch"), say("common.next"), say("common.back"), say("app_accounts.tap_again")]) await check(!s.includes(a), `the accounts, from the confirmation of a withdrawal, do not say "${a}"`);
    await emulator.tap(await field("accounts-withdraw"));
    at = step(3, 3);
  }
  const confirming = await waitScreen(say(p.does === "withdraw" ? "app_sign.confirm_title_withdraw" : "app_sign.confirm_title"), "the confirmation again");
  await check(textsOf(confirming).includes(at), `the confirmation again is "${at}"`);
  await check(server.taps === before && waitingTaps.length === 0, "the list the card signed, chosen again on the accounts: the card was not held to the phone again");
  return at;
}

/** One card proof, from the home screen to the screen after the submission, which is left on the screen. Returns the short ID the screens showed. */
export async function cardProof(p: Proof): Promise<string> {
  console.log(`\n${p.what}`);
  const tapsBefore = server.taps;
  const doneBefore = countsOfDone();
  const pagesAsked = p.does !== "withdraw";
  server.toAsk = pagesAsked ? { proof: p.name, lines: p.newImage ? [CARD_PAGE, CARD_IMAGE] : [CARD_PAGE] } : undefined;
  /** The signing's number and the confirmation's; an update has neither. */
  const [signAt, confirmAt] = { get: [SIGN, CONFIRM], switch: [step(2, 4), step(3, 4)], update: [undefined, undefined], withdraw: [step(1, 2), step(2, 2)] }[p.does];

  // The home screen
  if (p.start === undefined) await atHome("the home screen");
  if (p.thorough) await introduction();
  // The challenge the start asks for (#553) turned away: that is no stop, and the tap asks for its own first.
  const challenge = "POST /api/v1/challenges";
  if (p.turnedAway) {
    await turnedAwayAtStart();
    away(challenge, 429, "rate_limited");
  }
  const challengesAtStart = asked.get(challenge) ?? 0;
  const askedOnce = (): boolean => (asked.get(challenge) ?? 0) - challengesAtStart === 1 && (turnAway.get(challenge) ?? []).length === 0;
  await (p.start ?? startFromHome)();

  // The card, then the account.
  if (p.does === "get") {
    if (p.thorough) await firstTapRead();
    else await firstTap(p.held);
    await waitNode((n) => n.id === "card-name", "the name of the card that was read", 60_000);
    await press(say("common.next"));
  }
  if (p.does === "get" || p.does === "switch") {
    await typedBefore(p);
    await press(say("common.next"));
  }

  // What is signed, and the PIN.
  await signScreen(p, signAt);
  await check(await waitUntil(askedOnce), `the start asked for a challenge before a PIN is typed${p.turnedAway ? ", and was turned away" : ""}`);
  if (p.thorough) await pinField(p);
  await typePin();
  if (p.thorough) {
    await designShot("card-proof-app-3-pin-phone.png");
    await storeShot("phone-2-pin.png");
  }
  {
    const s = await wholeScreen();
    await check(!s.some((t) => t.includes(PIN)), "用自然人憑證簽署: the PIN typed is not on the screen");
    await check(!s.includes(say("app_pin.need_pin")) && !s.includes(say("app_pin.pin_format")), "用自然人憑證簽署: with a PIN typed, no 請輸入 PIN 碼。 and no sentence of the PIN's form");
  }
  const sign = await field("sign");
  await check(askedOnce(), "the start asked for exactly one challenge up to the signing tap");
  if (p.turnedAway) {
    // The challenge is in hand before the panel opens: the start's was turned away, and so is the one asked for now. Nothing
    // was signed, the PIN was not handed to a card and is kept; the button again asks for a challenge, then the tap.
    const handed = pinsHanded;
    away(challenge, 429, "rate_limited");
    await emulator.tap(sign);
    await waitText(say("stops.too_many"), "用自然人憑證簽署: the challenge turned away", 60_000);
    await sleep(1_000);
    const s = await wholeScreen();
    await shows(s, "the signing, the challenge turned away,", [say("app_sign.title"), say("stops.too_many"), say("progress.retry"), say("common.back")]);
    await check(!s.includes(say("stops.report")) && !s.includes(say("app_read.tap_again")) && !READ_ITEMS.some((x) => s.includes(x)), "the signing, the challenge turned away: no 回報問題, no list");
    await check(waitingTaps.length === 0 && pinsHanded === handed && (turnAway.get("POST /api/v1/challenges") ?? []).length === 0, "the signing, the challenge turned away: the app waits for no card, and no PIN was handed over");
    away("POST /api/v1/card-state", 503, "busy");
    away("POST /api/v1/records", 503, "busy");
  }

  // The tap: the card signs the scope string and the declaration code of the list decided before it.
  const [statesBefore, recordsBefore, handedBefore] = [asked.get("POST /api/v1/card-state") ?? 0, recordsSent(), pinsHanded];
  // The card's state held back in the first card proof: the screen as it is while that is asked for.
  const answerState = p.thorough ? holdAnswer("POST /api/v1/card-state") : undefined;
  const answerRecord = p.interrupted || p.turnedAway ? holdAnswer("POST /api/v1/records") : undefined;
  if (p.turnedAway) await press(say("progress.retry"));
  else await emulator.tap(sign);
  if (p.thorough) {
    await waitText(PANEL, "the panel of the signing");
    await hold(await card(6_000));
    await waitText(say("app_sign.panel_signing"), "the panel while the card signs", 20_000);
    await shot("panel-signing");
    await waitText(say("app_read.lift"), "the card signed: 可以把卡片拿開了。", 60_000);
    await check(await waitUntil(() => (asked.get("POST /api/v1/card-state") ?? 0) === statesBefore + 1, 120_000), "the signing: the card's state is asked for once the card has signed");
    await waitUntil(async () => !textsOf(await visible()).includes(say("app_sign.panel_signed")));
    await shot("step-signed");
    const s = await wholeScreen();
    await shows(s, "the signing, the card signed,", [SIGN, say("app_sign.title"), say("app_read.lift"), ...SIGN_ITEMS, say("common.done"), say("common.working")]);
    await check(!s.includes(say("common.halted")) && !s.includes(say("common.next")) && !FIRST_ITEMS.some((x) => s.includes(x)), "the signing, the card signed: the two items, none stopped, and no 下一步: it goes on by itself");
    answerState!();
  } else await hold(p.held ?? (await card()));
  if (p.turnedAway) await turnedAwayAtCardState();
  // Counted once the card has signed, which is when its state is asked for: a PIN handed over twice is seen too.
  await waitUntil(() => (asked.get("POST /api/v1/card-state") ?? 0) > statesBefore, 120_000);
  await check(pinsHanded === handedBefore + 1, "the PIN was handed to the card once");

  // The confirmation: the card has signed, nothing is sent yet. An update has none.
  let shortId = p.shortId ?? "";
  let at = confirmAt;
  if (confirmAt !== undefined) {
    shortId = await confirmScreen(p, confirmAt);
    await check((asked.get("POST /api/v1/card-state") ?? 0) === statesBefore + 1, "the confirmation: the card's state was asked once");
    await check(recordsSent() === recordsBefore && waitingTaps.length === 0, "the confirmation: no record was sent, and the app waits for no card");
    at = await backAndAgain(p, confirmAt);
    // The button: the proof and the submission, no card.
    await emulator.tap(await field("declare"));
  }
  if (p.thorough) {
    const expectation = say("app_progress.expect");
    const screen = await waitScreen(expectation, "the confirmation producing a proof", 20_000);
    const s = textsOf(screen);
    await shows(s, "the confirmation, in progress,", [at!, say("progress.title"), expectation, ...PROGRESS_ITEMS]);
    const elapsed = screen.find((node) => node.id === "proof-elapsed")?.text;
    const seconds = Number(elapsed?.match(/\d+/)?.[0]);
    await check(Number.isInteger(seconds) && elapsed === say("progress.elapsed", { seconds }), "the confirmation shows elapsed seconds");
    for (const a of [say("progress.server"), say("app_read.lift")]) await check(!s.includes(a), `the confirmation, in progress, does not say "${a}"`);
    await shot("step-in-progress");
    await designShot("card-proof-app-5-progress-phone.png");
  }
  if (p.turnedAway && answerRecord) await turnedAwayAtSubmission(answerRecord);
  if (p.interrupted && answerRecord) {
    await interruptedWhilePublishing(recordsBefore);
    answerRecord();
  }
  await recorded(p, { tapsBefore, taps: p.does === "get" ? 2 : 1, handed: handedBefore + 1, recordsBefore, doneBefore });
  return shortId;
}

/**
 * An update from the card's signature to the server's answer, which is held back: what the screen says stays, whatever is done to the
 * phone. The record is public, and the phone is to keep it. The app waits 30 seconds for the answer: few screens are read.
 */
async function interruptedWhilePublishing(recordsBefore: number): Promise<void> {
  const back = async (): Promise<void> => void await emulator.shell("input keyevent KEYCODE_BACK");
  const goesOn = async (what: string): Promise<void> => {
    await sleep(1_000);
    const now = await visible();
    const s = textsOf(now);
    await check(
      s.includes(say("app_progress.keep_open")) && !s.includes(say("app_progress.expect")) &&
        !now.some((n) => n.id === "pin") && !s.includes(say("common.cancel")) && !s.includes(say("common.back")),
      `an update being published, ${what}: it goes on, nothing to press (${JSON.stringify(s).slice(0, 160)})`,
    );
  };
  const gestures = "com.android.internal.systemui.navbar.gestural";
  const swipes = (await emulator.shell("cmd overlay list")).includes(gestures);
  if (swipes) await emulator.shell(`cmd overlay enable ${gestures}`);
  // While the phone computes: no screen is read, which takes as long.
  for (let i = 0; i < 40 && recordsSent() === recordsBefore; i++) {
    await back();
    await sleep(500);
  }
  await check(await waitUntil(() => recordsSent() === recordsBefore + 1, 300_000), "an update, the system's back pressed all along: its record is sent");
  await back();
  if (swipes) await emulator.shell("input swipe 2 900 600 900 150");
  await back();
  await goesOn(`the system's back${swipes ? ", the gesture too" : " (this emulator has no gesture)"}`);
  await emulator.shell("settings put system accelerometer_rotation 0");
  await emulator.shell("settings put system user_rotation 1");
  await goesOn("the phone turned");
  await emulator.shell("settings put system user_rotation 0");
  await emulator.shell("input keyevent KEYCODE_APP_SWITCH");
  await sleep(2_000);
  await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await goesOn("the recent apps and back");
  if (swipes) await emulator.shell(`cmd overlay disable ${gestures}`);
}

/** Recorded: the screen after the submission, and what was asked for it. */
export async function recorded(p: Pick<Proof, "name" | "does" | "turnedAway" | "newImage" | "account">, o: { tapsBefore: number; taps: number; handed: number; recordsBefore: number; doneBefore: number }): Promise<void> {
  if (p.does === "get") await waitNode((n) => n.id === "faces-use", "選一張卡面", 300_000);
  else if (p.does === "switch") await waitNode((n) => n.id === "hang-copy", "放到 Threads 個人檔案", 300_000);
  else if (p.does === "update") await waitNode((n) => n.id === "home-finished", "the home screen, right after an update", 300_000);
  else {
    if (server.redactedWithdrawal) {
      await waitText(say("done.recorded"), "what was recorded for the redacted withdrawal", 300_000);
      const words = await wholeScreen();
      await check(words.includes(say("kinds.withdraw")) && !words.some(word => word.includes("ab".repeat(32))), "the recorded withdrawal tells its kind and keeps the commitment off screen");
      await toTop();
      await shot("redacted-withdrawal");
      await press(say("common.next"));
    }
    await waitText(HOME_GET, "the introduction after withdrawal", 300_000);
  }
  if (p.turnedAway) {
    await check(!textsOf(await visible()).includes(say("progress.submit_detail")), "a successful retry hides the submission detail");
  }
  await check(server.taps - o.tapsBefore === o.taps, `the card was held to the phone ${o.taps} times (${server.taps - o.tapsBefore})`);
  await check(waitingTaps.length === 0 && pinsHanded === o.handed, "after the card signed, it was not asked for, nor handed a PIN");
  await check(recordsSent() - o.recordsBefore === (p.turnedAway ? 3 : 1), `the record was sent ${p.turnedAway ? "three times, with one rejection and one missing answer" : "once"}`);
  // The app sends its counts one after the other. Let it send `done` before the next section can stop the app (#911).
  await check(await waitUntil(() => countsOfDone() === o.doneBefore + 1, 40_000), "the app sent the count of its step done");
  if (p.does === "withdraw") return;
  const a = askings.at(-1);
  const what = p.newImage ? "card-page and the card's image" : "card-page";
  await check(
    a?.proof === p.name && a.ms !== undefined,
    a?.waitedFor === undefined
      ? `after the submission (${p.name}): the app asked for ${what} without waiting for any other answer`
      : `after the submission (${p.name}): the app did not ask for ${[...a.left].join(" and ")} in ${ASKED_WITHIN / 1000} s of the submission's answer; meanwhile it had no answer to ${a.waitedFor.join(", ") || "nothing: it asked for nothing"}`,
  );
}

/** The home screen of a phone that keeps no island proof, read against the copy. */
async function introduction(): Promise<void> {
  // The introduction (design/copy/app.md, "還沒有島民證明時"): 取得我的島民證明 on the first screen, before any scrolling. The app
  // opened afresh: the sections before scrolled this home screen, which stayed.
  await emulator.shell(`am force-stop ${APP}`);
  await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await atHome("the app opened again", 20_000);
  await sleep(1_000);
  await check(textsOf(await visible()).includes(HOME_GET), "the home screen: 取得我的島民證明 is on the first screen");
  await shot("home");
  await designShot("app-home-phone.png");
  const picture = await find((n) => n.id === "home-picture", "the home screen's picture");
  await check(picture.description === app("home.picture_told"), `the home screen's picture reads as its one sentence ("${picture.description.slice(0, 20)}…")`);
  await toTop();
  const s = await wholeScreen();
  await shows(s, "the home screen", [say("common.service_name"), HOME_TITLE, app("home.lede"), HOME_GET, app("home.need"), say("before.citizens_only"), say("before.why_physical"), say("before.how_to_get"), app("home.not_official"), app("settings.faq"), app("settings.terms"), app("settings.privacy")]);
  await check(!anyStep(s) && ![say("common.back"), say("common.next"), say("before.title"), say("before.duration")].some((x) => s.includes(x)), "the home screen has no step, no 上一步, no 下一步 and nothing of the old the home screen");
  await check(!s.includes(say("before.why_physical_card")) && !s.includes(say("before.find_office")), "the home screen: the two questions are closed");
  // The two questions, opened: the second has the two ways out of the app, for someone without a card yet.
  await press(say("before.why_physical"));
  await press(say("before.how_to_get"));
  await shows(await wholeScreen(), "the home screen, the questions opened,", [say("before.why_physical_card"), say("before.why_physical_mobile"), say("before.how_to_get_counter"), say("before.find_office"), say("before.how_to_get_moica")]);
  await press(say("before.find_office"));
  await sleep(2_000);
  {
    // The phone's map app, searching for the offices; this emulator has none, so the same search on a map's site, in its browser.
    const top = await onTop();
    const office = encodeURIComponent("戶政事務所");
    await check(top.includes(`dat=geo:0,0?q=${office}`) || top.includes(`dat=https://www.google.com/maps/search/?api=1&query=${office}`), "the home screen: 找附近的戶政事務所 opens a map's search for 戶政事務所 outside the app");
    await check(!new RegExp(`mResumedActivity.*${APP.replaceAll(".", "\\.")}/`).test(top), "the home screen: the map's search is on top, not the app");
  }
  await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await find((n) => atHomeButton(n) || n.text === say("before.find_office"), "the app again, still at the home screen");
}
