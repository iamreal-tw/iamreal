// The section homeWithProof of the card proof flow (../parts.ts; ../card-proof.ts runs it).
import { sleep } from "../emulator.ts";
import { PIN, backend, toBackend, today } from "../tools/backend.ts";
import { app, cardTold, say, weeksAfter } from "../tools/copy.ts";
import { OPEN, backHome, wholeHang } from "../tools/hang.ts";
import { island } from "../tools/island.ts";
import { KEPT_IMAGE, KEPT_NAMES, KEPT_PREFS, REMINDER_FILE, cardRequests, keptFiles, startAgain } from "../tools/kept.ts";
import { onTop } from "../tools/phone.ts";
import { APP, DEVICE_PORT, NAME, SITE, check, emulator, waitUntil } from "../tools/run.ts";
import { find, press, shot, shows, textsOf, toTop, visible, waitNode, waitScreen, waitText, wholeScreen } from "../tools/screen.ts";
import { designShot } from "../tools/screenshots.ts";
import { answered, failNext, ownerDisplayBodies, server, sentAt } from "../tools/server.ts";
import { HOME_GET, HOME_TITLE, HOME_UPDATE, THREADS, anyStep, atHome, homeSaysDone } from "../tools/steps.ts";
import { pull } from "./pull-down.ts";

/**
 * The home screen once a card proof was done on this phone (design/copy/app.md, "有島民證明時"): the card it keeps, its page
 * from it, 分享到 Threads, step 6 from it; opened again without a network, the same, asking nothing. What it
 * keeps is the island proof's public content, and nothing else.
 */
async function homeWithProof(o: { shortId: string; account: string; shared: string; port: number }): Promise<void> {
  console.log("\nthe home screen with the island proof kept");
  await atHome("the home screen, after 完成", 10_000);
  const told = cardTold(o.account);
  {
    await shot("home-kept");
    await designShot("app-home-kept-phone.png");
    const card = await find((n) => n.id === "home-card", "the card of the home screen");
    await check(told.test(card.description), `the home screen's card reads as the card's sentence, its ordinal and its day: ${card.description}`);
    const s = await wholeScreen();
    await shows(s, "the home screen with an island proof,", [app("home.checked_today"), app("home.share"), HOME_UPDATE, app("home.hang"), app("home.remind"), weeksAfter(today, 12)]);
    await check(!anyStep(s) && ![HOME_TITLE, HOME_GET].some((x) => s.includes(x)), "the home screen with an island proof: no introduction, no step");
  }

  // What the phone keeps: the public content, outside the backups (BackupTest), and the image only as the server drew it.
  {
    const files = await keptFiles();
    const image = answered.get("POST /api/v1/card-image") === 200;
    await check(JSON.stringify(files) === JSON.stringify(image ? [KEPT_IMAGE, KEPT_PREFS] : [KEPT_PREFS]), `the phone keeps the island proof in its file${image ? " and the card's image" : ""} only: ${JSON.stringify(files)}`);
    // Everything else the app keeps is what it kept before (the end of this test): the island proof is all that was added.
    const all = (await emulator.shell(`find /data/data/${APP} -type f`)).split("\n").map((l) => l.trim()).filter(Boolean).filter((f) => f !== REMINDER_FILE).sort();
    const allowed = [`/data/data/${APP}/shared_prefs/card_proof_device_id.xml`, `/data/data/${APP}/shared_prefs/highest_crl_number.xml`, ...files].sort();
    await check(JSON.stringify(all) === JSON.stringify(allowed), `the app's storage holds what it held before and the island proof, and nothing else: ${JSON.stringify(all)}`);
    const prefs = await emulator.shell(`cat ${KEPT_PREFS}`);
    const names = [...prefs.matchAll(/name="([^"]+)"/g)].map((m) => m[1]!);
    await check(names.every((n) => KEPT_NAMES.has(n)) && prefs.includes(`>${o.shortId}<`) && prefs.includes(`>${o.account.slice(1)}<`), `it holds the short ID, the account, the island proof's other public values and the permit to choose a face only: ${names.join(",")}`);
    await check(![PIN, NAME, ...backend.certificates.map((c) => c.slice(0, 16))].some((x) => prefs.includes(x)), "it holds no PIN, no name and nothing of the certificate");
  }

  // A reused WebView activity can still show its previous intent while loading the new page.
  const page = `GET /p/${o.shortId}`;
  const card = await find((n) => n.id === "home-card", "the card of the home screen");
  const previousAnswer = sentAt.get(page) ?? 0;
  await emulator.tap(card);
  await check(await waitUntil(async () => {
    const foreground = (await onTop()).split("\n").find((line) => /mResumedActivity:\s+ActivityRecord\{/.test(line));
    return (sentAt.get(page) ?? 0) > previousAnswer && answered.get(page) === 200 && foreground?.includes(APP) === false;
  }), "the home screen: the card opens its page in the browser");
  await backHome();

  // 分享到 Threads: Threads's composer (its web intent, outside the app: the emulator has no Threads) with the sentence and, on the line
  // under it, the card's address with its preview's version; no count (spec/counts.md).
  await press(app("home.share"));
  await sleep(2_000);
  await check((await onTop()).includes(`dat=https://www.threads.com/intent/post?text=${encodeURIComponent(o.shared)}`), "the home screen: 分享到 Threads opens Threads's composer with the text filled in");
  await backHome();

  // The share symbol beside it: the system's share sheet, with the same text (Android 10 shows the text it is given at its top).
  await emulator.tap(await find((n) => n.description === say("app_done.share_other"), "the share symbol"));
  const sheet = await waitScreen(o.shared, "the share sheet with the sentence and the card's address", 20_000);
  await check(/act=android\.intent\.action\.CHOOSER/.test(await emulator.shell("dumpsys activity activities")), "the home screen: the share symbol opens the system's share sheet");
  await check(sheet.some((n) => n.text === o.shared) && textsOf(sheet).filter((t) => t.includes(SITE)).length === 1, "the home screen: what is shared is the sentence with the card's ordinal and its Threads account, and the card's address with its preview's version");
  await emulator.shell("input keyevent KEYCODE_BACK");
  await backHome();

  // 放到 Threads 個人檔案上: step 6 for the account kept, out of the count; 完成 leads back here.
  {
    await press(app("home.hang"));
    await waitText(OPEN, "step 6 from the home screen", 10_000);
    const s = await wholeScreen();
    await shows(s, "step 6 from the home screen,", wholeHang(o.account));
    await check(!anyStep(s) && ![say("common.next"), say("common.back"), app("settings.open")].some((x) => s.includes(x)), "step 6 from the home screen: no step, no 下一步, 上一步 or 設定");
    await press(say("common.done"));
    await atHome("the home screen, after 完成", 10_000);
  }
  await emulator.shell("input keyevent KEYCODE_BACK");
  await sleep(1_500);
  await check(!new RegExp(`mResumedActivity.*${APP.replaceAll(".", "\\.")}/`).test(await onTop()), "the home screen: the system's back leaves the app");

  // Opened again, with no network at all: the card, and nothing asked that carries the short ID.
  const before = cardRequests();
  await emulator.adb("reverse", "--remove", `tcp:${DEVICE_PORT}`);
  try {
    await emulator.shell(`am force-stop ${APP}`);
    await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
    await atHome("the app opened again without a network", 20_000);
    await check(told.test((await find((n) => n.id === "home-card", "the card, offline")).description), "the app opened again without a network shows the island proof kept");
    await homeSaysDone(undefined, "the app opened again");
    await sleep(2_000);
  } finally {
    await emulator.adb("reverse", `tcp:${DEVICE_PORT}`, `tcp:${o.port}`);
  }
  await emulator.shell(`am force-stop ${APP}`);
  await emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await atHome("the app opened again", 20_000);
  await sleep(2_000);
  await check(cardRequests() === before, `opening the app asks nothing of the card: ${cardRequests() - before} requests`);
}

/** The card's page at the Worker, and the home screen with the island proof, which shares its address. */
export async function homeAndPage(): Promise<void> {
  const { shortId, account } = island;
  const page = await toBackend("GET", `/p/${shortId}`);
  const html = page.text;
  await check(page.status === 200 && html.includes(account), `the Worker's page of the card, /p/${shortId}, lists ${account}`);
  // The card's ordinal as its page writes it, on the card (第 N 張): design/copy/proof-page.md section 1.
  const ordinal = /<p class="card-ordinal">第 ([0-9,]+) 張<\/p>/.exec(html)?.[1] ?? "";
  await check(ordinal !== "", `the card's page writes its ordinal, 第 ${ordinal} 張`);
  // The address shared carries the version of the card page's preview, as the answer gave it: the page's own.
  const version = new RegExp(`<meta property="og:image" content="[^"]*/${shortId}/card\\.png\\?v=([0-9a-f]+)">`).exec(html)?.[1];
  await check(version !== undefined, "the card's page has an image of its own, whose version the link shared carries");
  // The sentence names the account the card declares on Threads, as the card writes it.
  const text = `${say("done.share_text", { ordinal, platform: THREADS, account })}\nhttp://${SITE}/p/${shortId}?v=${version}`;
  await homeWithProof({ shortId, account, shared: text, port: server.port });
  await displayNotices();
  server.cardDisplayRedacted = true;
  try {
    await toTop();
    await pull();
    await waitText(say("display_stop.redacted"), "the redacted proof is kept", 20_000);
    await check(!(await wholeScreen()).includes("@alice"), "the redacted card has no old name");
    await find(n => n.text === say("display_stop.redacted"), "the public redaction notice");
    await shot("account-redacted");
  } finally {
    server.cardDisplayRedacted = false;
  }
  await toTop();
  await pull();
  await waitText(app("home.share"), "the restored proof can be shared", 20_000);
}

async function displayNotices(): Promise<void> {
  const failure = { status: 503, code: "busy", requestId: "5d0b7e3a9c2f4e61" };
  const owner = say("display_stop.owner_hidden");
  server.cardDisplayBlocked = true;
  try {
    failNext.set("POST /api/v1/card-page", failure);
    await pull();
    await waitText(say("display_stop.after_unavailable"), "the retained proof's display status was unavailable", 20_000);
    await emulator.tap(await waitNode((n) => n.id === "kept-display-retry", "retry display status"));
    await waitText(owner, "the owner has stopped display of the retained proof", 20_000);
    await waitText(say("display_stop.replacement_card"), "the shared replacement-card instructions");
    await shot("owner-display-stopped");
    await check(!(await wholeScreen()).includes(app("home.share")), "the hidden proof is not offered for sharing");
    await check(!(await wholeScreen()).includes(app("home.faces")), "the hidden proof has no face picker");
    const prefs = await emulator.shell(`cat ${KEPT_PREFS}`);
    await check(prefs.includes(island.shortId) && !prefs.includes("alice") && !prefs.includes("image_version") && !prefs.includes("face_code"), "only the hidden receipt remains");
    await check(!(await keptFiles()).includes(KEPT_IMAGE), "the saved picture is deleted");
    await startAgain();
    await waitText(owner, "the display stop survives restart");
    const offline = await find((n) => n.id === "home-card", "the stopped card, offline");
    await check(offline.description === owner && !(await wholeScreen()).some((line) => line.includes("alice")), "no account in the offline card or its description");
    failNext.set("POST /api/v1/card-page", failure);
    await pull();
    await check(await waitUntil(() => !failNext.has("POST /api/v1/card-page")), "the offline refresh reached the server");
    await check((await wholeScreen()).includes(owner) && !(await keptFiles()).includes(KEPT_IMAGE), "a failed refresh keeps the owner notice and no card image");
    server.cardDisplayBlocked = false;
    await pull();
    await waitText(app("home.share"), "an unset account has the usual home screen again", 20_000);
    await check(!(await wholeScreen()).includes(owner), "removing the setting clears the display notice");

    // A later change to the public setting is checked again before signing.
    const previously = ownerDisplayBodies.length;
    failNext.set("POST /api/v1/account-display", failure);
    server.ownerDisplayBlocked = true;
    await press(HOME_UPDATE);
    await waitText(say("display_stop.before_unavailable"), "the account lookup failed at the signing screen", 20_000);
    await check((await find((n) => n.id === "sign", "the signing button remains available")).enabled, "a lookup failure does not block signing");
    await toTop();
    await emulator.tap(await find((n) => n.id === "before-display-retry", "retry the public account lookup"));
    await waitText(say("display_stop.before_hidden"), "the shared notice before signing", 20_000);
    await waitText(say("display_stop.replacement_card"), "the replacement-card instructions before signing");
    await check(JSON.stringify(ownerDisplayBodies.slice(previously)) === '[{"account":"alice"}]', "the retry sends only the account");
    await shot("owner-display-before-signing");
    await press(say("common.cancel"));
    await atHome("the card remains after cancelling", 20_000);
  } finally {
    server.cardDisplayBlocked = false;
    server.ownerDisplayBlocked = false;
  }
}
