// The steps of a card proof and the home screen, for the card proof flow (../card-proof.ts): where the app is, the card held to the phone, the PIN typed.
import { type Node, sleep } from "../emulator.ts";
import { PIN, card } from "./backend.ts";
import { app, say } from "./copy.ts";
import { check, clock, emulator } from "./run.ts";
import { field, find, hideKeyboard, press, textsOf, visible, waitNode, waitText } from "./screen.ts";
import { asked, hold, server } from "./server.ts";

/**
 * "第 2 步，共 6 步": each way's own length (design/copy/card-proof.md, "app 的來意和步數"; #1014). An update is one screen, and says no step.
 */
export const step = (n: number, steps = 6): string => say("common.step", { step: n, steps });
/** A first island proof: 感應卡片, the account, 用自然人憑證簽署, 確認公開 (then 選一張卡面 and 放到 Threads 個人檔案). */
export const [CARD_STEP, BEFORE, SIGN, CONFIRM] = [step(1), step(2), step(3), step(4)];
/** The accounts as the card has them, shown to an update of a card without an account: from here on it has steps, and goes on as a first island proof. */
export const UPDATE_ACCOUNTS = step(2, 5);
/** A screen out of the count says no step at all. */
export const anyStep = (screen: string[]): boolean => screen.some((t) => /^第 \d+ 步，共 \d+ 步$/.test(t));
export const THREADS = "Threads";
/**
 * The home screen (design/copy/app.md, "主畫面"): its button for a card proof is 取得我的島民證明 without an
 * island proof kept, and the row 更新島民證明 with one.
 */
export const HOME_GET = app("home.get");
export const HOME_UPDATE = app("home.update");
export const atHomeText = (t: string): boolean => t === HOME_GET || t === HOME_UPDATE;
export const atHomeButton = (n: Node): boolean => atHomeText(n.text);
/** Waits for the home screen. The introduction read past its button, which is near its top, is scrolled back to it. */
export async function atHome(what: string, ms = 60_000): Promise<Node> {
  const until = clock() + ms;
  let last: Node[] = [];
  while (clock() < until) {
    last = await visible();
    const found = last.find(atHomeButton);
    if (found) return found;
    if (last.some((n) => n.text === say("before.why_physical") || n.text === say("before.how_to_get"))) await emulator.scrollUp();
    await sleep(300);
  }
  throw new Error(`${what}: the screen never showed the home screen. It shows: ${JSON.stringify(textsOf(last))}`);
}
/**
 * Right after a card proof, the home screen says over its card that it is done, and over 分享到 Threads to share it
 * (design/copy/app.md, "有島民證明時"; #1003). `title` undefined: at any other time it says neither.
 */
export async function homeSaysDone(title: string | undefined, what: string): Promise<void> {
  if (title !== undefined) await waitNode((n) => n.id === "home-finished", `the home screen's headline, ${what}`, 20_000);
  // The card at rest, after its 640 ms. The screen has just come up, at its top: scrolling there would pull it down to refresh.
  await sleep(1_000);
  const now = await visible();
  const said = now.find((n) => n.id === "home-finished");
  const share = now.find((n) => n.id === "home-finished-share");
  if (title === undefined) {
    await check(said === undefined && share === undefined, `${what}: the home screen does not say that a card proof was done`);
    return;
  }
  const card = now.find((n) => n.id === "home-card");
  await check(said?.text === title && card !== undefined && said.bottom <= card.top, `${what}: ${title}, above the card (${said?.text})`);
  await check(share?.text === app("home.finished_share") && card !== undefined && share.top >= card.bottom, `${what}: under the card, ${app("home.finished_share")}`);
}
/** Begins a card proof from the home screen. */
export const startFromHome = async (): Promise<void> => await emulator.tap(await find(atHomeButton, "the home screen's button for a card proof"));
/** The introduction's headline, in its two lines. */
export const HOME_TITLE = `${app("home.title_1")}\n${app("home.title_2")}`;
/** Where the home screen's first part is, its headline or its card: what stands above it is above everything of it. */
export const homeTop = (nodes: Node[]): number => nodes.find((n) => n.id === "home-title" || n.id === "home-card")?.top ?? Number.NaN;
/** What the first tap of a first island proof does, without a PIN; what signing does after it; and both, for a card that was not read before. */
export const FIRST_ITEMS = [say("read.certificate"), say("read.check"), say("read.crl")];
export const STATE_ITEM = say("app_read.state_single", { platform: THREADS });
export const SIGN_ITEMS = [say("app_sign.item_sign"), STATE_ITEM];
export const READ_ITEMS = [...FIRST_ITEMS, STATE_ITEM];
/** The confirmation in progress: the proof and the submission; the card signed before it (design/copy/card-proof.md, "確認和進行中"). */
export const PROGRESS_ITEMS = [say("app_progress.compute", { seconds: 10 }), say("progress.submit")];

export const PANEL = say("app_panel.android_wait");
/** A tap: the card is held to the phone as soon as the app waits for it. */
export const tap = async (): Promise<void> => hold(await card());

/** The button of 用自然人憑證簽署, by its name: its words are the card proof's. */
export const signButton = (n: Node): boolean => n.id === "sign";
export const atSign = async (what: string, ms = 20_000): Promise<Node> => waitNode(signButton, what, ms);
export const pressSign = async (): Promise<void> => await emulator.tap(await field("sign"));
/** The frame of what is signed or made public: one element to a screen reader, its sentence and the account. */
export const framed = async (): Promise<string> => (await field("framed-sentence")).description;
export const framedAs = (account: string): string => `${say("app_sign.sentence", { platform: THREADS })}\n${account}`;

/** 開始感應 of 感應卡片, and a card: read without a PIN. */
export async function firstTap(held?: string): Promise<void> {
  await waitNode((n) => n.id === "card-start", "開始感應");
  await emulator.tap(await field("card-start"));
  await waitText(PANEL, "the panel of the first tap");
  await hold(held ?? (await card()));
}

/** From the card that was read to the signing: the account typed into its field. */
export async function accountToSign(account = "alice"): Promise<void> {
  await waitNode((n) => n.id === "card-name", "the name of the card that was read", 60_000);
  await press(say("common.next"));
  await waitText(BEFORE, "the account before the PIN");
  if ((await field("account-threads")).text !== account) {
    await emulator.tap(await field("account-threads"));
    await emulator.type(account);
    await hideKeyboard();
  }
  // In the background: `input tap` ends once the app has handled the tap, and the app asks this process whether NFC is on as it does
  // (FakeCard.nfcOn), which cannot answer while it waits for the command.
  const next = await find((n) => n.text === say("common.next"), "the button 下一步");
  await emulator.shell(`input tap ${next.x} ${next.y} > /dev/null 2>&1 &`);
  if (server.phoneNfcOn) return void (await atSign("用自然人憑證簽署"));
  // Nor while it reads the screen: the app takes NFC to be on when it has no answer in 2 seconds.
  await sleep(4_000);
  await waitText(say("app_pin.nfc_off"), "用自然人憑證簽署, NFC turned off", 20_000);
}

/** From 取得我的島民證明 to the signing: the card read, the account typed. */
export async function getToSign(account = "alice"): Promise<void> {
  await startFromHome();
  await firstTap();
  await accountToSign(account);
}

/** Types a PIN into its field, which is empty. */
export async function typePin(pin = PIN): Promise<void> {
  await emulator.tap(await field("pin"));
  await emulator.type(pin);
  await hideKeyboard();
}

/** The PIN typed and the tap made: the card signs both. */
export async function pinAndTap(held?: string): Promise<void> {
  await atSign("用自然人憑證簽署");
  await emulator.tap(await field("pin"));
  // On a busy emulator the signing screen can be visible before its PIN input takes focus.
  await waitNode((n) => n.id === "pin" && n.focused, "the PIN field has focus");
  await emulator.type(PIN);
  await waitNode((n) => n.id === "pin" && n.text.length === PIN.length, "the masked PIN is in the field");
  await hideKeyboard();
  // A display notice can push the signing button below the visible screen.
  if (!(await field("sign")).enabled) await waitNode((n) => signButton(n) && n.enabled, "signing is ready");
  await pressSign();
  await hold(held ?? (await card()));
}

/** How many records the app has sent. */
export const recordsSent = (): number => asked.get("POST /api/v1/records") ?? 0;
