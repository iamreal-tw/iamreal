// Card proofs from the app's screens, on an Android emulator, with a fake
// card, against the Worker (worker/) in the local workerd. Nothing real:
// test keys, a card that is not there, a fake MOICA.
//
// The Worker, the keys, the card and the CRLs are web/test/app-backend.ts's,
// which both apps' tests share. It runs this file as its command, and when
// this file ends well has Go's iamreal-verify re-verify the proof log these
// card proofs wrote, record by record.
//
// The flow is in parts (#1034): parts.ts, next to this file, says which
// section below is in which, and one run of this file is one part, with a
// card and a phone that have nothing as it begins. flow.ts runs a part, or
// all of them one after the other:
//
//   cd ../web && IAMREAL_BB=<bb 6.0.0> node --experimental-strip-types ../android/test/flow.ts [<part>]
//
// Needs: an emulator that is running (android/README.md, "模擬器"; ANDROID_SERIAL
// names it when several are), and ANDROID_HOME and JAVA_HOME as for the
// build. This file reads what app-backend.ts wrote
// (web/test-output/app/backend.json) and talks HTTP; it uses no code of web/
// or worker/. A phone on a cable is never given a command: every adb command
// names the emulator (emulator.ts).
//
// 1. Reads backend.json: where the back end listens, the issuer keys, the
//    card (its certificates, its key, its PIN).
// 2. Puts a small server between the app and that back end. It hands every
//    request on as it is, and notes what each called itself (User-Agent).
//    Four paths are the test's own, for the fake build of the app:
//    /__test/issuers (the issuer keys), /__test/tap (which card is held to
//    the phone, src/fake/), /__test/pin (a card was handed a PIN) and
//    /__test/phone (whether the phone has NFC). For the minimum app version
//    it can also change the `min_app` of the back end's config on its way
//    to the app, or leave the config unanswered.
// 3. Builds the app's build type `fake` (the fake card, the library of the
//    tests, this server as its site), installs it on the emulator, turns
//    the emulator's network off and forwards its port 18169 to the server
//    (`adb reverse`): the app reaches this server and nothing else.
// 4. Goes through the card proof the way a cardholder does (taps and typing,
//    the screen read with uiautomator), seven records in all the parts
//    together (#1014, #1015, #1017), and one more in each part that begins
//    with an island proof (ownProof). Each way has its own number of steps: a first island proof (six
//    screens and two taps: the card is read without a PIN, then the account,
//    用自然人憑證簽署 with the PIN, the confirmation, 選一張卡面, 放到 Threads),
//    更新島民證明 of the home screen (one screen, published as the card signs,
//    then the home screen with the card) and one to change the card's face
//    (換一張卡面), during whose submission the system's back, a turn of the
//    phone and the app left change nothing; the next day, after 忘記, the card
//    on a phone that keeps none (another account typed: the three choices,
//    更新島民證明 there and another tap for the list the card had not signed),
//    another account (改成別的帳號 of the settings, four screens), a new card
//    (我換了新的自然人憑證) and its withdrawal (停用 @bob of the settings, two,
//    then the introduction with what was done above it). Between them, without a
//    record: an update left before it was sent, one signed by another card,
//    更新島民證明 at the day's limit, with a card that has no account
//    (another tap, then 取消), one whose other tap has the PIN typed again,
//    and 取得我的島民證明 typed with the account the card has; the back end's
//    clock and the emulator's are moved a day on. Every sentence it expects on
//    a screen is read from design/copy/card-proof.json. A card with another
//    certificate is held to the phone once a card has taken the PIN, and at
//    another tap: it gets none. A card the secure channel cannot be made with
//    is held there: no PIN goes, the PIN typed is dropped, and the tap is not
//    offered again. At the end the app's storage holds nothing of a card proof
//    but the card proof device ID.
// 5. The reminder (issues #297, #742): the first time back on the home
//    screen it is asked about, and not again after 不用; set from the home
//    screen (提醒我更新, then 開啟提醒 on the screen it opens), the card
//    proofs after it set it again, the settings have none of it. The
//    emulator's clock is moved to the day and the time of the reminder: the
//    notification's words, "一週後再提醒我" on it, the notification opening
//    the home screen with the reminder's sentence, and the reminder turned
//    off (關閉提醒), after which the app's storage holds only that it was
//    asked about. Every sentence is read from design/copy/app.json and
//    card-proof.json.
//
// 6. What interrupts a card proof (issues #171, #949, #1004), before any
//    record is made: a card that leaves at each part of the tap, a PIN the card
//    refuses (once ends the card proof: the home screen says whose card it is,
//    its name masked, and what the card said is left, 2, 1, no number, or that
//    this PIN locked it), a card that was locked before, the PIN on its way
//    when the card leaves (never sent again by itself), NFC turned off, the
//    app left with a PIN on the phone (the PIN is typed again), in the
//    background with the card's signatures, the 5 minutes of the confirmation
//    not pressed (the emulator's clock is moved), the app ended by the system.
//    Then the minimum app version (the sentence above the home screen before
//    its start date, the screen in place of the home screen from it on, a
//    field that cannot be read, a config that does not come), NFC turned off
//    as the PIN is to be typed, and a phone without NFC.
// 7. The maintainer stops taking card proofs, and takes them again (#394, #402;
//    app-backend.ts's PUT /__app-test/paused), before the part's first record:
//    the app opened while stopped (the home screen's sentence in place of its button);
//    stopped after the PIN was typed, so that challenges answers paused before
//    the tap (no card asked for), then records does after the
//    confirmation (stops.paused, and only 回到開頭); taken again, the first
//    card proof goes through.
// 8. Too many people (ADR-0026, #419), in the card proof again: the server
//    here answers a request as the Worker does when it turns one away
//    (429 rate_limited or 503 busy, Retry-After). The config of the home screen that
//    has no mark turned away: the home screen goes on as it was. The start
//    (config?start) turned away, busy then rate limited: the home screen stays and
//    says so above its button, and the app does not wait for a card. The start
//    answered: the card proof goes on with that config, and asks for no
//    other. Then the challenge (before the tap), the card's
//    state (after it) and the submission (after the confirmation) turned away:
//    the same request is sent again, and the card is
//    held to the phone no more than in any card proof.
// 9. The counts (spec/counts.md, #433) of the part, as the server in between saw them:
//    every count is the app's and carries nothing of a card, an account or
//    a scoped ID; each card proof that was done sent every step of the
//    table once, and how long the CRL, the tree and the proof took; the
//    interruptions above were sent as their reasons, and a card that left
//    as an action with its tap; 複製連結 after the first card proof was
//    done one count, under its attempt ID, and none once the app was left
//    with the system's back and opened again; 分享到 Threads, on the home
//    screen, none, nor the system's share sheet; every submission carried the card proof
//    device ID the counts carry.
//
// With IAMREAL_STORE_SCREENS set to a directory, the first declaration also
// leaves there the four screenshots of the app's page on Google Play (#489;
// android/README.md, "商店頁的圖片").
import { execFileSync } from "node:child_process";
import { createPrivateKey } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { type ServerResponse, createServer, request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Emulator, type Node, sleep } from "./emulator.ts";
import { type Done, OWN, PARTS, SECTIONS, type Section, type SectionName, plan } from "./parts.ts";
import { PHOTO_CAMERA, holds, jpegMarkers, jpegSize, noisePng, photo } from "./photo.ts";

const here = dirname(fileURLToPath(import.meta.url));
const android = join(here, "..");
const repo = join(android, "..");
/** The part of the flow this run is (parts.ts), and what it does. */
const PART = Number(process.argv[2]);
if (process.argv.length !== 3 || PARTS[PART - 1] === undefined) {
  console.error(`usage: card-proof.ts <part, 1 to ${PARTS.length}>, as the command of web/test/app-backend.ts: flow.ts runs it so`);
  process.exit(2);
}
const PLAN = plan(PARTS[PART - 1]!);
const SECTIONS_HERE: readonly SectionName[] = PARTS[PART - 1]!;
const out = join(android, "test-output", `part-${PART}`);
/** What is kept of this run's failures: a directory of its own, which the next run leaves there. The newest ten runs that failed stay. */
const failuresDir = join(android, "test-failures");
const thisRunsFailures = join(failuresDir, new Date().toISOString().slice(0, 19).replaceAll(":", "-"));
const APP = "tw.iamreal.app.dev.fake";
/** The build number of the development build and of the fake build (app/build.gradle.kts, buildNumbers). */
const DEV_BUILD = "2000000";
/** The port of the emulator the fake build asks (src/fake/…/Target.kt). */
const DEVICE_PORT = 18169;
const SITE = `127.0.0.1:${DEVICE_PORT}`;
const NAME = "測試用戶";
/** The name as the app writes it, only after a PIN the card refused. */
const NAME_MASKED = "測○○戶";
const C = JSON.parse(readFileSync(join(repo, "design", "copy", "card-proof.json"), "utf8")) as Record<string, Record<string, string>>;
const say = (key: string, values: Record<string, string | number> = {}): string => {
  const [group, item] = key.split(".") as [string, string];
  let s = C[group]?.[item];
  if (s === undefined) throw new Error(`design/copy/card-proof.json has no ${key}`);
  for (const [k, v] of Object.entries(values)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
};

/** The words only the app has (design/copy/app.json). */
const A = JSON.parse(readFileSync(join(repo, "design", "copy", "app.json"), "utf8")) as Record<string, Record<string, string>>;
const APP_COPY = A as unknown as { splash: { name: string; site: string } };
const app = (key: string, values: Record<string, string | number> = {}): string => {
  const [group, item] = key.split(".") as [string, string];
  let s = A[group]?.[item];
  if (s === undefined) throw new Error(`design/copy/app.json has no ${key}`);
  for (const [k, v] of Object.entries(values)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
};

/**
 * What a screen reader is told of the card of `account` (done.card_told, #923): the sentence, the card's ordinal and the day
 * it was signed, whichever those two are.
 */
const cardTold = (account: string): RegExp => {
  const sentence = say("done.card_told", { platform: "Threads", account, ordinal: "\u0000", date: "\u0001" });
  const escaped = sentence.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${escaped.replace("\u0000", "[0-9,]+").replace("\u0001", "[0-9]{4}-[0-9]{2}-[0-9]{2}")}$`);
};

/** The day `weeks` weeks after `date` (YYYY-MM-DD). */
const weeksAfter = (date: string, weeks: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + weeks * 7 * 86_400_000).toISOString().slice(0, 10);
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
/** A day as the app writes it (design/copy/app.md, "日子和時刻"): 2027-02-08（星期一）. */
const dayText = (date: string): string => app("when.day", { date, weekday: app(`when.${WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]}`) });
/** The reminder's time unless another is chosen. */
const NINE = `${app("when.evening")} 9:00`;

let failures = 0;
const check = (ok: boolean, what: string): boolean => {
  console.log(`${ok ? "ok    " : "FAIL  "} ${what}`);
  if (!ok && ++failures <= 5) saveFailure();
  return ok;
};

const sdk = process.env.ANDROID_HOME;
if (sdk === undefined) throw new Error("ANDROID_HOME is not set");
const emulator = Emulator.find(join(sdk, "platform-tools", "adb"));
console.log(`the emulator is ${emulator.serial}`);

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// 1. The back end and the card, as app-backend.ts wrote them -----------------------

interface Backend {
  origin: string;
  now: string;
  issuers: { issuer: string; modulus: string }[];
  certificates: string[];
  signing: number;
  private_key: string;
  pin: string;
  /** Another card of the same PIN; `expired`: the certificates it had before, past their days. */
  second: { certificates: string[]; expired: string[]; private_key: string };
}
const backendFile = join(repo, "web", "test-output", "app", "backend.json");
let backend: Backend;
try {
  backend = JSON.parse(readFileSync(backendFile, "utf8")) as Backend;
} catch {
  throw new Error(`${backendFile} is not there: this file is run by web/test/app-backend.ts (see the top of this file)`);
}
const PIN = backend.pin;
/** The card's key as Java reads it (PKCS #8). */
const asPkcs8 = (pkcs1: string): string => createPrivateKey({ key: Buffer.from(pkcs1, "base64"), format: "der", type: "pkcs1" }).export({ format: "der", type: "pkcs8" }).toString("base64");
const key = asPkcs8(backend.private_key);
/** The card as the fake build takes it (src/fake/…/FakeCard.kt). `pauseMs`: how long it takes over each thing, so that the panel can be read. */
const card = async (pauseMs = 0): Promise<string> => JSON.stringify({ certificates: backend.certificates, key, pin: PIN, pause_ms: pauseMs });
/**
 * A card that is not the one read: where the app looks for the signing certificate, it has another one
 * (the same two certificates, in the other order). Same key, same PIN: only the comparison keeps the PIN from it.
 */
const otherCard = JSON.stringify({ certificates: [...backend.certificates].reverse(), key, pin: PIN, pause_ms: 0 });
/** Another card altogether, with an island proof of its own or none; and the same one, expired. */
const secondCard = JSON.stringify({ certificates: backend.second.certificates, key: asPkcs8(backend.second.private_key), pin: PIN, pause_ms: 0 });
const expiredCard = JSON.stringify({ certificates: backend.second.expired, key: asPkcs8(backend.second.private_key), pin: PIN, pause_ms: 0 });
/** The card that was read, but the secure channel cannot be made with it: it stops before any PIN goes (card/GpkiCard.kt makes the channel while it reads). */
const cardWithoutChannel = JSON.stringify({ certificates: backend.certificates, key, pin: PIN, pause_ms: 0, no_channel: true });

/** The card that was read, leaving the phone at `where` (src/fake/…/FakeCard.kt): while it is read, while the PIN is on its way, or after it took the PIN. */
const leaving = (where: "reading" | "pin" | "signing"): string => JSON.stringify({ certificates: backend.certificates, key, pin: PIN, pause_ms: 0, leaves: where });
/** In place of a card: the phone's NFC is turned off, or the phone has none. */
const nfc = (what: "off" | "none"): string => JSON.stringify({ nfc: what });
/** A PIN the card does not take, as long as the card's. */
const WRONG_PIN = /^0+$/.test(PIN) ? "1".repeat(PIN.length) : "0".repeat(PIN.length);

/** The date in Taiwan `days` after the day the back end's clock starts on. */
const dayAfter = (days: number): string => new Date(Date.parse(backend.now) + 8 * 3600_000 + days * 86_400_000).toISOString().slice(0, 10);
const today = dayAfter(0);
const tomorrow = dayAfter(1);
/**
 * A request of the test's own to the back end (app-backend.ts), on a connection of its own. Not fetch: the test holds its
 * event loop in adb for seconds at a time, and fetch then takes a pooled connection the back end has already closed
 * ("other side closed", Node 25).
 */
function toBackend(method: string, path: string, body?: string): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(`${backend.origin}${path}`, { method, agent: false }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") }));
      res.on("error", reject);
    });
    req.on("error", reject);
    req.end(body);
  });
}

/** From now on the back end's clock and the emulator's show `time`. */
async function setClocks(time: Date): Promise<void> {
  const res = await toBackend("PUT", "/__app-test/clock", time.toISOString());
  if (res.status !== 204) throw new Error(`setting the back end's clock: HTTP ${res.status}`);
  emulator.shell(`date @${Math.floor(time.getTime() / 1000)}`);
}

// 2. The server between the app and the back end -----------------------------------

/** The taps the app is waiting for, and the cards the test holds out. */
const waitingTaps: ServerResponse[] = [];
let taps = 0;
/** How many configs without the mark were asked for before the start that goes through (turnedAwayAtStart). */
let configsBeforeStart = 0;
/** How many times a card was handed a PIN (src/fake/…/FakeCard.kt tells). */
let pinsHanded = 0;
/** The requests for a challenge that came (`POST /api/v1/challenges`), and whether the next one gets no answer: its connection is closed with the request read (issue #404). */
let challengesAsked = 0;
let dropNextChallenge = false;
/** Whether the phone the app is on has NFC (src/fake/…/FakeCard.kt asks once, when the app opens). */
let phoneHasNfc = true;
/** Whether its NFC is turned on (GET /__test/phone). */
let phoneNfcOn = true;
/**
 * What the app gets as the config's `min_app` in place of the back end's: a value, or "unanswered" for a config that does not
 * come. Undefined: the back end's own.
 */
let minApp: { value: unknown } | "unanswered" | undefined;
/**
 * The requests the server here turns away as too many, by `METHOD /path?query`: the next ones that come are answered as the
 * Worker answers one it turns away (docs/api/card-proof.md, "Rules for every endpoint"), not handed on. Each is taken once.
 */
const turnAway = new Map<string, { status: 429 | 503; code: "rate_limited" | "busy" }[]>();
/** How many requests came, by `METHOD /path?query`. */
const asked = new Map<string, number>();
/** The next request `line` that comes is turned away as too many. */
const away = (line: string, status: 429 | 503, code: "rate_limited" | "busy"): void => void turnAway.set(line, [...(turnAway.get(line) ?? []), { status, code }]);
/**
 * The requests the server here answers with an error of the back end's, with a request ID, by `METHOD /path?query`: the next
 * one that comes gets it, not handed on (#618: a stop with 回報問題 and its request ID). Each is taken once.
 */
const failNext = new Map<string, { status: number; code: string; requestId: string }>();
/**
 * The card's state as the back end first answered it, before any record: a card that declares nothing. [cardStateFromBefore]: the
 * next one is answered with it, so that an update meets a card with no account (the phone keeps one the card no longer has).
 */
let firstCardState: Buffer | undefined;
let cardStateFromBefore = false;
/** The answers the test holds back, by the request's line, until it lets them go. */
const heldAnswers = new Map<string, Promise<void>>();
/** Holds the answers to [line] back from now on; what it returns lets them go. */
function holdAnswer(line: string): () => void {
  let go: () => void = () => {};
  heldAnswers.set(line, new Promise((done) => (go = done)));
  return () => {
    heldAnswers.delete(line);
    go();
  };
}
/**
 * How long the server takes to answer what 你的島民證明 is made of, on an ordinary network: about what the test site took on
 * 2026-12-03 (#880). [slow]: the server here takes that long.
 */
const ANSWERS_IN: readonly (readonly [RegExp, number])[] = [
  [/^\/api\/v1\/faces$/, 900],
  [/^\/face-img\//, 230],
  [/^\/api\/v1\/card-page$/, 300],
  [/^\/api\/v1\/(card-image|face-preview)$/, 1_000],
];
let slow = false;
/**
 * From the submission's answer until the app asked for what it shows of the card ([Asking]) and, while [slow], until what 你的島民證明 is
 * made of was answered: the screen is not read meanwhile. Reading it holds up this process for seconds, the answers with it.
 */
let pictures: Promise<void> | undefined;

/**
 * What the app asks of the card as soon as a submission is answered (#880): `card-page`, and the image where the answer gave a version the
 * phone has no image of. Both at once: until it asked for all of it, the server answers nothing else, so an app that waits for another
 * answer first never gets to it, however fast or slow this machine is (#911).
 */
interface Asking {
  proof: string;
  /** The card's image is asked for too. */
  image: boolean;
  /** What has not been asked yet. */
  left: Set<string>;
  submitted: number;
  /** The requests whose answers are held back. */
  held: Set<string>;
  /** Until all of it was asked, or [ASKED_WITHIN] went by: the answers held back are sent then. */
  over: Promise<void>;
  end: () => void;
  /** How long after the submission's answer the last of it was asked; without it, what the app was waiting for. */
  ms?: number;
  waitedFor?: string[];
}
const CARD_PAGE = "POST /api/v1/card-page";
const CARD_IMAGE = "POST /api/v1/card-image";
const SUBMISSION = "POST /api/v1/records";
const ASKED_WITHIN = 15_000;
/** The card proof under way, before its submission: what the app is to ask after it. */
let toAsk: { proof: string; lines: string[] } | undefined;
/** Of each card proof that ended in 你的島民證明, the last one last. */
const askings: Asking[] = [];
/** The submission is answered now. */
function submissionAnswered(): void {
  if (toAsk === undefined) return;
  let end!: () => void;
  const over = new Promise<void>((r) => (end = r));
  const asking: Asking = { proof: toAsk.proof, image: toAsk.lines.includes(CARD_IMAGE), left: new Set(toAsk.lines), submitted: Date.now(), held: new Set(), over, end };
  toAsk = undefined;
  askings.push(asking);
  const late = setTimeout(() => {
    asking.waitedFor = [...asking.held];
    noted(`not asked in ${ASKED_WITHIN} ms: ${[...asking.left].join(", ")}; held back: ${asking.waitedFor.join(", ") || "nothing"}`);
    end();
  }, ASKED_WITHIN);
  pictures = over.then(() => clearTimeout(late)).then(() => (slow ? picturesAnswered() : undefined));
}
/** The app asks for [line], as it comes in. */
function askedOfCard(line: string): void {
  const asking = askings.at(-1);
  // Past the limit, [left] stays as it was then: it is what the failure says was not asked.
  if (asking === undefined || asking.waitedFor !== undefined || !asking.left.delete(line) || asking.left.size > 0) return;
  asking.ms = Date.now() - asking.submitted;
  noted(`asked for the card ${asking.ms} ms after the submission's answer (${asking.proof})`);
  asking.end();
}
/** Holds the answer to [line] back while the app has not asked for what it is to ask. */
async function heldBack(line: string): Promise<void> {
  const asking = askings.at(-1);
  if (asking === undefined || line === SUBMISSION) return;
  asking.held.add(line);
  await asking.over;
  asking.held.delete(line);
}
/**
 * How long after the answer of a card's first submission the app may ask for the card (#880): a wait of the first time only would be there.
 * What the shortest of the whole flow may be is checked of all the parts together (parts.ts, APP_MS): what else this machine does can only
 * add to it.
 */
const FIRST_MS = 1_000;
/** What this part's card proofs asked of the card: each of them, and how long after its submission's answer. */
function askingsChecked(): void {
  console.log(`#880 Android: asked for the card after the submission's answer, in ms: ${askings.map((a) => `${a.proof} ${a.ms ?? "never"}`).join(", ") || "no card proof"}`);
  const ended = PLAN.proofs.filter((p) => p.asks !== undefined);
  const names = (of: { name: string }[]): string => of.map((p) => p.name).join(", ");
  check(askings.map((a) => a.proof).join(", ") === names(ended), `${ended.length} card proofs ended with a card to show (${askings.map((a) => a.proof).join(", ")})`);
  const withImage = askings.filter((a) => a.image).map((a) => a.proof).join(", ");
  const images = ended.filter((p) => p.asks === "page and image");
  check(withImage === names(images), `${images.length} of them asked for the card's image (${withImage})`);
}

/**
 * Every request of the app, as this process read it and as its answer was sent or its connection closed, by this machine's clock: kept with
 * a failure. A count is told by its event and its codes; nothing else of a body is here. While the screen is read this process answers
 * nothing, so a request may be here seconds after the app sent it.
 */
const requests: string[] = [];
const noted = (what: string): void => void requests.push(`${new Date().toISOString().slice(11, 23)} ${what}`);
let requestNumber = 0;
/** When each answer was sent, by `METHOD /path?query`: the last one. */
const sentAt = new Map<string, number>();
/** When each was asked, and how long the back end here took to answer, without the wait of [ANSWERS_IN]: the last one. */
const askedAt = new Map<string, number>();
const tookMs = new Map<string, number>();
/** The status of the back end's last answer, by `METHOD /path?query`. */
const answered = new Map<string, number>();
/** What the app's requests called themselves (User-Agent), each once. */
const userAgents = new Set<string>();
/** The counts the app sent (`POST /api/v1/counts`), read, in the order they came. */
const countsSent: Record<string, unknown>[] = [];
/** The keys of the body of each choice of a face (`POST /api/v1/card-face`), sorted, in the order they came. */
const faceChoices: string[][] = [];
/** How many card proofs sent their step `done`. */
const countsOfDone = (): number => countsSent.filter((c) => c.event === "step" && c.step === "done").length;
/** The `device_id` of each submission (`POST /api/v1/records`), or null for one without it. */
const submittedDeviceIds: (string | null)[] = [];
/** Holds a card to the phone: answers the tap the app is waiting with. */
const hold = async (held: string): Promise<void> => {
  for (let i = 0; i < 100 && waitingTaps.length === 0; i++) await sleep(100);
  const res = waitingTaps.shift();
  if (res === undefined) throw new Error("the app is not waiting for a card");
  taps++;
  res.writeHead(200, { "Content-Type": "application/json" }).end(held);
};

const front = createServer(async (req, res) => {
  const number = ++requestNumber;
  noted(`#${number} ${req.method} ${req.url}`);
  res.on("close", () => noted(`#${number} ${res.writableFinished ? `answered ${res.statusCode}` : "closed without its answer"}`));
  try {
    const path = (req.url ?? "/").split("?")[0]!;
    if (path === "/__test/issuers") return void res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(backend.issuers));
    if (path === "/__test/phone") return void res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ nfc: phoneHasNfc, nfc_on: phoneNfcOn }));
    if (path === "/api/v1/config" && minApp === "unanswered") return void req.socket.destroy();
    if (path === "/api/v1/challenges" && req.method === "POST") {
      challengesAsked++;
      if (dropNextChallenge) {
        // As a connection the phone kept and something on the way has closed: the request goes out, and not a byte comes back.
        dropNextChallenge = false;
        for await (const _ of req) void _;
        return void req.socket.destroy();
      }
    }
    if (path === "/__test/pin") {
      pinsHanded++;
      return void res.writeHead(200).end();
    }
    if (path === "/__test/tap") {
      waitingTaps.push(res);
      // The app gave the tap up (the panel's 取消).
      res.on("close", () => {
        const i = waitingTaps.indexOf(res);
        if (i >= 0) waitingTaps.splice(i, 1);
      });
      return;
    }
    // What the app itself asks: the API and the CRL archive.
    if (path.startsWith("/api/") || path.startsWith("/crl/")) userAgents.add(req.headers["user-agent"] ?? "");
    const line = `${req.method} ${req.url}`;
    askedAt.set(line, Date.now());
    asked.set(line, (asked.get(line) ?? 0) + 1);
    askedOfCard(line);
    const failed = failNext.get(line);
    if (failed !== undefined) {
      failNext.delete(line);
      for await (const _ of req) void _;
      return void res.writeHead(failed.status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Request-Id": failed.requestId }).end(JSON.stringify({ error: failed.code }));
    }
    const turned = turnAway.get(line)?.shift();
    if (turned !== undefined) {
      for await (const _ of req) void _;
      return void res.writeHead(turned.status, { "Content-Type": "application/json", "Cache-Control": "no-store", "Retry-After": "60" }).end(JSON.stringify({ error: turned.code }));
    }
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    if (req.method === "POST" && path === "/api/v1/card-face") {
      try {
        faceChoices.push(Object.keys(JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>).sort());
      } catch {
        faceChoices.push([]);
      }
    }
    if (req.method === "POST" && (path === "/api/v1/counts" || path === "/api/v1/records")) {
      let said: Record<string, unknown> = {};
      try {
        said = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
      } catch {
        // Not JSON: checked below as a count with nothing.
      }
      if (path === "/api/v1/counts") {
        countsSent.push(said);
        noted(`#${number} is ${[said.event, said.step, said.reason, said.action, said.tap].filter((v) => v !== undefined).join(" ")}`);
      }
      else submittedDeviceIds.push(typeof said.device_id === "string" ? said.device_id : null);
    }
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string" && !["host", "connection", "content-length"].includes(k)) headers[k] = v;
    // On a connection of its own, as toBackend; the body unencoded, so that it can be read and changed here.
    headers["accept-encoding"] = "identity";
    const sending = chunks.length > 0 ? Buffer.concat(chunks) : undefined;
    if (sending !== undefined) headers["content-length"] = String(sending.length);
    const answer = await new Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: Buffer }>((resolve, reject) => {
      const forward = httpRequest(backend.origin + (req.url ?? "/"), { method: req.method, headers, agent: false }, (r) => {
        const parts: Buffer[] = [];
        r.on("data", (c: Buffer) => parts.push(c));
        r.on("end", () => resolve({ status: r.statusCode ?? 0, headers: r.headers, body: Buffer.concat(parts) }));
        r.on("error", reject);
      });
      forward.on("error", reject);
      forward.end(sending);
    });
    const sent: Record<string, string | string[]> = {};
    for (const [name, value] of Object.entries(answer.headers)) {
      // The body is sent as this server has it, whatever the back end's server did to send it.
      if (value !== undefined && !["content-encoding", "transfer-encoding", "content-length", "connection"].includes(name)) sent[name] = value;
    }
    let body = answer.body;
    const given = minApp;
    if (path === "/api/v1/config" && typeof given === "object" && answer.status === 200) body = Buffer.from(JSON.stringify({ ...(JSON.parse(body.toString("utf8")) as object), min_app: given.value }));
    if (path === "/api/v1/card-state" && answer.status === 200) {
      firstCardState ??= body;
      if (cardStateFromBefore) body = firstCardState;
      cardStateFromBefore = false;
    }
    answered.set(line, answer.status);
    tookMs.set(line, Date.now() - askedAt.get(line)!);
    if (slow) await sleep(ANSWERS_IN.find(([what]) => what.test(path))?.[1] ?? 0);
    await heldBack(line);
    await heldAnswers.get(line);
    sentAt.set(line, Date.now());
    if (line === SUBMISSION && answer.status < 300) submissionAnswered();
    res.writeHead(answer.status, sent).end(body);
  } catch (e) {
    res.writeHead(502).end(String(e));
  }
});

// Connections the app keeps open stay open longer than Node's 5 seconds: at 5 the server closed one as the app sent a POST on it
// (step 5's challenge, about 5 seconds after step 3's card state), which Android's HttpURLConnection does not send again, and the card
// proof stopped with `network` (#402). 5 minutes is longer than any wait of this test between two requests of the app.
front.keepAliveTimeout = 300_000;

// The screen -----------------------------------------------------------------------

/** Saves what the screen shows, as test-output/screens/<nn>-<name>.png. */
let shots = 0;
function shot(name: string): void {
  mkdirSync(join(out, "screens"), { recursive: true });
  writeFileSync(join(out, "screens", `${String(++shots).padStart(2, "0")}-${name}.png`), emulator.screenshot());
}

/** What there is to find out why a check failed, in test-failures/<when the test began>/<n>/: the screen, what uiautomator reads of it, the app's window and views, the log, the app's requests. Of the first five, and of what stopped the test. */
function saveFailure(): void {
  const dir = join(thisRunsFailures, String(failures));
  mkdirSync(dir, { recursive: true });
  for (const old of readdirSync(failuresDir).sort().slice(0, -10)) rmSync(join(failuresDir, old), { recursive: true, force: true });
  for (const [file, read] of Object.entries<() => string | Buffer>({
    "screen.png": () => emulator.screenshot(),
    "logcat.txt": () => emulator.adb("logcat", "-d", "-v", "threadtime"),
    "activity.txt": () => emulator.shell(`dumpsys activity ${APP}`),
    "gfxinfo.txt": () => emulator.shell(`dumpsys gfxinfo ${APP}`),
    "window.txt": () => emulator.shell("dumpsys window windows"),
    "nodes.json": () => JSON.stringify(emulator.dump(), null, 1),
    "requests.txt": () => `${requests.join("\n")}\n`,
  })) {
    try {
      writeFileSync(join(dir, file), read());
    } catch (e) {
      console.log(`       ${file} could not be saved: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
    }
  }
  console.log(`       the screen, its nodes, the app's views and the log at failure ${failures}: ${dir}`);
}

/**
 * Where to save the screens design/screens/ has of the app, when IAMREAL_DESIGN_SCREENS names a directory (design/screens/README.md):
 * each as a phone's screen there is, 390 wide, a pixel a dp, from under the system's bar to the end of the step, at least 844 tall.
 */
const DESIGN_SCREENS = process.env.IAMREAL_DESIGN_SCREENS;
/** The system's bar at the top, in dp, on the emulator's Android 10: left out of those screens. */
const STATUS_BAR = 24;
/** A phone's density, which the test gives the emulator's screen. */
const DENSITY = 420;

/** Makes the emulator's screen one of design/screens/'s (390 dp wide, a pixel a dp) for a moment: `height` tall with the system's bars. */
async function designSize(height: number): Promise<void> {
  emulator.shell(`wm size 390x${height}; wm density 160`);
  await sleep(1_500);
}

/** Puts the emulator's screen back as the test has it. */
async function testSize(): Promise<void> {
  emulator.shell(`wm size reset; wm density ${DENSITY}`);
  await sleep(1_500);
}

/** Saves the screen as `file` of DESIGN_SCREENS, `height` tall from `top` (under the system's bar). Cropped with macOS's sips: the option is for a Mac. */
function designCapture(file: string, height: number, top = STATUS_BAR): void {
  const png = join(DESIGN_SCREENS!, file);
  writeFileSync(png, emulator.screenshot());
  execFileSync("sips", ["--cropOffset", String(top), "0", "-c", String(height), "390", png], { stdio: "ignore" });
}

/**
 * Where to save the four screenshots of the app's page on Google Play (#489), when IAMREAL_STORE_SCREENS names a directory: the
 * first declaration's step 2 with the panel waiting for the card, step 3 with the PIN typed, step 4 with @alice typed, the home screen with the card. Each is
 * the emulator's whole screen as the test has it, a phone's (1080 by 2280, density 420), with the system's bar in its demo mode for
 * the moment: a set time, a full battery and signal, no notification.
 */
const STORE_SCREENS = process.env.IAMREAL_STORE_SCREENS;
/** The start of a broadcast to the demo mode of Android's system bar (SystemUI's "demo mode"). */
const DEMO_BROADCAST = "am broadcast -a com.android.systemui.demo -e command";
/** The emulator's setting that allows the demo mode, before the test changed it. */
let demoAllowedBefore = "";

/** Puts the system's bar in its demo mode for the store's screenshots, or takes it out and puts the setting back as it was. */
function demoStatusBar(on: boolean): void {
  if (STORE_SCREENS === undefined) return;
  if (!on) {
    emulator.shell(`${DEMO_BROADCAST} exit`);
    // Not set ("null") is off, as 0 is.
    emulator.shell(`settings put global sysui_demo_allowed ${demoAllowedBefore === "1" ? 1 : 0}`);
    return;
  }
  if (demoAllowedBefore === "") demoAllowedBefore = emulator.shell("settings get global sysui_demo_allowed").trim();
  emulator.shell(
    [
      "settings put global sysui_demo_allowed 1",
      `${DEMO_BROADCAST} enter`,
      `${DEMO_BROADCAST} clock -e hhmm 0900`,
      `${DEMO_BROADCAST} battery -e level 100 -e plugged false`,
      `${DEMO_BROADCAST} network -e wifi show -e level 4 -e fully true`,
      `${DEMO_BROADCAST} network -e mobile show -e datatype none -e level 4 -e fully true`,
      `${DEMO_BROADCAST} notifications -e visible false`,
    ].join("; "),
  );
}

/**
 * The screen as `file` of STORE_SCREENS, if it is set, from the top of the step (`fromTop`) or as it is (a panel over the step).
 * Checks it is one Google Play takes for a phone: a PNG of 24-bit colour with no alpha, each side 320 to 3,840 pixels, the long side
 * at most 2.3 times the short (https://support.google.com/googleplay/android-developer/answer/9866151).
 */
async function storeShot(file: string, fromTop = true): Promise<void> {
  if (STORE_SCREENS === undefined) return;
  if (fromTop) toTop();
  demoStatusBar(true);
  await sleep(1_000);
  const png = emulator.screenshotRgb();
  demoStatusBar(false);
  mkdirSync(STORE_SCREENS, { recursive: true });
  writeFileSync(join(STORE_SCREENS, file), png);
  // The PNG's signature, then its header (IHDR): the width, the height, the bits of a sample and the colour type (2: RGB, no alpha).
  const signed = png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) && png.toString("latin1", 12, 16) === "IHDR";
  const [width, height] = signed ? [png.readUInt32BE(16), png.readUInt32BE(20)] : [0, 0];
  check(signed && png[24] === 8 && png[25] === 2, `the store's screenshot ${file} is a PNG of 24-bit colour with no alpha`);
  const [short, long] = [Math.min(width, height), Math.max(width, height)];
  check(short >= 320 && long <= 3_840 && long <= 2.3 * short, `the store's screenshot ${file} is ${width}x${height}: each side 320 to 3,840 pixels, the long side at most 2.3 times the short`);
}

/** The step on the screen as `file` of DESIGN_SCREENS, if it is set: the whole step, on a screen tall enough for it. */
async function designShot(file: string): Promise<void> {
  if (DESIGN_SCREENS === undefined) return;
  await designSize(4_000);
  // The end of the step: its last text (not the step's own node, as tall as the screen), the bottom half of a button around it and the step's space under it.
  const bottom = Math.max(...visible().filter((n) => n.text !== "").map((n) => n.bottom));
  designCapture(file, Math.max(844, bottom + 72 - STATUS_BAR));
  await testSize();
}

/** What is on the screen now. Read again if the emulator lost the app's window by then, once it is drawn again (Emulator.redrawIfLost): what was read may be a part of the screen. */
function visible(): Node[] {
  for (let i = 0; i < 5; i++) {
    const nodes = emulator.dump();
    if (!emulator.redrawIfLost(APP)) return nodes;
    console.log("note   the emulator was too busy to draw, and the system gave up the app's window: laid out again, and the app drew it");
  }
  throw new Error("the system gave up the app's window each of the five times the screen was read");
}
/** The time a wait for the screen goes by: what it took to have the app's window drawn again is not time the app had. */
const clock = (): number => Date.now() - emulator.redrawMs;
const textsOf = (nodes: Node[]): string[] => nodes.map((n) => n.text).filter((t) => t !== "");

/** Waits until the screen shows `text`, or stops with what it shows. */
async function waitText(text: string, what: string, ms = 60_000): Promise<Node> {
  const until = clock() + ms;
  let last: Node[] = [];
  while (clock() < until) {
    await pictures;
    last = visible();
    const found = last.find((n) => n.text === text);
    if (found) return found;
    await sleep(300);
  }
  throw new Error(`${what}: the screen never showed "${text}". It shows: ${JSON.stringify(textsOf(last))}`);
}

/** Every text of the step on the screen, from its top to its bottom. The screen is left at the bottom. */
function wholeScreen(): string[] {
  const seen = new Set<string>();
  for (let i = 0; i < 12; i++) {
    const before = seen.size;
    for (const t of textsOf(visible())) seen.add(t);
    if (i > 0 && seen.size === before) break;
    emulator.scrollDown();
  }
  return [...seen];
}

/** Scrolls the step back to its top. */
function toTop(): void {
  let before = "";
  let unmoved = 0;
  for (let i = 0; i < 14; i++) {
    const now = JSON.stringify(visible().map((n) => [n.text, n.top]));
    // Twice, as in `find`: a swipe is now and then lost on a busy emulator.
    unmoved = now === before ? unmoved + 1 : 0;
    if (unmoved === 2) break;
    before = now;
    emulator.scrollUp();
  }
}

/** Finds a node, scrolling for it: down to the end of the step, then back up to its top. */
function find(match: (n: Node) => boolean, what: string): Node {
  let last: Node[] = [];
  for (const scroll of [() => emulator.scrollDown(), () => emulator.scrollUp()]) {
    let before = "";
    let unmoved = 0;
    for (let i = 0; i < 14; i++) {
      last = visible();
      const node = last.find(match);
      // Not one that only peeks over an edge of the screen.
      if (node && node.bottom < emulator.size().height - 80 && node.top > 80) return node;
      const now = JSON.stringify(last.map((n) => [n.text, n.top]));
      // The end of the step: the screen did not move, twice. Once is not enough: a swipe made while a demonstration is being
      // drawn (steps 2 and 6) is now and then lost on a busy emulator.
      unmoved = now === before ? unmoved + 1 : 0;
      if (unmoved === 2) break;
      before = now;
      scroll();
    }
  }
  shot("not-found");
  throw new Error(`${what} is not on the screen. It shows: ${JSON.stringify(textsOf(last))}`);
}

/** Presses the button with this label: the middle of its text. */
function press(label: string): void {
  emulator.tap(find((n) => n.text === label, `the button ${label}`));
}

/** Presses a button of the bar at the top of the screen (設定, 返回): it does not scroll, and is always within the top of the screen. */
async function pressBar(label: string): Promise<void> {
  emulator.tap(await waitText(label, `the button ${label} at the top`, 10_000));
}

/** The field a test finds by its name (the app's test tag). */
const field = (id: string): Node => find((n) => n.id === id, `the field ${id}`);

/** Puts the keyboard on the screen away, if it is up: it covers the lower part of the step, where a swipe would scroll. */
function hideKeyboard(): void {
  if (/mInputShown=true/.test(emulator.shell("dumpsys input_method"))) emulator.shell("input keyevent KEYCODE_BACK");
}

/** Checks that each sentence is on the screen, word for word. */
function shows(screen: string[], where: string, sentences: string[]): void {
  for (const s of sentences) check(screen.includes(s), `${where} says "${s.length > 60 ? `${s.slice(0, 60)}…` : s}"`);
}

/**
 * "第 2 步，共 6 步": each way's own length (design/copy/card-proof.md, "app 的來意和步數"; #1014). An update is one screen, and says no step.
 */
const step = (n: number, steps = 6): string => say("common.step", { step: n, steps });
/** A first island proof: 感應卡片, the account, 用自然人憑證簽署, 確認公開 (then 選一張卡面 and 放到 Threads 個人檔案). */
const [CARD_STEP, BEFORE, SIGN, CONFIRM] = [step(1), step(2), step(3), step(4)];
/** The accounts as the card has them, shown to an update of a card without an account: from here on it has steps, and goes on as a first island proof. */
const UPDATE_ACCOUNTS = step(2, 5);
/** A screen out of the count says no step at all. */
const anyStep = (screen: string[]): boolean => screen.some((t) => /^第 \d+ 步，共 \d+ 步$/.test(t));
const THREADS = "Threads";
/**
 * The home screen (design/copy/app.md, "主畫面"): its button for a card proof is 取得我的島民證明 without an
 * island proof kept, and the row 更新島民證明 with one.
 */
const HOME_GET = app("home.get");
const HOME_UPDATE = app("home.update");
const atHomeText = (t: string): boolean => t === HOME_GET || t === HOME_UPDATE;
const atHomeButton = (n: Node): boolean => atHomeText(n.text);
/** Waits for the home screen. The introduction read past its button, which is near its top, is scrolled back to it. */
async function atHome(what: string, ms = 60_000): Promise<Node> {
  const until = clock() + ms;
  let last: Node[] = [];
  while (clock() < until) {
    last = visible();
    const found = last.find(atHomeButton);
    if (found) return found;
    if (last.some((n) => n.text === say("before.why_physical") || n.text === say("before.how_to_get"))) emulator.scrollUp();
    await sleep(300);
  }
  throw new Error(`${what}: the screen never showed the home screen. It shows: ${JSON.stringify(textsOf(last))}`);
}
/**
 * Right after a card proof, the home screen says over its card that it is done, and over 分享到 Threads to share it
 * (design/copy/app.md, "有島民證明時"; #1003). `title` undefined: at any other time it says neither.
 */
async function homeSaysDone(title: string | undefined, what: string): Promise<void> {
  if (title !== undefined) await waitNode((n) => n.id === "home-finished", `the home screen's headline, ${what}`, 20_000);
  // The card at rest, after its 640 ms. The screen has just come up, at its top: scrolling there would pull it down to refresh.
  await sleep(1_000);
  const now = visible();
  const said = now.find((n) => n.id === "home-finished");
  const share = now.find((n) => n.id === "home-finished-share");
  if (title === undefined) {
    check(said === undefined && share === undefined, `${what}: the home screen does not say that a card proof was done`);
    return;
  }
  const card = now.find((n) => n.id === "home-card");
  check(said?.text === title && card !== undefined && said.bottom <= card.top, `${what}: ${title}, above the card (${said?.text})`);
  check(share?.text === app("home.finished_share") && card !== undefined && share.top >= card.bottom, `${what}: under the card, ${app("home.finished_share")}`);
}
/** Begins a card proof from the home screen. */
const startFromHome = (): void => emulator.tap(find(atHomeButton, "the home screen's button for a card proof"));
/** The introduction's headline, in its two lines. */
const HOME_TITLE = `${app("home.title_1")}\n${app("home.title_2")}`;
/** Where the home screen's first part is, its headline or its card: what stands above it is above everything of it. */
const homeTop = (nodes: Node[]): number => nodes.find((n) => n.id === "home-title" || n.id === "home-card")?.top ?? Number.NaN;
/** What the first tap of a first island proof does, without a PIN; what signing does after it; and both, for a card that was not read before. */
const FIRST_ITEMS = [say("read.certificate"), say("read.check"), say("read.crl")];
const STATE_ITEM = say("app_read.state_single", { platform: THREADS });
const SIGN_ITEMS = [say("app_sign.item_sign"), STATE_ITEM];
const READ_ITEMS = [...FIRST_ITEMS, STATE_ITEM];
/** The confirmation in progress: the proof and the submission; the card signed before it (design/copy/card-proof.md, "確認和進行中"). */
const PROGRESS_ITEMS = [say("app_progress.compute", { seconds: 10 }), say("progress.submit")];

const PANEL = say("app_panel.android_wait");
/** A tap: the card is held to the phone as soon as the app waits for it. */
const tap = async (): Promise<void> => hold(await card());

/** The button of 用自然人憑證簽署, by its name: its words are the card proof's. */
const signButton = (n: Node): boolean => n.id === "sign";
const atSign = async (what: string, ms = 20_000): Promise<Node> => waitNode(signButton, what, ms);
const pressSign = (): void => emulator.tap(field("sign"));
/** The frame of what is signed or made public: one element to a screen reader, its sentence and the account. */
const framed = (): string => field("framed-sentence").description;
const framedAs = (account: string): string => `${say("app_sign.sentence", { platform: THREADS })}\n${account}`;

/** 開始感應 of 感應卡片, and a card: read without a PIN. */
async function firstTap(held?: string): Promise<void> {
  await waitNode((n) => n.id === "card-start", "開始感應");
  emulator.tap(field("card-start"));
  await waitText(PANEL, "the panel of the first tap");
  await hold(held ?? (await card()));
}

/** From the card that was read to the signing: the account typed into its field. */
async function accountToSign(account = "alice"): Promise<void> {
  await waitNode((n) => n.id === "card-name", "the name of the card that was read", 60_000);
  press(say("common.next"));
  await waitText(BEFORE, "the account before the PIN");
  if (field("account-threads").text !== account) {
    emulator.tap(field("account-threads"));
    emulator.type(account);
    hideKeyboard();
  }
  // In the background: `input tap` ends once the app has handled the tap, and the app asks this process whether NFC is on as it does
  // (FakeCard.nfcOn), which cannot answer while it waits for the command.
  const next = find((n) => n.text === say("common.next"), "the button 下一步");
  emulator.shell(`input tap ${next.x} ${next.y} > /dev/null 2>&1 &`);
  if (phoneNfcOn) return void (await atSign("用自然人憑證簽署"));
  // Nor while it reads the screen: the app takes NFC to be on when it has no answer in 2 seconds.
  await sleep(4_000);
  await waitText(say("app_pin.nfc_off"), "用自然人憑證簽署, NFC turned off", 20_000);
}

/** From 取得我的島民證明 to the signing: the card read, the account typed. */
async function getToSign(account = "alice"): Promise<void> {
  startFromHome();
  await firstTap();
  await accountToSign(account);
}

/** Types a PIN into its field, which is empty. */
function typePin(pin = PIN): void {
  emulator.tap(field("pin"));
  emulator.type(pin);
  hideKeyboard();
}

/** The PIN typed and the tap made: the card signs both. */
async function pinAndTap(held?: string): Promise<void> {
  await atSign("用自然人憑證簽署");
  typePin();
  pressSign();
  await hold(held ?? (await card()));
}

/** How many records the app has sent. */
const recordsSent = (): number => asked.get("POST /api/v1/records") ?? 0;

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
  shot("step-card");
  {
    const s = wholeScreen();
    shows(s, "感應卡片", [CARD_STEP, say("app_read.title"), say("app_sign.card_step_1"), say("app_sign.card_start"), say("app_sign.card_step_2_android"), say("app_demo.stop"), say("common.cancel")]);
    check(!s.includes(say("common.back")) && !FIRST_ITEMS.some((x) => s.includes(x)) && !visible().some((n) => n.id === "pin"), "感應卡片, the first screen: no 上一步, no list yet, and no PIN asked for");
    // Where on its back differs from one Android phone to another: nothing here says the iPhone's place.
    check(!s.some((t) => t.includes(say("app_read.spot_iphone"))), "感應卡片 does not say the iPhone's place");
  }
  // The demonstration of where the card goes (design/copy/card-proof.md, "示範"): one element to a screen reader; it plays by itself
  // when the screen comes up, three rounds, and 停止播放 goes straight to its rest: the card in place.
  {
    const picture = find((n) => n.id === "sense-demo", "the demonstration of 感應卡片");
    check(picture.description === say("app_demo.sense_android"), `the demonstration of 感應卡片 reads as its one sentence of the copy ("${picture.description.slice(0, 20)}…")`);
    const [stop, replay] = [say("app_demo.stop"), say("app_demo.replay")];
    const says = (label: string): boolean => textsOf(visible()).includes(label);
    check(says(stop) && !says(replay), "感應卡片: the demonstration plays by itself, and its button says 停止播放");
    press(stop);
    await waitText(replay, "the demonstration of 感應卡片 stopped", 10_000);
    check(says(replay) && !says(stop), "感應卡片: 停止播放 stops the demonstration, and its button says 再看一次");
    // Pressing the picture itself does what its words in the corner say.
    emulator.tap(find((n) => n.id === "sense-demo", "the demonstration of 感應卡片"));
    await waitText(stop, "the demonstration of 感應卡片 played again by pressing it", 10_000);
    emulator.tap(find((n) => n.id === "sense-demo", "the demonstration of 感應卡片"));
    await waitText(replay, "the demonstration of 感應卡片 stopped by pressing it", 10_000);
    check(true, "感應卡片: pressing the demonstration plays it again, and stops it");
    if (RECORD_SENSE !== undefined) {
      emulator.adb("emu", "screenrecord", "start", "--fps", "60", "--bit-rate", "12M", "--time-limit", "40", RECORD_SENSE);
      await sleep(1_000);
      press(replay);
      await sleep(28_000);
      emulator.adb("emu", "screenrecord", "stop");
      await waitText(replay, "the demonstration of 感應卡片 at rest after its three rounds", 10_000);
      check(true, `感應卡片: the demonstration came to rest by itself after its rounds, recorded as ${RECORD_SENSE}`);
    }
  }
  toTop();
  await designShot("card-proof-app-2-read-android-phone.png");
  {
    // The button before the demonstration, both on the first screen.
    const now = visible();
    const [start, picture] = [now.find((n) => n.id === "card-start"), now.find((n) => n.id === "sense-demo")];
    check(start !== undefined && picture !== undefined && start.bottom < picture.top, "感應卡片: 開始感應 is above the demonstration, without scrolling");
  }
  emulator.tap(field("card-start"));
  await waitText(PANEL, "the panel");
  shot("panel-waiting");
  await storeShot("phone-1-read.png", false);
  shows(textsOf(visible()), "the panel, waiting for the card,", [PANEL, say("common.cancel")]);
  await hold(await card(6_000));
  await waitText(say("app_panel.reading"), "the panel while the card is read", 20_000);
  shows(textsOf(visible()), "the panel, reading,", [say("app_panel.android_busy_title"), say("app_panel.reading")]);
  await waitText(say("app_sign.panel_read"), "the panel when the card was read", 20_000);
  shot("panel-read");
  await waitNode((n) => n.id === "card-name", "the name of the card", 60_000);
  shot("step-card-read");
  {
    const s = wholeScreen();
    const change = say("app_sign.change_card");
    shows(s, "感應卡片, the card read,", [CARD_STEP, ...FIRST_ITEMS, say("common.done"), say("pin.card_read"), NAME_MASKED, say("app_sign.card_not_this", { change_card: change }), say("common.next"), say("common.cancel")]);
    check(!s.some((t) => t.includes(NAME)) && !s.includes(say("common.halted")), "感應卡片, the card read: the whole name is nowhere, and nothing stopped");
  }
  check(pinsHanded === handed && (asked.get("POST /api/v1/card-state") ?? 0) === states, "感應卡片: the card was handed no PIN, and the server was asked nothing of it");
}

/** The account typed before the PIN, of a first island proof or another account. Leaves it typed, 下一步 not pressed. */
async function typedBefore(p: Proof): Promise<void> {
  const at = p.does === "get" ? BEFORE : step(1, 4);
  await waitText(at, "the account before the PIN");
  shot(`before-${p.name}`);
  const s = wholeScreen();
  shows(s, "the account before the PIN", [say("accounts.title_single", { platform: THREADS }), THREADS, "@", say("app_accounts.preview"), say("accounts.preview_note_single", { platform: THREADS }), say("common.next"), say("common.cancel")]);
  // The card's state is not known yet: nothing of what the card has now, nor of how many changes are left; and no name of the card beside the account.
  for (const a of [say("accounts.none_yet"), say("accounts.nothing_now"), say("accounts.declared_now"), say("accounts.refresh"), say("accounts.title"), say("accounts.edit_list"), say("accounts.preview"), NAME_MASKED]) check(!s.includes(a), `the account before the PIN does not say "${a.slice(0, 40)}"`);
  if (p.does === "switch") {
    shows(s, "the account before the PIN, for another account,", [say("app_sign.switch_now", { account: `@${p.current}` }), say("app_accounts.switches_later")]);
    check(!s.includes(say("common.back")), "the account before the PIN, the first screen of another account: no 上一步");
  } else {
    shows(s, "the account before the PIN, of a first island proof,", [say("accounts.fill_one_single", { platform: THREADS }), say("common.back")]);
    check(!s.includes(say("app_accounts.switches_later")), "the account before the PIN, of a first island proof, says nothing of changing it");
  }
  check(field("account-threads").text === "", "the account before the PIN: the field is empty");
  // Nothing typed: 下一步 goes nowhere.
  press(say("common.next"));
  await waitText(say("accounts.need_one"), "the account before the PIN: the sentence for an empty field", 10_000);
  typeAccount(p.account);
  if (p.thorough) await designShot("card-proof-app-4-accounts-phone.png");
  if (p.thorough) await storeShot("phone-3-accounts.png");
}

/** Types an account into the Threads field, which is empty. */
function typeAccount(account: string): void {
  emulator.tap(field("account-threads"));
  emulator.type(account);
  hideKeyboard();
  check(field("account-threads").text === account, `the accounts: the field now holds "${account}"`);
  check(!textsOf(visible()).includes(say("accounts.need_one")), "the accounts: once an account is typed, 請至少填一個帳號。 is gone");
}

/** 用自然人憑證簽署 before its tap: what is signed, in the frame, and the PIN's field. */
async function signScreen(p: Proof, at: string | undefined): Promise<void> {
  await atSign("用自然人憑證簽署");
  shot(`sign-${p.name}`);
  const s = wholeScreen();
  toTop();
  const update = p.does === "update";
  shows(s, "用自然人憑證簽署", [say("app_sign.title"), say(update ? "app_sign.intro_publish" : "app_sign.intro_sign"), say("app_sign.pin_label"), say("app_sign.stays"), say(update ? "app_sign.button_publish" : "app_sign.button_sign")]);
  const said = p.does === "withdraw" ? `${say("app_sign.withdraw", { platform: THREADS })}\n@${p.account}` : framedAs(`@${p.account}`);
  check(framed() === said, `用自然人憑證簽署: the frame is ${JSON.stringify(said)}`);
  if (at === undefined) check(!anyStep(s), "用自然人憑證簽署 of an update says no step");
  else shows(s, "用自然人憑證簽署", [at]);
  const published = [say("app_sign.date_today", { date: p.date }), say("app_sign.private"), say("app_sign.cannot_delete"), say("app_sign.agree_sign", { privacy_statement: say("confirm.privacy_statement") })];
  if (update) shows(s, "用自然人憑證簽署, which makes it public,", [say("app_sign.date"), say("confirm.short_id_label"), say("confirm.short_id", { short_id: p.shortId! }), ...published]);
  else for (const a of [say("app_sign.date"), say("confirm.short_id_label"), ...published]) check(!s.includes(a), `用自然人憑證簽署, with a confirmation to come, does not say "${a.slice(0, 40)}"`);
  // 上一步 where a screen came before this one; 取消 on every one.
  check(s.includes(say("common.back")) === (p.does === "get" || p.does === "switch") && s.includes(say("common.cancel")), "用自然人憑證簽署: 取消, and 上一步 where the account came before it");
  check(s.includes(say("app_faces.under_way_title", { face: p.face ?? "" })) === (p.face !== undefined), "用自然人憑證簽署: what it is for is above it for a face, and for nothing else");
  check(!s.some((t) => t.includes(NAME) || t.includes(NAME_MASKED)), "用自然人憑證簽署: no name of a card beside the account");
  check(field("pin").text === "", "用自然人憑證簽署: the PIN's field is empty");
}

/** The PIN's field: none typed, one no card takes, 上一步 and the account still there. */
async function pinField(p: Proof): Promise<void> {
  pressSign();
  await waitText(say("app_pin.need_pin"), "the sentence for an empty PIN", 10_000);
  check(visible().some(signButton) && waitingTaps.length === 0, "用自然人憑證簽署: with no PIN typed, the button asks for no card");
  // A PIN no card takes: not sent, and gone (the right PIN typed next into an empty field signs below).
  typePin("12345");
  pressSign();
  await waitText(say("app_pin.pin_format"), "the sentence for a PIN no card takes", 10_000);
  check(visible().some(signButton) && field("pin").text === "" && waitingTaps.length === 0, "用自然人憑證簽署: with a PIN of 5 characters, no card is asked for, and the field is empty");
  press(say("common.back"));
  await waitText(BEFORE, "the account before the PIN again, from the signing", 10_000);
  check(field("account-threads").text === p.account, `用自然人憑證簽署: 上一步 goes back to the account, "${p.account}" still in the field`);
  // 上一步 there: the card that was read, not read again; 下一步 twice, and the PIN's field again.
  const before = taps;
  press(say("common.back"));
  await waitNode((n) => n.id === "card-name", "the card that was read, from the account", 10_000);
  press(say("common.next"));
  await waitText(BEFORE, "the account before the PIN, from the card", 10_000);
  press(say("common.next"));
  await atSign("用自然人憑證簽署 again");
  check(taps === before, "上一步 twice and back: the card was not read again");
}

/** The confirmation, as the card has signed and nothing is sent. Returns how the card's short ID begins. */
async function confirmScreen(p: Proof, at: string): Promise<string> {
  const empty = p.does === "withdraw";
  await waitText(say(empty ? "app_sign.confirm_title_withdraw" : "app_sign.confirm_title"), "the confirmation", 120_000);
  shot(`confirm-${p.name}`);
  if (p.thorough) await designShot("card-proof-app-5-confirm-phone.png");
  const s = wholeScreen();
  toTop();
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
  shows(s, "the confirmation", [at, say(empty ? "confirm.intro_withdraw_all" : "app_sign.confirm_intro"), say("app_sign.date"), p.date, say("confirm.short_id_label"), ...points, say(empty ? "app_sign.agree_withdraw" : "app_sign.agree_publish", { privacy_statement: say("confirm.privacy_statement") }), button, say("common.back"), say("common.cancel")]);
  check(points.every((t, i) => i === 0 || s.indexOf(t) > s.indexOf(points[i - 1]!)), "the confirmation: first what this one does, then what is so of every record");
  check(framed() === (empty ? `${say("app_sign.withdraw", { platform: THREADS })}\n${account}` : framedAs(account)), "the confirmation: the frame is what was signed");
  for (const a of [say("app_sign.date_today", { date: p.date }), say("confirm.unchanged"), say("confirm.intro"), say("confirm.listed_together"), say("confirm.withdraw_stays"), say("confirm.date"), THREADS]) check(!s.includes(a), `the confirmation does not say "${a.slice(0, 40)}"`);
  const opening = new RegExp(`^${say("confirm.short_id", { short_id: "([0-9A-Z]{10})" })}$`);
  const shortId = s.map((t) => opening.exec(t)?.[1]).find((x) => x !== undefined) ?? "";
  check(shortId !== "", `the confirmation shows how the card's short ID begins: ${shortId}`);
  if (p.thorough) {
    // The privacy statement, in the browser; back in the app, the confirmation is as it was, and the card proof goes on from it.
    emulator.tap(find((n) => n.id === "privacy", "the confirmation's line of the privacy statement"));
    await sleep(2_000);
    check(onTop().includes(`dat=http://${SITE}/privacy`), "the confirmation: 隱私權說明 opens the site's /privacy in the browser");
    emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
    await waitText(say("app_sign.confirm_title"), "the confirmation again, from the browser", 10_000);
  }
  return shortId;
}

/** 上一步 of the confirmation, and the list the card signed chosen again there: the confirmation, and the card is not held to the phone again. Returns the confirmation's step. */
async function backAndAgain(p: Proof, at: string): Promise<string> {
  const before = taps;
  press(say("common.back"));
  if (p.does === "get") {
    // The card has no account: its field, with what was typed before the PIN.
    await waitText(say("accounts.none_yet"), "the accounts as the card has them, from the confirmation", 10_000);
    const s = wholeScreen();
    shows(s, "the accounts as the card has them, from the confirmation,", [BEFORE, say("accounts.none_yet"), say("accounts.fill_one_single", { platform: THREADS }), say("common.next"), say("common.cancel")]);
    for (const a of [say("accounts.row_unused"), say("accounts.nothing_now"), say("app_accounts.tap_again")]) check(!s.includes(a), `the accounts as the card has them, from the confirmation, do not say "${a.slice(0, 40)}"`);
    check(field("account-threads").text === p.account, `the confirmation: 上一步 goes back to the accounts with "${p.account}" in the field`);
    press(say("common.next"));
  } else if (p.does === "switch") {
    // The card's account, the field of 改成別的帳號 with what was typed before the PIN, and what the change does and uses up.
    const inline = say("accounts.declared_inline", { account: `@${p.current}` });
    await waitText(inline, "the accounts as the card has them, from the confirmation", 10_000);
    {
      shot(`accounts-${p.name}-field`);
      const s = wholeScreen();
      shows(s, "the accounts, from the confirmation of another account,", [step(1, 4), say("accounts.title_single", { platform: THREADS }), inline, THREADS, "@", say("app_accounts.preview"), say("accounts.switch_effect", { account: `@${p.current}` }) + say("accounts.switch_limit", { switches_left: 4 }), say("accounts.preview_note_single_counted", { platform: THREADS }), say("common.next"), say("common.back"), say("common.cancel")]);
      check(!s.includes(say("accounts.refresh")) && !s.includes(say("accounts.declared_now")) && !s.includes(say("app_accounts.tap_again")), "the accounts, from the confirmation of another account: no 更新島民證明, and no tap again for the list the card signed");
      check(field("account-threads").text === p.account, `the confirmation: 上一步 goes back to the accounts with "${p.account}" in the field`);
    }
    // 上一步 there: what the card has, with the three choices; then 改成別的帳號, its field empty.
    press(say("common.back"));
    await waitText(say("accounts.refresh"), "the three choices, after 上一步", 10_000);
    shows(wholeScreen(), "the three choices,", [say("accounts.last_proof_today"), say("accounts.switch"), say("accounts.withdraw", { account: `@${p.current}` }), say("app_accounts.tap_again")]);
    press(say("accounts.switch"));
    await waitText(inline, "the accounts after 改成別的帳號", 10_000);
    check(field("account-threads").text === "", "the accounts after 改成別的帳號: the field is empty");
    // An empty field goes nowhere: withdrawing is another thing to do.
    press(say("common.next"));
    await waitText(say("accounts.need_one"), "the accounts: the sentence for an empty field", 10_000);
    typeAccount(p.account);
    press(say("common.next"));
  } else {
    // What the card has, and 停用 alone. The accounts are a screen of this card proof from here on: one step more.
    await waitNode((n) => n.id === "accounts-withdraw", "the accounts as the card has them, from the confirmation", 10_000);
    shot(`accounts-${p.name}`);
    await designShot("card-proof-app-4-withdraw-phone.png");
    const s = wholeScreen();
    shows(s, "the accounts, from the confirmation of a withdrawal,", [step(2, 3), say("accounts.title_single", { platform: THREADS }), say("accounts.declared_now"), `@${p.current}`, say("accounts.last_proof_today"), say("accounts.withdraw", { account: `@${p.current}` }), say("common.cancel")]);
    for (const a of [say("accounts.refresh"), say("accounts.refresh_note"), say("accounts.switch"), say("common.next"), say("common.back"), say("app_accounts.tap_again")]) check(!s.includes(a), `the accounts, from the confirmation of a withdrawal, do not say "${a}"`);
    emulator.tap(field("accounts-withdraw"));
    at = step(3, 3);
  }
  await waitText(say(p.does === "withdraw" ? "app_sign.confirm_title_withdraw" : "app_sign.confirm_title"), "the confirmation again");
  check(textsOf(visible()).includes(at), `the confirmation again is "${at}"`);
  check(taps === before && waitingTaps.length === 0, "the list the card signed, chosen again on the accounts: the card was not held to the phone again");
  return at;
}

/** One card proof, from the home screen to the screen after the submission, which is left on the screen. Returns the short ID the screens showed. */
async function cardProof(p: Proof): Promise<string> {
  console.log(`\n${p.what}`);
  const tapsBefore = taps;
  const doneBefore = countsOfDone();
  const pagesAsked = p.does !== "withdraw";
  toAsk = pagesAsked ? { proof: p.name, lines: p.newImage ? [CARD_PAGE, CARD_IMAGE] : [CARD_PAGE] } : undefined;
  /** The signing's number and the confirmation's; an update has neither. */
  const [signAt, confirmAt] = { get: [SIGN, CONFIRM], switch: [step(2, 4), step(3, 4)], update: [undefined, undefined], withdraw: [step(1, 2), step(2, 2)] }[p.does];

  // The home screen
  if (p.start === undefined) await atHome("the home screen");
  if (p.thorough) await introduction();
  // The challenge the start asks for (#553) turned away: that is no stop, and the tap asks for its own first.
  if (p.turnedAway) {
    await turnedAwayAtStart();
    away("POST /api/v1/challenges", 429, "rate_limited");
  }
  const challengesAtStart = asked.get("POST /api/v1/challenges") ?? 0;
  await (p.start ?? startFromHome)();

  // The card, then the account.
  if (p.does === "get") {
    if (p.thorough) await firstTapRead();
    else await firstTap(p.held);
    await waitNode((n) => n.id === "card-name", "the name of the card that was read", 60_000);
    press(say("common.next"));
  }
  if (p.does === "get" || p.does === "switch") {
    await typedBefore(p);
    press(say("common.next"));
  }

  // What is signed, and the PIN.
  await signScreen(p, signAt);
  check(await waitUntil(() => (asked.get("POST /api/v1/challenges") ?? 0) - challengesAtStart === 1 && (turnAway.get("POST /api/v1/challenges") ?? []).length === 0), `the start asked for a challenge before a PIN is typed${p.turnedAway ? ", and was turned away" : ""}`);
  if (p.thorough) await pinField(p);
  typePin();
  if (p.thorough) {
    await designShot("card-proof-app-3-pin-phone.png");
    await storeShot("phone-2-pin.png");
  }
  {
    const s = wholeScreen();
    check(!s.some((t) => t.includes(PIN)), "用自然人憑證簽署: the PIN typed is not on the screen");
    check(!s.includes(say("app_pin.need_pin")) && !s.includes(say("app_pin.pin_format")), "用自然人憑證簽署: with a PIN typed, no 請輸入 PIN 碼。 and no sentence of the PIN's form");
  }
  if (p.turnedAway) {
    // The challenge is in hand before the panel opens: the start's was turned away, and so is the one asked for now. Nothing
    // was signed, the PIN was not handed to a card and is kept; the button again asks for a challenge, then the tap.
    const handed = pinsHanded;
    away("POST /api/v1/challenges", 429, "rate_limited");
    pressSign();
    await waitText(say("stops.too_many"), "用自然人憑證簽署: the challenge turned away", 60_000);
    await sleep(1_000);
    const s = wholeScreen();
    shows(s, "the signing, the challenge turned away,", [say("app_sign.title"), say("stops.too_many"), say("progress.retry"), say("common.back")]);
    check(!s.includes(say("stops.report")) && !s.includes(say("app_read.tap_again")) && !READ_ITEMS.some((x) => s.includes(x)), "the signing, the challenge turned away: no 回報問題, no list");
    check(waitingTaps.length === 0 && pinsHanded === handed && (turnAway.get("POST /api/v1/challenges") ?? []).length === 0, "the signing, the challenge turned away: the app waits for no card, and no PIN was handed over");
    away("POST /api/v1/card-state", 503, "busy");
    away("POST /api/v1/records", 503, "busy");
  }

  // The tap: the card signs the scope string and the declaration code of the list decided before it.
  const [statesBefore, recordsBefore, handedBefore] = [asked.get("POST /api/v1/card-state") ?? 0, recordsSent(), pinsHanded];
  // The card's state held back in the first card proof: the screen as it is while that is asked for.
  const answerState = p.thorough ? holdAnswer("POST /api/v1/card-state") : undefined;
  const answerRecord = p.interrupted ? holdAnswer("POST /api/v1/records") : undefined;
  if (p.turnedAway) press(say("progress.retry"));
  else pressSign();
  if (p.thorough) {
    await waitText(PANEL, "the panel of the signing");
    await hold(await card(6_000));
    await waitText(say("app_sign.panel_signing"), "the panel while the card signs", 20_000);
    shot("panel-signing");
    await waitText(say("app_read.lift"), "the card signed: 可以把卡片拿開了。", 60_000);
    check(await waitUntil(() => (asked.get("POST /api/v1/card-state") ?? 0) === statesBefore + 1, 120_000), "the signing: the card's state is asked for once the card has signed");
    await waitUntil(() => !textsOf(visible()).includes(say("app_sign.panel_signed")));
    shot("step-signed");
    const s = wholeScreen();
    shows(s, "the signing, the card signed,", [SIGN, say("app_sign.title"), say("app_read.lift"), ...SIGN_ITEMS, say("common.done"), say("common.working")]);
    check(!s.includes(say("common.halted")) && !s.includes(say("common.next")) && !FIRST_ITEMS.some((x) => s.includes(x)), "the signing, the card signed: the two items, none stopped, and no 下一步: it goes on by itself");
    answerState!();
  } else await hold(p.held ?? (await card()));
  if (p.turnedAway) await turnedAwayAtCardState();
  // Counted once the card has signed, which is when its state is asked for: a PIN handed over twice is seen too.
  await waitUntil(() => (asked.get("POST /api/v1/card-state") ?? 0) > statesBefore, 120_000);
  check(pinsHanded === handedBefore + 1, "the PIN was handed to the card once");

  // The confirmation: the card has signed, nothing is sent yet. An update has none.
  let shortId = p.shortId ?? "";
  let at = confirmAt;
  if (confirmAt !== undefined) {
    shortId = await confirmScreen(p, confirmAt);
    check((asked.get("POST /api/v1/card-state") ?? 0) === statesBefore + 1, "the confirmation: the card's state was asked once");
    check(recordsSent() === recordsBefore && waitingTaps.length === 0, "the confirmation: no record was sent, and the app waits for no card");
    at = await backAndAgain(p, confirmAt);
    // The button: the proof and the submission, no card.
    emulator.tap(field("declare"));
  }
  if (p.thorough) {
    await waitText(say("progress.title"), "the confirmation in progress", 20_000);
    const s = textsOf(visible());
    shows(s, "the confirmation, in progress,", [at!, say("app_progress.keep_open"), ...PROGRESS_ITEMS]);
    for (const a of [say("progress.server"), say("app_read.lift")]) check(!s.includes(a), `the confirmation, in progress, does not say "${a}"`);
    shot("step-in-progress");
    await designShot("card-proof-app-5-progress-phone.png");
  }
  if (p.turnedAway) await turnedAwayAtSubmission();
  if (answerRecord !== undefined) {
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
  const back = (): void => void emulator.shell("input keyevent KEYCODE_BACK");
  const goesOn = async (what: string): Promise<void> => {
    await sleep(1_000);
    const now = visible();
    const s = textsOf(now);
    check(
      s.includes(say("app_progress.keep_open")) && !now.some((n) => n.id === "pin") && !s.includes(say("common.cancel")) && !s.includes(say("common.back")),
      `an update being published, ${what}: it goes on, nothing to press (${JSON.stringify(s).slice(0, 160)})`,
    );
  };
  const gestures = "com.android.internal.systemui.navbar.gestural";
  const swipes = emulator.shell("cmd overlay list").includes(gestures);
  if (swipes) emulator.shell(`cmd overlay enable ${gestures}`);
  // While the phone computes: no screen is read, which takes as long.
  for (let i = 0; i < 40 && recordsSent() === recordsBefore; i++) {
    back();
    await sleep(500);
  }
  check(await waitUntil(() => recordsSent() === recordsBefore + 1, 300_000), "an update, the system's back pressed all along: its record is sent");
  back();
  if (swipes) emulator.shell("input swipe 2 900 600 900 150");
  back();
  await goesOn(`the system's back${swipes ? ", the gesture too" : " (this emulator has no gesture)"}`);
  emulator.shell("settings put system accelerometer_rotation 0");
  emulator.shell("settings put system user_rotation 1");
  await goesOn("the phone turned");
  emulator.shell("settings put system user_rotation 0");
  emulator.shell("input keyevent KEYCODE_APP_SWITCH");
  await sleep(2_000);
  emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await goesOn("the recent apps and back");
  if (swipes) emulator.shell(`cmd overlay disable ${gestures}`);
}

/** Recorded: the screen after the submission, and what was asked for it. */
async function recorded(p: Pick<Proof, "name" | "does" | "turnedAway" | "newImage" | "account">, o: { tapsBefore: number; taps: number; handed: number; recordsBefore: number; doneBefore: number }): Promise<void> {
  if (p.does === "get") await waitNode((n) => n.id === "faces-use", "選一張卡面", 300_000);
  else if (p.does === "switch") await waitNode((n) => n.id === "hang-copy", "放到 Threads 個人檔案", 300_000);
  else if (p.does === "update") await waitNode((n) => n.id === "home-finished", "the home screen, right after an update", 300_000);
  else await waitText(HOME_GET, "the introduction, right after the submission", 300_000);
  check(taps - o.tapsBefore === o.taps, `the card was held to the phone ${o.taps} times (${taps - o.tapsBefore})`);
  check(waitingTaps.length === 0 && pinsHanded === o.handed, "after the card signed, it was not asked for, nor handed a PIN");
  check(recordsSent() - o.recordsBefore === (p.turnedAway ? 2 : 1), `the record was sent ${p.turnedAway ? "twice, the first turned away" : "once"}`);
  // The app sends its counts one after the other, each once the one before was answered, and this process answers nothing while it reads
  // the screen: an app stopped right after this would take `done` with it, never sent (#911).
  check(await waitUntil(() => countsOfDone() === o.doneBefore + 1, 40_000), "the app sent the count of its step done");
  if (p.does === "withdraw") return;
  const a = askings.at(-1);
  const what = p.newImage ? "card-page and the card's image" : "card-page";
  check(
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
  emulator.shell(`am force-stop ${APP}`);
  emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await atHome("the app opened again", 20_000);
  await sleep(1_000);
  check(textsOf(visible()).includes(HOME_GET), "the home screen: 取得我的島民證明 is on the first screen");
  shot("home");
  await designShot("app-home-phone.png");
  const picture = find((n) => n.id === "home-picture", "the home screen's picture");
  check(picture.description === app("home.picture_told"), `the home screen's picture reads as its one sentence ("${picture.description.slice(0, 20)}…")`);
  toTop();
  const s = wholeScreen();
  shows(s, "the home screen", [say("common.service_name"), HOME_TITLE, app("home.lede"), HOME_GET, app("home.need"), say("before.why_physical"), say("before.how_to_get"), app("home.not_official"), app("settings.faq"), app("settings.privacy")]);
  check(!anyStep(s) && ![say("common.back"), say("common.next"), say("before.title"), say("before.duration")].some((x) => s.includes(x)), "the home screen has no step, no 上一步, no 下一步 and nothing of the old the home screen");
  check(!s.includes(say("before.why_physical_card")) && !s.includes(say("before.find_office")), "the home screen: the two questions are closed");
  // The two questions, opened: the second has the two ways out of the app, for someone without a card yet.
  press(say("before.why_physical"));
  press(say("before.how_to_get"));
  shows(wholeScreen(), "the home screen, the questions opened,", [say("before.why_physical_card"), say("before.why_physical_mobile"), say("before.how_to_get_counter"), say("before.find_office"), say("before.how_to_get_moica")]);
  press(say("before.find_office"));
  await sleep(2_000);
  {
    // The phone's map app, searching for the offices; this emulator has none, so the same search on a map's site, in its browser.
    const top = onTop();
    const office = encodeURIComponent("戶政事務所");
    check(top.includes(`dat=geo:0,0?q=${office}`) || top.includes(`dat=https://www.google.com/maps/search/?api=1&query=${office}`), "the home screen: 找附近的戶政事務所 opens a map's search for 戶政事務所 outside the app");
    check(!new RegExp(`mResumedActivity.*${APP.replaceAll(".", "\\.")}/`).test(top), "the home screen: the map's search is on top, not the app");
  }
  emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  find((n) => atHomeButton(n) || n.text === say("before.find_office"), "the app again, still at the home screen");
}
const onTop = (): string => emulator.shell("dumpsys activity activities").split("\n").filter((l) => /mResumedActivity|^\s*Intent \{ act=android.intent.action.VIEW/.test(l)).join("\n");
/** Back in the app from what it opened outside: where it was left, step 6. */
const backToHang = async (): Promise<void> => {
  emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  // The step is where it was scrolled to: its first line may be above the screen.
  find((x) => x.text === step(6), "the app again, still at step 6");
};

/** Back in the app from what it opened outside: the home screen, where it was left. */
const backHome = async (): Promise<void> => {
  emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await atHome("the app again, still at the home screen", 10_000);
};

/** The link to the card's page on the day the card is at its limit (step 4). */
const LOOK = say("hang.look", { open_proof: say("done.open_proof") });
const WHY = say("hang.why_single");
/** The button of step 6 that opens the profile: its short words. A screen reader reads done.open_profile, with the account. */
const OPEN = say("hang.open_threads", { platform: THREADS });
/** The lines under step 6's demonstration, one for each of its parts; the screen shows the one it is at. */
const DEMO_LINES = [
  say("hang.demo_buttons", { platform: THREADS }),
  say("done.step_edit"),
  say("done.step_link"),
  say("done.step_add"),
  say("done.step_paste"),
  say("hang.demo_result"),
];
/** What step 6 says (design/copy/card-proof.md, "6. 掛上去", app), but the link: the two buttons, then 完成. */
const wholeHang = (_account: string): string[] => [
  say("hang.title_single", { platform: THREADS }),
  WHY,
  say("hang.copy"),
  OPEN,
  say("common.done"),
];
/** What step 6 no longer says (#739, #1000): the heading of the web's second thing, the button to the card's page, the words for a card hung before, 下一步. */
const NOT_ON_HANG = [
  say("hang.part_paste", { platform: THREADS }),
  say("done.open_proof"),
  say("hang.rehang"),
  say("common.next"),
];
/** What no step after the submission says when the server's answer was read and is what step 5 said, nor anything of the web's QR code and computer. */
const neverAfter = (account: string): string[] => [
  say("done.mismatch"),
  say("done.recorded"),
  say("done.kinds_unreadable"),
  say("done.other_cards", { account }),
  say("done.by_phone"),
  say("done.by_phone_scan"),
  say("done.on_computer"),
  say("done.return_title"),
  say("done.return_note"),
];

/** Where IAMREAL_RECORD_SENSE says to keep a recording of step 2's demonstration, played once from its start to its rest (android/README.md). */
const RECORD_SENSE = process.env.IAMREAL_RECORD_SENSE;

/** Where IAMREAL_RECORD says to keep a recording of step 6's demonstration, played once from its start (android/README.md). */
const RECORD = process.env.IAMREAL_RECORD;

/**
 * The demonstration of step 6 (design/copy/card-proof.md, "示範"): to a screen reader one element with its one sentence; in its corner
 * small words, 停止播放 while it plays and 再看一次 otherwise. It does not start by itself: 播放教學, in the middle of its first frame, plays it,
 * and the small words are there from then on; 停止播放 goes straight to its last frame.
 * Leaves it stopped, at its last frame. `record`: with IAMREAL_RECORD set, it is played once more from its start and recorded.
 */
async function demonstration(record: boolean): Promise<void> {
  const picture = find((n) => n.id === "hang-demo", "the demonstration of step 6");
  check(picture.description === say("app_demo.hang"), `step 6's demonstration reads as its one sentence of the copy ("${picture.description.slice(0, 20)}…")`);
  const [start, stop, replay] = [say("app_demo.start"), say("app_demo.stop"), say("app_demo.replay")];
  const says = (label: string): boolean => textsOf(visible()).includes(label);
  field("hang-demo-button-start");
  await sleep(1_000);
  check(says(start) && !says(stop) && !says(replay), "step 6: on the screen, the demonstration waits at its first frame for 播放教學");
  press(start);
  await waitText(stop, "the demonstration playing", 10_000);
  check(!says(start), "step 6: 播放教學 is gone once the demonstration plays");
  check(says(stop) && !says(replay), "step 6: while the demonstration plays its button says 停止播放");
  press(stop);
  await waitText(replay, "the demonstration stopped", 10_000);
  check(says(replay) && !says(stop), "step 6: 停止播放 stops the demonstration, and its button says 再看一次");
  if (record && RECORD !== undefined) {
    // The emulator's own recording, from the host: the one inside it cannot read the screen (no hardware encoder).
    emulator.adb("emu", "screenrecord", "start", "--fps", "60", "--bit-rate", "12M", "--time-limit", "40", RECORD);
    await sleep(1_000);
    press(replay);
    await sleep(23_000);
    emulator.adb("emu", "screenrecord", "stop");
    await waitText(replay, "the demonstration played to its end", 10_000);
    check(true, `step 6: the demonstration played to its end by itself, recorded as ${RECORD}`);
  }
}

/**
 * Step 6 (design/copy/card-proof.md, "6. 掛上去", app), where an account is new or changed. `buttons`: presses what opens something outside the app. Leaves step 6 on the screen, from its top.
 */
async function hangStep(o: { name: string; at: string; shortId: string; account: string; replaces?: boolean; buttons?: boolean; design?: string; record?: boolean }): Promise<void> {
  const link = `${SITE}/p/${o.shortId}`;
  await demonstration(o.record === true);
  toTop();
  shot(`step-6-${o.name}`);
  if (o.design !== undefined) await designShot(o.design);
  const s = wholeScreen();
  shows(s, "step 6", [o.at, ...wholeHang(o.account), link, say("app_demo.replay")]);
  check(s.includes(say("app_new_card.replace_link")) === (o.replaces === true), `step 6 ${o.replaces ? "says that the link of the old card is to be replaced" : "says nothing of an old card's link"}`);
  // The words drawn in the demonstration, and the line under it, are not read: a screen reader gets its one sentence.
  check(!s.includes(say("app_demo_hang.found")) && !s.includes(say("app_demo_hang.row_bio")), "step 6: what is drawn in the demonstration is not read");
  check(!DEMO_LINES.some((x) => s.includes(x)), "step 6: the line under the demonstration is not read");
  {
    // As the demonstration's first frame draws them (#1000): 複製連結 on the left, 打開 Threads beside it, both above the
    // demonstration. One look at the screen from the step's top.
    toTop();
    const now = visible();
    const copy = now.find((n) => n.id === "hang-copy");
    const open = now.find((n) => n.id === "hang-open");
    const picture = now.find((n) => n.id === "hang-demo");
    if (check(copy !== undefined && open !== undefined && picture !== undefined, "step 6: the two buttons and the top of the demonstration are on the screen together")) {
      check(copy!.top === open!.top && copy!.bottom === open!.bottom && copy!.right < open!.left, "step 6: 複製連結 and 打開 Threads are side by side, 複製連結 on the left");
      check(copy!.right - copy!.left === open!.right - open!.left, "step 6: the two buttons are as wide as each other");
      check(open!.bottom < picture!.top, "step 6: the two buttons are above the demonstration");
      const told = say("done.open_profile", { account: o.account, platform: THREADS });
      // The words of the button have it, not the button around them (ui/Widgets.kt, Button).
      const words = now.find((n) => n.text === OPEN);
      check(words?.description === told, `step 6: 打開 Threads reads to a screen reader as "${told}" ("${words?.description}")`);
    }
  }
  check(!s.includes(app("settings.open")), "step 6 has no 設定 in its header");
  const others = say("done.other_cards", { account: o.account });
  const absent = [...NOT_ON_HANG, say("common.back"), say("done.withdrawn_link"), say("done.share", { platform: THREADS }), app("reminder.title"), app("home.remind_ask"), ...neverAfter(o.account)].filter((x) => o.replaces !== true || x !== others);
  // The old card has the account too, and it is said.
  if (o.replaces === true) check(s.includes(others), "step 6: the old card has the account too, and it is said");
  for (const a of absent) check(!s.includes(a), `step 6 does not say "${a.slice(0, 40)}"`);
  if (o.buttons) {
    // From the top, where the whole button is on the screen: after 打開 Threads above, only its lower edge may show under the
    // header, and its label, which says 已複製, not at all.
    toTop();
    emulator.tap(field("hang-copy"));
    await waitText(say("done.copied"), "the button after the link was copied", 10_000);
    check(true, "step 6: 複製連結 turns into 已複製");
    press(OPEN);
    await sleep(2_000);
    check(onTop().includes(`dat=https://www.threads.com/${o.account}`), `step 6: 打開 ${o.account} 的 Threads 個人檔案 opens https://www.threads.com/${o.account} outside the app`);
    await backToHang();
  }
  toTop();
}

/**
 * Before any record: each tap given up on its panel, 換一張卡片, and another card at the signing. It gets no PIN, whether the first card took it
 * before or not; the first card then signs, and 取消 of the confirmation goes back to the home screen: nothing was sent.
 */
async function anotherCardThenCancel(): Promise<void> {
  console.log("\n取消 on both panels, 換一張卡片, another card at the signing, then 取消");
  await atHome("the home screen");
  const [sent, handed] = [recordsSent(), pinsHanded];
  startFromHome();
  await waitNode((n) => n.id === "card-start", "開始感應");
  emulator.tap(field("card-start"));
  await waitText(PANEL, "the panel of the first tap");
  press(say("common.cancel"));
  await waitNode((n) => n.id === "card-start", "感應卡片, after 取消 on the panel");
  {
    const s = textsOf(visible());
    check((await waitUntil(() => waitingTaps.length === 0)) && !s.includes(PANEL) && !s.includes(say("common.halted")) && !FIRST_ITEMS.some((x) => s.includes(x)), "感應卡片: 取消 on the panel gives the tap up and leaves the screen as it was");
  }
  // The wrong card: 換一張卡片, before any PIN.
  await firstTap(secondCard);
  await waitNode((n) => n.id === "card-change", "換一張卡片", 60_000);
  emulator.tap(field("card-change"));
  await firstTap();
  await accountToSign();
  // 取消 on the panel: back to the PIN in its field, nothing said.
  typePin();
  pressSign();
  await waitText(PANEL, "the panel of the signing");
  press(say("common.cancel"));
  await atSign("用自然人憑證簽署, after 取消 on the panel");
  check((await waitUntil(() => waitingTaps.length === 0)) && field("pin").text.length === PIN.length && !textsOf(visible()).includes(say("common.halted")), "用自然人憑證簽署: 取消 on the panel gives the tap up, the PIN still in its field");
  // Another card than the one that was read.
  pressSign();
  await hold(otherCard);
  await waitText(say("app_stops.other_card"), "用自然人憑證簽署: the sentence for another card", 20_000);
  check(pinsHanded === handed, "another card than the one that was read was not handed the PIN");
  // The card takes the PIN and leaves before it has signed; then another card again.
  press(say("app_read.tap_again"));
  await hold(leaving("signing"));
  await waitText(say("app_stops.dropped_pin_kept"), "用自然人憑證簽署: the sentence for a card that left after the PIN", 20_000);
  press(say("app_read.tap_again"));
  await hold(otherCard);
  await waitText(say("app_stops.other_card"), "用自然人憑證簽署: the sentence for another card again", 20_000);
  check(pinsHanded === handed + 1, "the other card was not handed the PIN the first card took");
  press(say("app_read.tap_again"));
  await tap();
  await waitText(say("app_sign.confirm_title"), "the confirmation", 120_000);
  check(pinsHanded === handed + 2, "the card that took the PIN was handed it again, and signed");
  check(textsOf(visible()).includes(CONFIRM), `the confirmation of a first island proof is "${CONFIRM}"`);
  // 取消: the card's signatures are dropped, and nothing was sent.
  press(say("common.cancel"));
  await atHome("the home screen again, after 取消", 20_000);
  await sleep(1_000);
  check(recordsSent() === sent && waitingTaps.length === 0, "the confirmation: 取消 goes back to the home screen, and no record was sent");
  taps = 0;
}

/**
 * Before any record: a card the secure channel cannot be made with, at the tap that would hand over the PIN (design/copy/card-proof.md, "app：感應和簽署";
 * issue #365). The sentence sends the cardholder to a card reader, so the tap is not offered again with the PIN kept: the PIN is gone,
 * and the card proof begins again at its first screen, the account kept.
 */
async function noSecureChannel(): Promise<void> {
  console.log("\na card the secure channel cannot be made with");
  await atHome("the home screen");
  const handed = pinsHanded;
  await getToSign();
  await pinAndTap(cardWithoutChannel);
  await waitText(say("app_stops.channel"), "用自然人憑證簽署: the sentence for a card without a secure channel", 20_000);
  {
    const s = wholeScreen();
    shows(s, "用自然人憑證簽署, no secure channel,", [SIGN, say("common.halted"), say("app_read.pin_again")]);
    check(!s.includes(say("app_read.tap_again")) && !s.includes(say("common.back")) && pinsHanded === handed, "no secure channel: no 再感應一次, no 上一步, and the card was not handed the PIN");
  }
  press(say("app_read.pin_again"));
  await firstTap();
  await waitNode((n) => n.id === "card-name", "the card read again", 60_000);
  press(say("common.next"));
  await waitText(BEFORE, "the account before the PIN", 10_000);
  check(field("account-threads").text === "alice", "重新輸入 PIN 碼: the account typed first is kept");
  press(say("common.next"));
  await atSign("用自然人憑證簽署 again");
  check(field("pin").text === "", "重新輸入 PIN 碼: the PIN's field is empty");
  await pinAndTap();
  await waitText(say("app_sign.confirm_title"), "the confirmation", 120_000);
  press(say("common.cancel"));
  await atHome("the home screen again, after 取消", 20_000);
  check(waitingTaps.length === 0, "the confirmation, after a card without a secure channel: 取消 goes back to the home screen, with no tap waiting");
  taps = 0;
}

/** The app out of sight and back in front, where it was left. */
async function awayAndBack(): Promise<void> {
  emulator.shell("input keyevent KEYCODE_HOME");
  await sleep(1_500);
  emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await sleep(1_000);
}

/** The system's notifications pulled down over the app, and put away. */
async function shadeDownAndUp(): Promise<void> {
  emulator.shell("cmd statusbar expand-notifications");
  await sleep(1_500);
  check(/mCurrentFocus=.*(StatusBar|NotificationShade)/.test(emulator.shell("dumpsys window | grep mCurrentFocus")), "the notifications are down, over the app");
  emulator.shell("cmd statusbar collapse");
  await sleep(1_000);
}

/** The emulator's clock alone, in seconds since 1970: the back end's is left as it is. */
const emulatorNow = (): number => Number(emulator.shell("date +%s").trim());

/**
 * What interrupts a card proof, before any record (issues #171, #949, #1014; design/copy/card-proof.md, "app：感應和簽署"): a tap that
 * did not get to the card's answer is made again alone, and the PIN is sent again only when the card took it once. A PIN the
 * card refuses ends the card proof at once: the home screen says so, with whose card it was and the tries the card says are left.
 */
async function interruptions(): Promise<void> {
  console.log("\na card that leaves, a PIN the card refuses, NFC turned off, the background, the 5 minutes, the app ended");
  const again = say("app_read.tap_again");
  const sent = recordsSent();
  await atHome("the home screen");

  // The card leaves at the first tap: the tap again.
  startFromHome();
  await firstTap(leaving("reading"));
  await waitText(say("app_stops.read_dropped_android"), "感應卡片: Android's sentence for a card that left", 20_000);
  shows(wholeScreen(), "感應卡片, the card left,", [CARD_STEP, say("common.halted"), again, say("common.cancel")]);
  press(again);
  await tap();
  await accountToSign();

  // It leaves at the signing before any PIN went: the tap again, the PIN kept.
  let handed = pinsHanded;
  await pinAndTap(leaving("reading"));
  await waitText(say("app_stops.read_dropped_android"), "用自然人憑證簽署: Android's sentence for a card that left", 20_000);
  shows(wholeScreen(), "用自然人憑證簽署, the card left,", [SIGN, say("common.halted"), again, say("common.back"), say("common.cancel")]);
  check(pinsHanded === handed, "the card left before it had the PIN: it was handed none");

  // A PIN the card refuses, once: the card proof is over, the PIN gone, and the home screen says whose card it is and what the card
  // said is left (design/copy/card-proof.md, "PIN 碼不正確之後"). Each time from the home screen, the PIN typed again.
  const refusing = (o: { tries_left?: number; locked?: boolean }): string => JSON.stringify({ certificates: backend.certificates, key, pin: PIN, pause_ms: 0, ...o });
  const nothing = say("read.pin_incorrect");
  const whose = say("app_before.whose_card", { name: NAME_MASKED });
  const restart = say("app_before.pin_restart");
  const refusals: { what: string; card: string; lines: string[] }[] = [
    { what: "2 tries left", card: refusing({ tries_left: 2 }), lines: [nothing, whose, say("read.pin_tries_2"), restart] },
    { what: "1 try left", card: refusing({ tries_left: 1 }), lines: [nothing, whose, say("read.pin_tries_1"), restart] },
    { what: "no number the app writes", card: refusing({}), lines: [nothing, whose, say("read.pin_tries_unknown"), restart] },
    { what: "this PIN locked the card", card: refusing({ tries_left: 0 }), lines: [say("app_before.pin_locked"), whose, say("app_before.pin_unlock")] },
  ];
  let first = true;
  for (const r of refusals) {
    if (first) {
      // The PIN of the tap above, corrected into a wrong one: 上一步, and its field.
      press(say("common.back"));
      await atSign("the PIN's field, from the tap that stopped");
      check(field("pin").text.length === PIN.length, "the card left: 上一步 goes back to the PIN in its field");
      emulator.tap(field("pin"));
      emulator.shell(`input keyevent ${"KEYCODE_DEL ".repeat(PIN.length).trim()}`);
    } else {
      await getToSign();
      check(field("pin").text === "" && !textsOf(visible()).some((t) => t.includes(NAME_MASKED)), "after a PIN the card refused: the PIN's field is empty, and no name of a card beside it");
    }
    first = false;
    typePin(WRONG_PIN);
    handed = pinsHanded;
    pressSign();
    await hold(r.card);
    const notice = r.lines.join("\n");
    await waitText(notice, `the home screen after a PIN the card refused (${r.what})`, 20_000);
    const nodes = visible();
    const s = textsOf(nodes);
    check(s.some(atHomeText) && !anyStep(s), `a PIN the card refused (${r.what}): back at the home screen, not at the PIN`);
    check((nodes.find((n) => n.text === notice)?.top ?? Number.NaN) < homeTop(nodes), `a PIN the card refused (${r.what}): the sentences are above everything of the home screen`);
    check(pinsHanded === handed + 1 && waitingTaps.length === 0, `a PIN the card refused (${r.what}): handed to the card once, and the app waits for no card`);
    check(!s.includes(say("stops.report")) && !s.some((t) => t.includes(NAME)), `a PIN the card refused (${r.what}): no 回報問題, and the whole name is nowhere`);
    if (r.what === "2 tries left") shot("home-pin-refused");
  }

  // A card that was locked before takes no PIN: its own sentence, and the only way on is from the beginning.
  await getToSign();
  await pinAndTap(refusing({ locked: true }));
  await waitText(say("stops.card_locked"), "用自然人憑證簽署: the sentence for a card that was locked before", 20_000);
  {
    const s = wholeScreen();
    shows(s, "a card locked before,", [say("stops.card_locked"), say("app_read.pin_again")]);
    check(!s.includes(again) && !s.includes(say("common.back")), "a card locked before: no tap offered");
  }
  press(say("app_read.pin_again"));
  await firstTap();
  await accountToSign();
  check(field("pin").text === "", "after a card locked before: the PIN's field is empty");

  // The card leaves while the PIN is on its way, and never took a PIN before: not sent again, typed again. Not a PIN the card refused.
  const maybe = async (what: string): Promise<void> => {
    handed = pinsHanded;
    pressSign();
    await hold(leaving("pin"));
    await waitText(say("app_stops.pin_maybe_received"), `${what}: the sentence for a PIN that may have reached the card`, 20_000);
    await sleep(2_000);
    check(pinsHanded === handed + 1 && waitingTaps.length === 0, `${what}: handed once, and the app waits for no card by itself`);
    check(visible().some(signButton) && field("pin").text === "" && !textsOf(visible()).includes(again), `${what}: the PIN's field, empty, no 再感應一次`);
  };
  const kept = async (): Promise<void> => {
    pressSign();
    await hold(leaving("signing"));
    await waitText(say("app_stops.dropped_pin_kept"), "用自然人憑證簽署: the sentence for a card that left after the PIN", 20_000);
  };
  typePin();
  await maybe("the PIN on its way");
  pressSign();
  await waitText(say("app_pin.need_pin"), "the sentence for an empty PIN, after the PIN was dropped", 10_000);

  // The card took the PIN, then left: the PIN is kept, the tap is made again.
  typePin();
  await kept();
  shows(wholeScreen(), "the card left after the PIN,", [again, say("common.back")]);
  // 上一步 twice, and a PIN typed anew: it may be another one, so what the card did with the one before says nothing of it. The card
  // leaves while it is on its way: it is not kept to be sent again, but typed again.
  press(say("common.back"));
  await atSign("the PIN's field, from the tap that stopped");
  press(say("common.back"));
  await waitText(BEFORE, "the account before the PIN, from the signing");
  press(say("common.next"));
  await atSign("用自然人憑證簽署, after the account");
  check(field("pin").text === "" && !textsOf(visible()).includes(again), "上一步 of 用自然人憑證簽署 and back: the PIN's field is empty, and no 再感應一次");
  typePin();
  await maybe("a PIN typed after one the card took");
  // Typed again, the card takes it, and 取消 on the panel while it is signing: the field is open, and can be changed. With one
  // character typed again it may be another PIN. The card leaves while it is on its way: it is typed again, not kept to be sent again.
  typePin();
  pressSign();
  await hold(await card(6_000));
  await waitText(say("app_sign.panel_signing"), "the panel while the card signs, before 取消", 20_000);
  press(say("common.cancel"));
  await atSign("用自然人憑證簽署, after 取消 while the card was signing", 30_000);
  check(field("pin").text.length === PIN.length, "取消 while the card was signing: the PIN is in its field");
  emulator.tap(field("pin"));
  emulator.shell("input keyevent KEYCODE_DEL");
  emulator.type(PIN.slice(-1));
  hideKeyboard();
  await maybe("a PIN changed after the card took the one before");
  // Typed again, and the card takes it and leaves: from here on it is kept.
  typePin();
  await kept();
  // The notifications pulled down and put away: the app was not left, and the PIN is kept.
  await shadeDownAndUp();
  await waitText(say("app_stops.dropped_pin_kept"), "the tap that stopped again, after the notifications", 20_000);
  find((n) => n.text === again, "再感應一次, after the notifications");
  // NFC turned off: no PIN goes, the tap is made again.
  handed = pinsHanded;
  press(again);
  await hold(nfc("off"));
  await waitText(say("app_stops.nfc_off_tap"), "用自然人憑證簽署: the sentence for NFC turned off", 20_000);
  shows(wholeScreen(), "用自然人憑證簽署, NFC turned off,", [say("app_read.nfc_settings"), again]);
  press(again);
  await hold(otherCard);
  await waitText(say("app_stops.other_card"), "用自然人憑證簽署: the sentence for another card, at the tap made again", 20_000);
  check(pinsHanded === handed, "with NFC off, and with another card, no PIN was handed over");
  // The card leaves while the PIN is on its way again; it took this PIN before, so the PIN is kept.
  press(again);
  await hold(leaving("pin"));
  await waitText(say("app_stops.dropped_pin_kept"), "a PIN the card took before is kept when the card leaves as it is sent", 20_000);
  press(again);
  await tap();
  await waitText(say("app_sign.confirm_title"), "the confirmation, with the PIN typed once since it was last dropped", 120_000);
  check(pinsHanded === handed + 2, "the PIN in memory was handed to the card at each tap made again");

  // More than 5 minutes since the tap without the confirmation: the signatures are dropped, back to the home screen,
  // which says why. No PIN is on the phone by then, and the sentence does not speak of one.
  const later = clockFromHere();
  later(6 * 60);
  await waitText(say("app_before.confirm_idle"), "the home screen with the sentence of a confirmation not pressed in 5 minutes", 20_000);
  {
    const nodes = visible();
    const top = (text: string): number => nodes.find((n) => n.text === text)?.top ?? Number.NaN;
    check(top(say("app_before.confirm_idle")) < homeTop(nodes), "the home screen, after the 5 minutes: the sentence is above everything of it");
  }
  shot("step-1-idle");
  later(0);
  await getToSign();
  check(field("pin").text === "", "after the 5 minutes: the PIN is typed again");
  await pinAndTap();
  await waitText(say("app_sign.confirm_title"), "the confirmation", 120_000);

  // In the background and back within the 5 minutes: the confirmation as it was left.
  await awayAndBack();
  await waitText(say("app_sign.confirm_title"), "the confirmation again, after the background", 20_000);
  check(!textsOf(visible()).includes(say("app_before.confirm_idle")), "the confirmation, back within the 5 minutes: nothing dropped");

  // The app ended by the system, with the card's signatures in memory: from the home screen, with nothing said.
  emulator.shell(`am force-stop ${APP}`);
  emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await atHome("the home screen, after the app was ended", 20_000);
  check(!textsOf(visible()).includes(say("app_before.confirm_idle")), "the app ended and opened again: the home screen, without a sentence of the 5 minutes");
  check(waitingTaps.length === 0, "the app ended and opened again: it waits for no card");
  check(recordsSent() === sent, "none of the interruptions sent a record");
  taps = 0;
}

/** The emulator's clock from now on: so many seconds after where it would be, 0 to put it right. The back end's is left as it is. */
function clockFromHere(): (seconds: number) => void {
  const [at, since] = [emulatorNow(), Date.now()];
  return (seconds) => void emulator.shell(`date @${at + seconds + Math.round((Date.now() - since) / 1000)}`);
}

/**
 * The PIN has no clock of its own (issue #947): an hour later it is still in its field, and the card takes it. The signatures have 5 minutes
 * ([interruptions], [anotherListTooLate]). The system's back does nothing while a tap is prepared. Then two presses that are none.
 */
async function noClockOfThePin(): Promise<void> {
  console.log("\nthe PIN an hour in its field, and presses that are none");
  const sent = recordsSent();
  const challenges = "POST /api/v1/challenges";
  const handed = pinsHanded;
  await getToSign();
  const later = clockFromHere();
  typePin();
  later(60 * 60);
  await sleep(3_000);
  check(visible().some(signButton) && field("pin").text.length === PIN.length, "the PIN an hour in its field: still there");

  // The system's back while the tap is prepared: the challenge of the start is too old, and another is asked for before the panel opens.
  const go = holdAnswer(challenges);
  const challengesBefore = asked.get(challenges) ?? 0;
  pressSign();
  check(await waitUntil(() => (asked.get(challenges) ?? 0) === challengesBefore + 1, 20_000), "a challenge too old: another is asked for before the tap");
  emulator.shell("input keyevent KEYCODE_BACK");
  await sleep(1_500);
  check(textsOf(visible()).includes(SIGN) && !visible().some(signButton) && waitingTaps.length === 0, "the system's back while the tap is prepared: still the same screen, no panel yet");
  go();
  await waitText(PANEL, "the panel, the challenge answered", 20_000);
  await tap();
  await waitText(say("app_sign.confirm_title"), "the confirmation", 120_000);
  const confirm = field("declare");

  // 下一步 pressed twice on the accounts: the second press is where the confirmation's button comes up. It sends nothing. How far
  // apart the two presses are is the emulator's; they are made where it is quick enough for a person's.
  press(say("common.back"));
  const next = await waitText(say("common.next"), "the accounts as the card has them, from the confirmation", 10_000);
  const twice = (a: { x: number; y: number }, b: { x: number; y: number }): number => {
    const [from, to] = emulator.shell(`input tap ${a.x} ${a.y}; date +%s%N; input tap ${b.x} ${b.y}; date +%s%N`).trim().split("\n").map((n) => Number(BigInt(n.trim()) / 1_000_000n));
    return to! - from!;
  };
  // On the title, which takes no press.
  const title = find((n) => /^第 \d+ 步/.test(n.text), "the accounts' step");
  let apart = Number.POSITIVE_INFINITY;
  for (let i = 0; i < 20 && apart > 350; i++) apart = twice(title, title);
  apart = twice(next, confirm);
  await sleep(2_000);
  check(apart < 600 && textsOf(visible()).includes(say("app_sign.confirm_title")) && recordsSent() === sent, `下一步 pressed twice, ${apart} ms apart, the second on the confirmation's button: still the confirmation, and no record was sent`);
  press(say("common.cancel"));
  await atHome("the home screen, after 取消", 20_000);
  later(0);
  check(recordsSent() === sent && pinsHanded === handed + 1, "the PIN an hour in its field: no record was sent, and the PIN was handed to a card once");
  taps = 0;
}

/**
 * The app left or the phone locked with a PIN on it (issue #947): the PIN is gone when the app is back, and the card proof goes on with it
 * typed again. What counts as leaving is in android/README.md, "什麼算離開 app"; the place of the accounts is [anotherListTooLate]'s.
 */
async function leavingTheApp(): Promise<void> {
  console.log("\nthe app left with a PIN on the phone");
  const sent = recordsSent();
  const handed = pinsHanded;
  const front = `am start -n ${APP}/tw.iamreal.app.MainActivity`;
  const empty = async (where: string): Promise<void> => {
    await atSign(`${where}: the PIN's field again`);
    hideKeyboard();
    const s = textsOf(visible());
    check(field("pin").text === "" && !s.some((t) => t.includes("PIN 碼還在")), `${where}: the PIN's field is empty, to be typed again, and nothing says it is still there`);
    check(waitingTaps.length === 0 && !s.includes(PANEL), `${where}: no panel, and the app waits for no card`);
  };
  // Not left: another app beside it on a split screen (3 is the half above, 4 the one below), touched and left again.
  const settings = "com.android.settings";
  emulator.shell(`am force-stop ${APP}; am force-stop ${settings}`);
  emulator.shell(`am start --windowingMode 3 -n ${APP}/tw.iamreal.app.MainActivity`);
  await sleep(2_000);
  emulator.shell("am start --windowingMode 4 -a android.settings.SETTINGS");
  await sleep(2_000);
  // The app has most of it: the buttons are where they can be pressed without the screen scrolled.
  emulator.shell("am stack resize-docked-stack 0 0 1080 1750 0 0 1080 1750");
  await sleep(1_000);
  // What is on the screen is read of the app touched last: the status bar's height, above everything that takes a press.
  const touchTheApp = async (): Promise<void> => {
    emulator.shell("input tap 540 80");
    await sleep(1_000);
  };
  await touchTheApp();
  await atHome("the home screen, on half of a split screen", 20_000);
  await getToSign();
  typePin();
  const beside = (): string => emulator.shell("dumpsys window | grep mCurrentFocus");
  emulator.shell(`am start --windowingMode 4 -a android.settings.DATE_SETTINGS`);
  await sleep(1_500);
  check(beside().includes(settings), "a split screen: the other app has the focus");
  await touchTheApp();
  check(field("pin").text.length === PIN.length, "a split screen, the other app used: the PIN is in its field");
  emulator.shell(`am force-stop ${APP}; am force-stop ${settings}`);
  emulator.shell(front);
  await atHome("the home screen, on the whole screen again", 20_000);

  // Nor the system's notifications over it.
  await getToSign();
  typePin();
  await shadeDownAndUp();
  check(field("pin").text.length === PIN.length, "the notifications pulled down and put away: the PIN is in its field");

  // Left.
  const ways: [string, () => Promise<void>][] = [
    ["the home screen and back", awayAndBack],
    [
      "the system's NFC settings and back",
      async () => {
        emulator.shell("am start -a android.settings.NFC_SETTINGS || am start -a android.settings.WIRELESS_SETTINGS");
        await sleep(2_000);
        emulator.shell(front);
        await sleep(1_000);
      },
    ],
    [
      "the phone locked and unlocked",
      async () => {
        emulator.shell("input keyevent KEYCODE_SLEEP");
        await sleep(2_000);
        emulator.shell("input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard");
        await sleep(1_500);
      },
    ],
  ];
  for (const [way, leave] of ways) {
    if (field("pin").text === "") typePin();
    check(field("pin").text.length === PIN.length, `before ${way}: the PIN is in its field`);
    await leave();
    await empty(way);
  }

  // While the panel waits for a card.
  typePin();
  pressSign();
  await waitText(PANEL, "the panel of the tap");
  await awayAndBack();
  await empty("the app left while the panel waits for a card");
  check(pinsHanded === handed, "the app left: no PIN was handed to a card");

  // Kept for the tap again, with the sentence that says so.
  await pinAndTap(leaving("signing"));
  await waitText(say("app_stops.dropped_pin_kept"), "用自然人憑證簽署: the sentence for a card that left after the PIN", 20_000);
  await awayAndBack();
  await empty("the app left with the PIN kept for 再感應一次");
  check(pinsHanded === handed + 1, "the app left with the PIN kept: handed to a card once, before");

  // The tap being prepared: the challenge of the start is too old, and another is asked for.
  const challenges = "POST /api/v1/challenges";
  const later = clockFromHere();
  later(3 * 60 + 30);
  typePin();
  const answer = holdAnswer(challenges);
  const challengesBefore = asked.get(challenges) ?? 0;
  pressSign();
  check(await waitUntil(() => (asked.get(challenges) ?? 0) === challengesBefore + 1, 20_000), "a challenge too old: another is asked for before the tap");
  emulator.shell("input keyevent KEYCODE_HOME");
  await sleep(1_500);
  emulator.shell(front);
  answer();
  await empty("the app left while the tap is prepared");
  check(pinsHanded === handed + 1, "the app left while the tap is prepared: no PIN was handed to a card");
  later(0);

  // The card's state asked for while the app is left: the card has signed, and the confirmation needs no PIN.
  const states = "POST /api/v1/card-state";
  const go = holdAnswer(states);
  const before = asked.get(states) ?? 0;
  await pinAndTap();
  check(await waitUntil(() => (asked.get(states) ?? 0) === before + 1, 60_000), "the card signed, and its state is asked for");
  await awayAndBack();
  go();
  await waitText(say("app_sign.confirm_title"), "the app left while the card's state is asked for: the confirmation", 60_000);
  press(say("common.cancel"));
  await atHome("the home screen, after 取消", 20_000);
  check(recordsSent() === sent && pinsHanded === handed + 2, "the app left: no record was sent, and the PIN was handed to a card at the two taps that had one");
  taps = 0;
}

/** Android's store, as the copy's {store} (design/copy/card-proof.md). */
const STORE = "Google Play";
const STORE_PAGE = "dat=https://play.google.com/store/apps/details?id=tw.iamreal.app";

/**
 * The minimum app version and a phone without NFC (issue #171; ADR-0035; design/copy/card-proof.md, "1. 開始之前", app). The fake
 * build is build 2,000,000, as the development build (app/build.gradle.kts, buildNumbers); the test writes the `min_app` the app
 * is given, one above it.
 */
async function oldVersionAndNoNfc(): Promise<void> {
  console.log("\nthe minimum app version, a config that cannot be read or does not come, a phone without NFC");
  const bound = (from: string): { value: unknown } => ({ value: { android: { build: 2_000_001, from }, ios: { build: 1, from: today } } });
  const soon = say("app_before.update_soon", { min_app_from: tomorrow, store: STORE });
  const update = say("app_before.update", { store: STORE });
  const domain = `127.0.0.1:${DEVICE_PORT}`;
  await atHome("the home screen");
  check(!textsOf(visible()).includes(update), "the home screen, a build the config takes: nothing about updating");

  // Older than the minimum, before its start date: said above the home screen, and the card proof goes on.
  minApp = bound(tomorrow);
  await awayAndBack();
  await waitText(soon, "the home screen with the sentence of the minimum version", 20_000);
  {
    const nodes = visible();
    const top = (text: string): number => nodes.find((n) => n.text === text)?.top ?? Number.NaN;
    check(top(soon) < homeTop(nodes), "the home screen, before the start date: the sentence is above everything of it");
    shows(wholeScreen(), "the home screen, before the start date,", [soon, update, HOME_TITLE, HOME_GET]);
  }
  shot("step-1-update-soon");
  press(update);
  await sleep(2_000);
  check(onTop().includes(STORE_PAGE), "the home screen, before the start date: the button opens the app's page of Google Play outside the app");
  await backHome();

  // The start date comes with the home screen on the screen: the start stops before a PIN is asked for, and the home screen is replaced.
  const before = emulatorNow();
  const started = Date.now();
  emulator.shell(`date @${Math.floor(Date.parse(`${tomorrow}T00:00:30+08:00`) / 1000)}`);
  startFromHome();
  await waitText(say("app_before.too_old_title"), "the screen in place of the home screen, from the start", 20_000);
  emulator.shell(`date @${before + Math.round((Date.now() - started) / 1000)}`);
  await awayAndBack();
  await waitText(soon, "the home screen again, the clock back before the start date", 20_000);

  // The start date comes after the PIN was typed: the tap is not made.
  await getToSign();
  typePin();
  {
    const at = emulatorNow();
    const since = Date.now();
    const handedBefore = pinsHanded;
    emulator.shell(`date @${Math.floor(Date.parse(`${tomorrow}T00:00:30+08:00`) / 1000)}`);
    pressSign();
    await waitText(say("app_before.too_old_title"), "the screen in place of the home screen, from the signing", 20_000);
    check(waitingTaps.length === 0 && pinsHanded === handedBefore, "from the start date: the signing stops before it waits for a card, no PIN handed over");
    emulator.shell(`date @${at + Math.round((Date.now() - since) / 1000)}`);
  }
  await awayAndBack();
  await waitText(soon, "the home screen again, the clock back before the start date", 20_000);

  // From the start date on: the home screen is replaced, nothing of a card proof can be reached.
  minApp = bound(today);
  await awayAndBack();
  await waitText(say("app_before.too_old_title"), "the screen in place of the home screen", 20_000);
  {
    const s = wholeScreen();
    shows(s, "an old version", [say("app_before.too_old", { min_app_from: today }), say("app_before.nothing_sent"), update, say("app_before.or_reader", { domain })]);
    check(![HOME_TITLE, HOME_GET, HOME_UPDATE, say("app_sign.card_start")].some((x) => s.includes(x)), "an old version: no step, no 下一步");
  }
  shot("step-1-too-old");
  press(update);
  await sleep(2_000);
  check(onTop().includes(STORE_PAGE), "an old version: the button opens the app's page of Google Play outside the app");
  emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await waitText(say("app_before.too_old_title"), "the app again, still replaced", 20_000);

  // A minimum version the app cannot read: the home screen as usual, and the start stops, as for any config it cannot read: it says so
  // above the home screen, and no PIN was asked for.
  const startStopped = async (sentence: string, what: string, ms: number): Promise<void> => {
    const said = await waitNode((n) => n.text.startsWith(sentence), `the home screen: the sentence for ${what}`, ms);
    const nodes = visible();
    check(said.top < homeTop(nodes) && !anyStep(textsOf(nodes)) && waitingTaps.length === 0, `${what}: said above the home screen, and no step was begun`);
  };
  minApp = { value: "2" };
  await awayAndBack();
  await atHome("the home screen, with a minimum version that cannot be read", 20_000);
  startFromHome();
  await startStopped(say("stops.server_unreadable", { code: "malformed_response" }), "a minimum version that cannot be read", 20_000);
  // A config that does not come.
  minApp = "unanswered";
  startFromHome();
  await startStopped(say("stops.server_unreadable", { code: "network" }), "a config that does not come", 40_000);
  // The back end's own again: the first screen. Its 取消: the home screen.
  minApp = undefined;
  startFromHome();
  await waitNode((n) => n.id === "card-start", "感應卡片, with the back end's own config", 20_000);
  press(say("common.cancel"));
  await atHome("the home screen");

  // The phone's NFC turned off: said on the first screen, in place of its button. Back with it on, the button is there.
  phoneNfcOn = false;
  startFromHome();
  await waitText(say("app_stops.nfc_off"), "感應卡片, NFC turned off", 20_000);
  {
    const nodes = visible();
    shows(textsOf(nodes), "感應卡片, NFC turned off,", [CARD_STEP, say("app_read.nfc_settings"), say("common.cancel")]);
    check(!nodes.some((n) => n.id === "card-start"), "感應卡片, NFC turned off: no 開始感應");
  }
  shot("step-card-nfc-off");
  phoneNfcOn = true;
  await awayAndBack();
  await waitNode((n) => n.id === "card-start", "感應卡片, back with NFC on", 10_000);
  check(!textsOf(visible()).includes(say("app_stops.nfc_off")), "感應卡片, back with NFC on: nothing about NFC");
  // Turned off since the card was read: said where the PIN is, before it is typed.
  await firstTap();
  await waitNode((n) => n.id === "card-name", "the card read", 60_000);
  phoneNfcOn = false;
  await accountToSign();
  {
    const s = textsOf(visible());
    check(s.includes(say("app_pin.nfc_off")) && s.includes(say("app_read.nfc_settings")) && !visible().some(signButton), "用自然人憑證簽署, NFC turned off: said under the PIN's field, the settings in place of the button");
  }
  phoneNfcOn = true;
  await awayAndBack();
  await atSign("用自然人憑證簽署, back with NFC on");
  press(say("common.cancel"));
  await atHome("the home screen");

  // A phone whose NFC is not there when the card is asked for: the home screen is replaced.
  startFromHome();
  await firstTap(nfc("none"));
  await waitText(say("app_before.no_nfc_title"), "the screen in place of the home screen, from 感應卡片", 20_000);
  // The app sends its counts one after the other, off the card proof's way: its stop is let arrive before the app is ended below.
  for (let i = 0; i < 100 && !countsSent.some((c) => c.event === "stop" && c.reason === "no_nfc"); i++) await sleep(100);
  // A phone without NFC, as the app opens.
  phoneHasNfc = false;
  emulator.shell(`am force-stop ${APP}`);
  emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await waitText(say("app_before.no_nfc_title"), "the screen in place of the home screen, as the app opens", 20_000);
  {
    const s = wholeScreen();
    shows(s, "a phone without NFC", [say("app_before.no_nfc"), say("app_before.no_nfc_reader", { domain })]);
    check(![HOME_TITLE, HOME_GET, HOME_UPDATE, say("app_sign.card_start")].some((x) => s.includes(x)), "a phone without NFC: no step, no 下一步");
  }
  shot("step-1-no-nfc");
  // The site's name is the link to it: the one way left.
  emulator.tap(find((n) => n.id === "open-site", "the site's name"));
  await sleep(2_000);
  check(onTop().includes(`dat=http://${SITE}`), "a phone without NFC: the site's name opens the site in the browser");
  phoneHasNfc = true;
  emulator.shell(`am force-stop ${APP}`);
  emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await atHome("the home screen, on a phone with NFC", 20_000);
  taps = 0;
}

// 4½. The feedback form (#618) -------------------------------------------------------

/**
 * The pictures the test chooses, on the emulator where the system's choice of files lists them (its Downloads): the
 * photo that is sent, a tall one, and noise that takes the app a while to make anew.
 */
const PHOTO_FILE = "iamreal-photo.jpg";
const TALL_FILE = "iamreal-tall.jpg";
const NOISE_FILES = ["iamreal-noise-1.png", "iamreal-noise-2.png"];
/** Named a PNG, which it is not: it cannot be attached. */
const NOT_PICTURE_FILE = "iamreal-not-a-picture.png";

/**
 * Chooses `files` in the system's choice of files (Android 10 has no photo picker), from 選擇截圖: one with a tap; several
 * with a long press on the first, a tap on each of the others, then its SELECT.
 */
async function choose(files: string[]): Promise<void> {
  press(app("feedback.pick"));
  // It opens where it was left: its recent images (which do not list a file pushed by adb), or its Downloads.
  const isFile = (file: string) => (n: Node): boolean => n.description.startsWith(`${file},`);
  const opened = await waitNode((n) => isFile(files[0]!)(n) || n.description === "Show roots", "the system's choice of files");
  if (!isFile(files[0]!)(opened)) {
    await sleep(1_000);
    if (!visible().some(isFile(files[0]!))) {
      emulator.tap(opened);
      emulator.tap(await waitText("Downloads", "its Downloads"));
    }
  }
  const [first, ...others] = files;
  if (others.length === 0) {
    emulator.tap(await waitNode(isFile(first!), `${first} in its Downloads`));
    return;
  }
  emulator.longPress(await waitNode(isFile(first!), `${first} in its Downloads`));
  await waitText("1 selected", "the first file selected", 10_000);
  for (const file of others) emulator.tap(await waitNode(isFile(file), `${file} in its Downloads`));
  await waitText(`${files.length} selected`, `the ${files.length} files selected`, 10_000);
  emulator.tap(await waitText("SELECT", "its SELECT", 10_000));
}

/** The soft grey of a cell (`--soft`), and the grey of the test's photos. */
const SOFT: [number, number, number] = [0xf6, 0xf7, 0xf7];
const GREY: [number, number, number] = [128, 128, 128];
const near = (a: [number, number, number], b: [number, number, number]): boolean => a.every((v, i) => Math.abs(v - b[i]!) <= 12);

/** What a thumbnail shows: a grey photo, wide or tall, as the screen shows it, or something else (the noise). */
function shape(n: Node): "wide" | "tall" | "other" {
  const px = emulator.pixels();
  const inset = Math.round((n.right - n.left) * 0.04);
  if (!near(px.at(n.x, n.y), GREY)) return "other";
  if (near(px.at(n.x, n.top + inset), SOFT)) return "wide";
  if (near(px.at(n.left + inset, n.y), SOFT)) return "tall";
  return "other";
}

/**
 * The thumbnail of a grey photo, `wide` or tall, as the screen shows it: the whole photo as large as fits in the square,
 * its middle and both its ends grey, the cell's soft grey on the two sides it does not fill (design/copy/feedback.md,
 * "選好的截圖").
 */
function fitted(n: Node, wide: boolean, what: string): void {
  const px = emulator.pixels();
  const side = n.right - n.left;
  const inset = Math.round(side * 0.04);
  const middle = px.at(n.x, n.y);
  const ends = wide ? [px.at(n.left + inset, n.y), px.at(n.right - inset, n.y)] : [px.at(n.x, n.top + inset), px.at(n.x, n.bottom - inset)];
  const sides = wide ? [px.at(n.x, n.top + inset), px.at(n.x, n.bottom - inset)] : [px.at(n.left + inset, n.y), px.at(n.right - inset, n.y)];
  check(Math.abs(n.bottom - n.top - side) <= 2, `${what}: the thumbnail is a square (${side}×${n.bottom - n.top})`);
  check(near(middle, GREY) && ends.every((p) => near(p, GREY)), `${what}: the photo, whole, from one side of the square to the other (${JSON.stringify([middle, ...ends])})`);
  check(sides.every((p) => near(p, SOFT)), `${what}: the soft grey on the two other sides, nothing cut off (${JSON.stringify(sides)})`);
}

/** The cells' names, as a screen reader reads them, first to last: 截圖 1, 移除截圖 1, …, and 處理中. */
const cellNames = (): string[] =>
  visible()
    .filter((n) => /^feedback-(shot|remove|making)-/.test(n.id))
    // By cell, left to right (移除 is a little wider than its thumbnail), then top to bottom.
    .sort((a, b) => (Math.abs(a.x - b.x) > 20 ? a.x - b.x : a.top - b.top))
    .map((n) => n.description || n.text);

/** A feedback the back end kept, and its screenshots (web/test/app-backend.ts, `GET /__app-test/feedback`). */
interface Kept {
  key: string;
  feedback: Record<string, unknown>;
  screenshots: { type: string; base64: string }[];
}

async function keptFeedback(): Promise<Kept[]> {
  const res = await toBackend("GET", "/__app-test/feedback");
  if (res.status !== 200) throw new Error(`reading the feedback kept: HTTP ${res.status}`);
  return JSON.parse(res.text) as Kept[];
}

/** The form's sentences, as design/copy/app.md has them, top to bottom; the count's and the request ID's apart. */
const FORM = [
  ...["title", "intro", "message", "message_note", "email", "email_note", "screenshots", "pick", "screenshots_note"].map((k) => app(`feedback.${k}`)),
  app("feedback.privacy_line", { privacy: app("feedback.privacy") }),
  app("feedback.send"),
];

/**
 * Slows the app's thread that makes screenshots anew (named `feedback`, made at the first choice), so that a cell is
 * 處理中 for long enough to be read off the screen: that thread at the lowest priority, every core of the emulator kept
 * busy by loops of a priority below the app's other threads, which go on as they were. Gives back what stops it.
 */
function slowMaking(): () => void {
  const pid = emulator.shell(`pidof ${APP}`).trim();
  const tid = emulator.shell(`ps -T -o TID,CMD -p ${pid}`).split("\n").map((l) => l.trim().split(/\s+/)).find((f) => f[1] === "feedback")?.[0];
  if (tid === undefined) throw new Error("the app has no thread named feedback");
  emulator.shell(`renice -n 19 -p ${tid}`);
  const cores = Number(emulator.shell("nproc").trim());
  const loops = emulator.shell(`for i in $(seq ${2 * cores}); do nohup nice -n 5 sh -c 'while :; do :; done' >/dev/null 2>&1 & echo $!; done`).trim().split(/\s+/);
  return () => {
    emulator.shell(`kill ${loops.join(" ")}`);
    emulator.shell(`renice -n -19 -p ${tid}`);
  };
}

/** Waits until `done`, at most `ms`: whether it came. */
async function waitUntil(done: () => boolean, ms = 10_000): Promise<boolean> {
  for (const until = clock() + ms; clock() < until; await sleep(300)) if (done()) return true;
  return done();
}

/** Waits until the screen has a node that `match`es, or stops with what it shows. */
async function waitNode(match: (n: Node) => boolean, what: string, ms = 20_000): Promise<Node> {
  const until = clock() + ms;
  let last: Node[] = [];
  while (clock() < until) {
    await pictures;
    last = visible();
    const found = last.find(match);
    if (found) return found;
    await sleep(300);
  }
  throw new Error(`${what} never came. The screen shows: ${JSON.stringify(textsOf(last))}`);
}

/**
 * What the back end kept of the feedback just sent: the one more than `before` (the keys kept before it; two in the same
 * second are listed by their keys, not by when they came). Checked to be the text, the email and the device's fields only.
 */
async function lastKept(before: Set<string>, where: string, message: string, email: string | null, device: Record<string, string>): Promise<Kept | undefined> {
  const added = (await keptFeedback()).filter((k) => !before.has(k.key));
  if (!check(added.length === 1, `${where}: the back end kept the feedback, one more (${added.length})`)) return undefined;
  const k = added[0]!;
  const f = k.feedback;
  check(JSON.stringify(Object.keys(f).sort()) === JSON.stringify(["device", "email", "message", "received"]), `${where}: what was kept is the time, the text, the email and the device: ${JSON.stringify(Object.keys(f))}`);
  check(f.message === message && f.email === email, `${where}: the text and the email as written: ${JSON.stringify([f.message, f.email])}`);
  const sorted = (o: unknown): string => JSON.stringify(Object.entries(o as Record<string, string>).sort());
  check(sorted(f.device) === sorted(device), `${where}: the device's fields are the counts' (no app version for \`dev\`, its build number): ${JSON.stringify(f.device)}`);
  // No card proof device ID, attempt ID or other ID of 32 hexadecimal digits (ADR-0041, "不和過卡連起來").
  check(!/[0-9a-f]{32}/.test(JSON.stringify(f)), `${where}: no ID of 32 hexadecimal digits in what was kept`);
  return k;
}

/**
 * The feedback form (design/copy/app.md, "意見回饋"): from the settings' 提供回饋, with a large photo with a place and a
 * camera in its EXIF, chosen in the system's choice of files (Android 10 has no photo picker); and from a card proof that
 * stopped at step 3 with an error and a request ID, its 回報問題, with that ID as the text's first line. Each is sent to
 * the back end, which keeps it. Starts and ends at the home screen.
 */
async function feedbackForms(): Promise<void> {
  console.log("\nthe feedback form: from the settings with a photo, and from a card proof that stopped with a request ID");
  const keys = async (): Promise<Set<string>> => new Set((await keptFeedback()).map((k) => k.key));
  const keptBefore = await keys();
  const release = emulator.shell("getprop ro.build.version.release").trim();
  const model = emulator.shell("getprop ro.product.model").trim();
  // The fake build's version, `dev`, is no version and is left out; its build number, the development build's, is sent (docs/api/feedback.md, "A build number").
  const device = { client: "android", os_version: release, app_build: DEV_BUILD, model };
  const big = photo(4000, 3000, 25.0478, 121.5319);
  check(holds(big, "Exif") && holds(big, PHOTO_CAMERA) && jpegMarkers(big).includes(0xe1) && jpegSize(big).width === 4000, "the photo chosen has a place and a camera in its EXIF, and is 4,000 pixels wide");
  mkdirSync(out, { recursive: true });
  const noise = noisePng(4000, 4000);
  for (const [file, bytes] of [[PHOTO_FILE, big], [TALL_FILE, photo(1200, 2000, 25.0478, 121.5319)], ...NOISE_FILES.map((f) => [f, noise] as const), [NOT_PICTURE_FILE, new TextEncoder().encode("not a picture")] as const] as const) {
    writeFileSync(join(out, file), bytes);
    emulator.adb("push", join(out, file), `/sdcard/Download/${file}`);
    emulator.shell(`am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/${file}`);
  }

  // From the settings.
  await atHome("the home screen");
  await pressBar(app("settings.open"));
  await waitText(app("settings.back"), "the settings");
  {
    const s = wholeScreen();
    check(![app("settings.proof"), app("settings.switch_account"), app("settings.forget")].some((r) => s.includes(r)), "the settings without an island proof kept have none of its rows");
  }
  press(app("settings.feedback"));
  await waitText(app("feedback.title"), "the feedback form, from the settings", 10_000);
  shot("feedback");
  {
    const s = wholeScreen();
    shows(s, "the feedback form", [...FORM, app("feedback.count", { count: 0 })]);
    // What is sent of the phone is not listed: the privacy page says it (app.md, "意見回饋").
    check(!s.includes(model), `the feedback form: the phone's model is not shown (${model})`);
    check(!s.includes(app("feedback.request_note")), "the feedback form, from the settings: no sentence of a request ID");
    check(field("feedback-message").text === "", "the feedback form, from the settings: the box is empty");
    check(!field("feedback-send").enabled, "the feedback form: nothing written, 送出 cannot be pressed");
  }
  // Written first: then 送出 cannot be pressed only for a screenshot 處理中.
  const MESSAGE = "step_3_keeps_turning";
  emulator.tap(field("feedback-message"));
  emulator.type(MESSAGE);
  // The keyboard down first: with it up, the email's field can be behind it, and a swipe to scroll lands on the keyboard.
  hideKeyboard();
  check(field("feedback-send").enabled, "written: 送出 can be pressed");
  // One that cannot be attached: its cell goes, and the sentence of why is above 送出 (design/copy/feedback.md, "附上截圖時").
  await choose([NOT_PICTURE_FILE]);
  await waitText(app("feedback.screenshot_type"), "the sentence of a file that is not a picture", 20_000);
  check(cellNames().length === 0, `a file that is not a picture: no cell (${JSON.stringify(cellNames())})`);
  // The screenshots chosen (design/copy/feedback.md, "選好的截圖"): first three at once, the two noises and the tall photo.
  // A cell each, in the order chosen, 處理中 until it is made anew, each in turn. A noise takes the app a while, and the
  // third cell waits for both: 處理中, no 移除, one of the three (選擇截圖 cannot be pressed), and 送出 cannot be pressed.
  const named = (n: number): string[] => [app("feedback.screenshot", { number: n }), app("feedback.remove_screenshot", { number: n })];
  // From the bottom of the form, so that 送出 is near the cells.
  wholeScreen();
  const fast = slowMaking();
  try {
    await choose([...NOISE_FILES, TALL_FILE]);
    let v = visible();
    check(!textsOf(v).includes(app("feedback.screenshot_type")), "chosen again: the sentence goes");
    for (const until = clock() + 10_000; !v.some((n) => n.id === "feedback-making-3") && clock() < until; ) v = visible();
    check(v.some((n) => n.id === "feedback-making-3" && n.text === app("feedback.making")), `the third cell says 處理中 (${JSON.stringify(textsOf(v))})`);
    check(v.some((n) => n.id === "feedback-making-3") && !v.some((n) => n.id === "feedback-remove-3"), "a cell 處理中 has no 移除");
    // While it is 處理中: from the same reading of the screen, or found below it.
    const send = v.find((n) => n.id === "feedback-send") ?? field("feedback-send");
    const pick = v.find((n) => n.id === "feedback-pick") ?? field("feedback-pick");
    // Found again after them (find() scrolls to it, or stops the test when it is gone): they were read while it was 處理中.
    field("feedback-making-3");
    check(send !== undefined && !send.enabled, `a screenshot 處理中: 送出 cannot be pressed (${send === undefined ? "not on the screen" : send.enabled ? "enabled" : "disabled"})`);
    check(pick !== undefined && !pick.enabled, `three cells, one of them 處理中: 選擇截圖 cannot be pressed (${pick === undefined ? "not on the screen" : pick.enabled ? "enabled" : "disabled"})`);
  } finally {
    fast();
  }
  for (const n of [1, 2, 3]) await waitNode((m) => m.description === app("feedback.screenshot", { number: n }), `the thumbnail of cell ${n}`, 60_000);
  check(field("feedback-send").enabled, "every screenshot made anew: 送出 can be pressed");
  /** What each cell's thumbnail shows, first to last: the test knows the screenshots by it. */
  const shapes = (count: number): string[] => [...Array(count).keys()].map((i) => shape(field(`feedback-shot-${i + 1}`)));
  /** Each thumbnail of a photo, whole in its square. */
  const allFitted = (order: string[], when: string): void => {
    for (const [i, kind] of order.entries()) if (kind !== "other") fitted(field(`feedback-shot-${i + 1}`), kind === "wide", `${when}, the ${kind} photo, cell ${i + 1}`);
  };
  {
    check(JSON.stringify(cellNames()) === JSON.stringify([1, 2, 3].flatMap(named)), `three cells, read as 截圖 1 to 3 and 移除截圖 1 to 3 (${JSON.stringify(cellNames())})`);
    check(field("feedback-remove-1").text === app("feedback.remove"), "移除 says 移除");
    const cells = [1, 2, 3].map((n) => field(`feedback-shot-${n}`));
    const within2px = (a: number, b: number): boolean => Math.abs(a - b) <= 2;
    check(cells.every((c) => within2px(c.top, cells[0]!.top) && within2px(c.right - c.left, cells[0]!.right - cells[0]!.left)), `the three cells are in one row, of one size (${JSON.stringify(cells.map((c) => [c.left, c.top, c.right, c.bottom]))})`);
    check(!field("feedback-pick").enabled, "three screenshots: 選擇截圖 cannot be pressed");
    const order = shapes(3);
    check(JSON.stringify(order) === JSON.stringify(["other", "other", "tall"]), `in the order chosen: the two noises, then the tall photo (${JSON.stringify(order)})`);
    allFitted(order, "three chosen at once");
  }
  // 移除 the first: those after it move up and are numbered again; the focus goes to 選擇截圖, which can be pressed again.
  emulator.tap(field("feedback-remove-1"));
  await waitNode((n) => n.id === "feedback-pick" && n.enabled, "選擇截圖, after 移除", 10_000);
  check(JSON.stringify(cellNames()) === JSON.stringify([1, 2].flatMap(named)), `移除 the first: two cells, numbered again (${JSON.stringify(cellNames())})`);
  check(field("feedback-pick").focused, "移除: the focus is on 選擇截圖");
  check(JSON.stringify(shapes(2)) === JSON.stringify(["other", "tall"]), `移除 the first: the other noise and the tall photo are left (${JSON.stringify(shapes(2))})`);
  // One more, the photo that is sent: after the others.
  await choose([PHOTO_FILE]);
  await waitNode((m) => m.description === app("feedback.screenshot", { number: 3 }), "the photo's thumbnail, cell 3", 60_000);
  shot("feedback-screenshots");
  {
    const order = shapes(3);
    check(JSON.stringify(order) === JSON.stringify(["other", "tall", "wide"]), `one more: after the others (${JSON.stringify(order)})`);
    allFitted(order, "one more");
    const s = wholeScreen();
    check(![PHOTO_FILE, TALL_FILE, ...NOISE_FILES].some((f) => s.some((t) => t.includes(f))), "the form does not show the files' names");
  }
  // 移除 the one in the middle, then the first: the photo that is sent is the one left, 截圖 1.
  emulator.tap(field("feedback-remove-2"));
  await waitUntil(() => cellNames().length === 4);
  check(JSON.stringify(cellNames()) === JSON.stringify([1, 2].flatMap(named)) && JSON.stringify(shapes(2)) === JSON.stringify(["other", "wide"]), `移除 the middle one: the noise and the photo, numbered again (${JSON.stringify(cellNames())})`);
  emulator.tap(field("feedback-remove-1"));
  await waitUntil(() => cellNames().length === 2);
  check(JSON.stringify(cellNames()) === JSON.stringify(named(1)), `移除 the first: one cell, 截圖 1 (${JSON.stringify(cellNames())})`);
  allFitted(shapes(1), "the one left");
  check(JSON.stringify(shapes(1)) === JSON.stringify(["wide"]), "the one left is the photo that is sent");
  // An email not in its form is said before sending.
  emulator.tap(field("feedback-email"));
  emulator.type("alice");
  hideKeyboard();
  check(field("feedback-count").text === app("feedback.count", { count: MESSAGE.length }), `the count is the text's: ${field("feedback-count").text}`);
  press(app("feedback.send"));
  await waitText(app("feedback.email_invalid"), "the sentence of an email not in its form", 10_000);
  check((await keys()).size === keptBefore.size, "an email not in its form: nothing sent");
  emulator.tap(field("feedback-email"));
  emulator.type("@example.com");
  hideKeyboard();
  press(app("feedback.send"));
  await waitText(app("feedback.received"), "收到了, after 送出", 30_000);
  shot("feedback-received");
  check(!textsOf(visible()).includes(app("feedback.send")), "received: the form is replaced by the one sentence");
  const fromSettings = await lastKept(keptBefore, "from the settings", MESSAGE, "alice@example.com", device);
  if (fromSettings !== undefined && check(fromSettings.screenshots.length === 1, `one screenshot kept: ${fromSettings.screenshots.length}`)) {
    const kept = Buffer.from(fromSettings.screenshots[0]!.base64, "base64");
    const size = jpegSize(kept);
    check(fromSettings.screenshots[0]!.type === "image/jpeg" && kept[0] === 0xff && kept[1] === 0xd8, "the screenshot kept is a JPEG");
    check(!jpegMarkers(kept).includes(0xe1) && !holds(kept, "Exif") && !holds(kept, PHOTO_CAMERA), `the screenshot kept has no EXIF, neither the place nor the camera (its segments: ${jpegMarkers(kept).map((m) => m.toString(16)).join(" ")})`);
    check(size.width === 2000 && size.height === 1500 && kept.length <= 1_048_576, `the screenshot kept is 2,000 pixels on its long side, and 1 MiB at most: ${size.width}×${size.height}, ${kept.length} bytes`);
  }
  // 返回: the settings; 返回: the home screen.
  await pressBar(app("settings.back"));
  await waitText(app("settings.feedback"), "the settings, after 返回", 10_000);
  await pressBar(app("settings.back"));
  await atHome("the home screen, after 返回", 10_000);

  // From a card proof that stopped: 感應卡片's card state answered with an error, with a request ID.
  const REQUEST_ID = "3f9c2a7e5b1d4c80";
  await getToSign();
  // The app does not keep the system from taking a picture of the screen, even of the PIN's step (ADR-0041).
  {
    const ours = emulator.shell("dumpsys window windows").split(/\n(?=  Window #)/).filter((w) => w.includes(`${APP}/tw.iamreal.app.MainActivity`));
    check(ours.length > 0 && ours.every((w) => /\bfl=/.test(w) && !/\bSECURE\b/.test(w)), "the PIN's step: the app's window is not FLAG_SECURE, so a screenshot can be taken");
  }
  failNext.set("POST /api/v1/card-state", { status: 500, code: "internal", requestId: REQUEST_ID });
  await pinAndTap();
  const idLine = say("stops.request_id", { request_id: REQUEST_ID });
  await waitText(idLine, "感應卡片: the request ID of the card state that failed", 60_000);
  shot("feedback-from-stop");
  {
    const s = wholeScreen();
    const at = (t: string): number => s.indexOf(t);
    shows(s, "感應卡片, the card state failed,", [say("stops.server_unreadable", { code: "internal" }), idLine, say("stops.report"), say("app_read.pin_again")]);
    check(at(say("stops.server_unreadable", { code: "internal" })) < at(idLine) && at(idLine) < at(say("stops.report")) && at(say("stops.report")) < at(say("app_read.pin_again")), "感應卡片: the sentence, the request ID, 回報問題, then the button");
  }
  press(say("stops.report"));
  await waitText(app("feedback.title"), "the feedback form, from 回報問題", 10_000);
  const first = `${app("feedback.request_line", { request_id: REQUEST_ID })}\n\n`;
  {
    const s = wholeScreen();
    shows(s, "the feedback form, from 回報問題,", [app("feedback.request_note")]);
    check(field("feedback-message").text.startsWith(app("feedback.request_line", { request_id: REQUEST_ID })), `the text's first line is the request ID: ${JSON.stringify(field("feedback-message").text)}`);
  }
  hideKeyboard();
  const keptThen = await keys();
  press(app("feedback.send"));
  await waitText(app("feedback.received"), "收到了, from 回報問題", 30_000);
  // The request ID is in the text only: what was kept has no other member, no other ID.
  await lastKept(keptThen, "from 回報問題", first, null, device);
  // 返回: 感應卡片 as it stopped. The system's back: from the beginning, then the home screen.
  await pressBar(app("settings.back"));
  await waitText(idLine, "感應卡片 as it stopped, after 返回", 10_000);
  emulator.shell("input keyevent KEYCODE_BACK");
  await waitNode((n) => n.id === "card-start", "感應卡片, after the system's back", 20_000);
  emulator.shell("input keyevent KEYCODE_BACK");
  await atHome("the home screen, after the system's back", 10_000);
}

// 4¾. The home screen with an island proof (#731) ----------------------------------------

/** The files of the island proof the phone keeps (ADR-0016): its public content, and the card's image when the server drew one. */
const KEPT_PREFS = `/data/data/${APP}/shared_prefs/island_proof.xml`;
const KEPT_IMAGE = `/data/data/${APP}/files/island_proof_card.png`;
/** The names it keeps its values under (src/main/…/home/KeptProofs.kt). */
const KEPT_NAMES = new Set(["short_id", "account", "ordinal", "last_card_proof", "face_code", "face_name", "face_credit", "card_image_version", "image_version", "face_permit", "face_permit_expires"]);
/** The image the phone keeps is the card's as it is now. */
const imageIsNow = (): boolean => {
  const prefs = emulator.shell(`cat ${KEPT_PREFS}`);
  const of = (name: string): string | undefined => new RegExp(`name="${name}">([^<]+)<`).exec(prefs)?.[1];
  return of("image_version") !== undefined && of("image_version") === of("card_image_version");
};
/** The permit to choose a face the phone keeps with the island proof (#900, #902), and the moment it expires; undefined when it keeps none. */
const keptPermit = (): { text: string; expires: number } | undefined => {
  const prefs = emulator.shell(`cat ${KEPT_PREFS}`);
  const text = /name="face_permit">([^<]+)</.exec(prefs)?.[1];
  const expires = /name="face_permit_expires"(?:>| value=")(\d+)/.exec(prefs)?.[1];
  return text === undefined || expires === undefined ? undefined : { text, expires: Number(expires) };
};
/** The app as it starts again, at the home screen with its card. */
async function startAgain(): Promise<void> {
  emulator.shell(`am force-stop ${APP}`);
  emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await waitNode((n) => n.id === "home-card", "the home screen with the island proof, the app started again", 20_000);
}
const keptFiles = (): string[] => emulator.shell(`find /data/data/${APP} -type f -name 'island_proof*'`).split("\n").map((l) => l.trim()).filter(Boolean).sort();
/** The requests that carry a short ID in their bodies: the card's page, its image, and a face's preview. */
const cardRequests = (): number => (asked.get("POST /api/v1/card-page") ?? 0) + (asked.get("POST /api/v1/card-image") ?? 0) + (asked.get("POST /api/v1/face-preview") ?? 0);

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
    shot("home-kept");
    await designShot("app-home-kept-phone.png");
    const card = find((n) => n.id === "home-card", "the card of the home screen");
    check(told.test(card.description), `the home screen's card reads as the card's sentence, its ordinal and its day: ${card.description}`);
    const s = wholeScreen();
    shows(s, "the home screen with an island proof,", [app("home.checked_today"), app("home.share"), HOME_UPDATE, app("home.hang"), app("home.remind"), weeksAfter(today, 12)]);
    check(!anyStep(s) && ![HOME_TITLE, HOME_GET].some((x) => s.includes(x)), "the home screen with an island proof: no introduction, no step");
  }

  // What the phone keeps: the public content, outside the backups (BackupTest), and the image only as the server drew it.
  {
    const files = keptFiles();
    const image = answered.get("POST /api/v1/card-image") === 200;
    check(JSON.stringify(files) === JSON.stringify(image ? [KEPT_IMAGE, KEPT_PREFS] : [KEPT_PREFS]), `the phone keeps the island proof in its file${image ? " and the card's image" : ""} only: ${JSON.stringify(files)}`);
    // Everything else the app keeps is what it kept before (the end of this test): the island proof is all that was added.
    const all = emulator.shell(`find /data/data/${APP} -type f`).split("\n").map((l) => l.trim()).filter(Boolean).filter((f) => f !== REMINDER_FILE).sort();
    const allowed = [`/data/data/${APP}/shared_prefs/card_proof_device_id.xml`, `/data/data/${APP}/shared_prefs/highest_crl_number.xml`, ...files].sort();
    check(JSON.stringify(all) === JSON.stringify(allowed), `the app's storage holds what it held before and the island proof, and nothing else: ${JSON.stringify(all)}`);
    const prefs = emulator.shell(`cat ${KEPT_PREFS}`);
    const names = [...prefs.matchAll(/name="([^"]+)"/g)].map((m) => m[1]!);
    check(names.every((n) => KEPT_NAMES.has(n)) && prefs.includes(`>${o.shortId}<`) && prefs.includes(`>${o.account.slice(1)}<`), `it holds the short ID, the account, the island proof's other public values and the permit to choose a face only: ${names.join(",")}`);
    check(![PIN, NAME, ...backend.certificates.map((c) => c.slice(0, 16))].some((x) => prefs.includes(x)), "it holds no PIN, no name and nothing of the certificate");
  }

  // The card: its page, in the browser.
  emulator.tap(find((n) => n.id === "home-card", "the card of the home screen"));
  await sleep(2_000);
  check(onTop().includes(`dat=http://${SITE}/p/${o.shortId}`), "the home screen: the card opens its page in the browser");
  await backHome();

  // 分享到 Threads: Threads's composer (its web intent, outside the app: the emulator has no Threads) with the sentence and, on the line
  // under it, the card's address with its preview's version; no count (spec/counts.md).
  press(app("home.share"));
  await sleep(2_000);
  check(onTop().includes(`dat=https://www.threads.com/intent/post?text=${encodeURIComponent(o.shared)}`), "the home screen: 分享到 Threads opens Threads's composer with the text filled in");
  await backHome();

  // The share symbol beside it: the system's share sheet, with the same text (Android 10 shows the text it is given at its top).
  emulator.tap(find((n) => n.description === say("app_done.share_other"), "the share symbol"));
  const sheet = await waitText(o.shared, "the share sheet with the sentence and the card's address", 20_000);
  check(/act=android\.intent\.action\.CHOOSER/.test(emulator.shell("dumpsys activity activities")), "the home screen: the share symbol opens the system's share sheet");
  check(sheet.text === o.shared && textsOf(visible()).filter((t) => t.includes(SITE)).length === 1, "the home screen: what is shared is the sentence with the card's ordinal and its Threads account, and the card's address with its preview's version");
  emulator.shell("input keyevent KEYCODE_BACK");
  await backHome();

  // 放到 Threads 個人檔案上: step 6 for the account kept, out of the count; 完成 leads back here.
  {
    press(app("home.hang"));
    await waitText(OPEN, "step 6 from the home screen", 10_000);
    const s = wholeScreen();
    shows(s, "step 6 from the home screen,", wholeHang(o.account));
    check(!anyStep(s) && ![say("common.next"), say("common.back"), app("settings.open")].some((x) => s.includes(x)), "step 6 from the home screen: no step, no 下一步, 上一步 or 設定");
    press(say("common.done"));
    await atHome("the home screen, after 完成", 10_000);
  }
  emulator.shell("input keyevent KEYCODE_BACK");
  await sleep(1_500);
  check(!new RegExp(`mResumedActivity.*${APP.replaceAll(".", "\\.")}/`).test(onTop()), "the home screen: the system's back leaves the app");

  // Opened again, with no network at all: the card, and nothing asked that carries the short ID.
  const before = cardRequests();
  emulator.adb("reverse", "--remove", `tcp:${DEVICE_PORT}`);
  try {
    emulator.shell(`am force-stop ${APP}`);
    emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
    await atHome("the app opened again without a network", 20_000);
    check(told.test(find((n) => n.id === "home-card", "the card, offline").description), "the app opened again without a network shows the island proof kept");
    await homeSaysDone(undefined, "the app opened again");
    await sleep(2_000);
  } finally {
    emulator.adb("reverse", `tcp:${DEVICE_PORT}`, `tcp:${o.port}`);
  }
  emulator.shell(`am force-stop ${APP}`);
  emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await atHome("the app opened again", 20_000);
  await sleep(2_000);
  check(cardRequests() === before, `opening the app asks nothing of the card: ${cardRequests() - before} requests`);
}

// 你的島民證明 and the page of faces ------------------------------------------------------

/** The faces web/test/app-backend.ts lists: the row is [dark, light]; dark is in the category 第一類, light in 第二類. */
const FACES = {
  dark: { code: "test-dark", name: "測試卡面甲", category: "first", categoryName: "第一類" },
  light: { code: "test-light", name: "測試卡面乙", category: "second", categoryName: "第二類" },
};
const FACE_CREDIT = "島民證明提供";
/** The line under the card: the face's name and credit, a full-width space between them. */
const faceLine = (name: string): string => `${name}\u3000${FACE_CREDIT}`;
/** The categories' tabs on the screen (each reads as its name), left to right. */
const categoryTabs = (): Node[] => visible().filter((n) => n.id.startsWith("faces-category-")).sort((a, b) => a.left - b.left);
/** The button of the page of faces. At the bottom of the screen, where `find` takes nothing for being there whole. */
const useButton = (): Promise<Node> => waitNode((n) => n.id === "faces-use", "the button of the page of faces");
const faceRequests = (): { previews: number; chosen: number } => ({ previews: asked.get("POST /api/v1/face-preview") ?? 0, chosen: asked.get("POST /api/v1/card-face") ?? 0 });

/** The card's image and the thumbnails of the first category: the requests of what 選一張卡面 shows first. */
let pictureLines: string[] = [];

/** Waits until each of [pictureLines] was answered, for 20 seconds at most. */
async function picturesAnswered(): Promise<void> {
  const submitted = sentAt.get(SUBMISSION)!;
  const list = JSON.parse(await (await fetch(`${backend.origin}/api/v1/faces`)).text()) as { faces: { code: string; thumbnail: string }[]; categories: { faces: string[] }[] };
  pictureLines = [CARD_IMAGE, ...list.categories[0]!.faces.map((code) => `GET ${list.faces.find((f) => f.code === code)!.thumbnail}`)];
  const came = (line: string): boolean => (line.startsWith("GET") ? sentAt.has(line) : (sentAt.get(line) ?? 0) > submitted);
  await waitUntil(() => pictureLines.every(came), 20_000);
}

/** The server answering as on an ordinary network, how long after the submission's answer the card and the thumbnails had all come (#880). */
function soonAfterTheSubmission(): void {
  const submitted = sentAt.get(SUBMISSION)!;
  const ms = Math.max(...pictureLines.map((line) => (sentAt.get(line) ?? Infinity) - submitted));
  console.log(`#880 Android: the card and the thumbnails came ${ms} ms after the submission's answer`);
  for (const line of [CARD_PAGE, "GET /api/v1/faces", ...pictureLines]) {
    console.log(`   ${line.slice(0, 40)}: asked ${askedAt.get(line)! - submitted} ms after it, answered after ${sentAt.get(line)! - submitted} ms, of which the back end here ${tookMs.get(line)} ms`);
  }
  check(pictureLines.every((line) => !line.startsWith("GET") || sentAt.get(line)! < submitted), "選一張卡面: the thumbnails came before the submission");
  const own = askings.at(-1)!.ms ?? Infinity;
  check(own < FIRST_MS, `選一張卡面, the first time: the app asked for the card within ${FIRST_MS} ms of the submission's answer (${own} ms)`);
  slow = false;
}

/**
 * 選一張卡面, right after a card's first island proof (design/copy/card-proof.md, "選一張卡面"): the card, the categories and their faces, as on
 * the page of faces, and 選這張卡面. A face pressed is only previewed; the button sends it, once, and goes on to 放到 Threads 個人檔案.
 * Nothing pressed, the button goes on at once and nothing is sent. `pick`: the face of the next category, by sliding to it.
 */
async function firstFace(o: { name: string; pick?: typeof FACES.dark; design?: string }): Promise<void> {
  console.log(`\n選一張卡面 (${o.name})`);
  await waitNode((n) => n.id.startsWith("face-"), "the faces of the first category", 20_000);
  if (slow) soonAfterTheSubmission();
  const before = faceRequests();
  shot(`first-face-${o.name}`);
  if (o.design !== undefined) await designShot(o.design);
  {
    const s = textsOf(visible());
    shows(s, "選一張卡面", [step(5), say("app_sign.face_title"), say("app_sign.face_use")]);
    check(![say("common.back"), say("faces.title"), say("faces.all"), say("faces.use"), say("faces.unavailable"), say("app_faces.not_changed"), say("hang.copy")].some((x) => s.includes(x)), "選一張卡面: no 上一步, and nothing of step 6 yet");
    check((await useButton()).enabled, "選一張卡面: the card's own face can be gone on with");
  }
  if (o.pick !== undefined) {
    const f = o.pick;
    // The faces slid to the side: the next category.
    const { width, height } = emulator.size();
    emulator.shell(`input swipe ${Math.floor(width * 0.85)} ${Math.floor(height * 0.75)} ${Math.floor(width * 0.1)} ${Math.floor(height * 0.75)} 250`);
    // The first category has both faces, the next one only this one.
    await waitUntil(() => !visible().some((n) => n.id === `face-${FACES.light.code}`));
    emulator.tap(await waitNode((n) => n.id === `face-${f.code}` && n.left >= 0 && n.right <= width, `the face ${f.code}, slid to`));
    await waitText(faceLine(f.name), "the line of the face previewed", 20_000);
    await sleep(5_000);
    check(faceRequests().chosen === before.chosen, "選一張卡面: a face pressed is only previewed, nothing is sent");
  }
  emulator.tap(await useButton());
  await waitNode((n) => n.id === "hang-copy", "放到 Threads 個人檔案", 20_000);
  const sent = faceRequests().chosen - before.chosen;
  check(sent === (o.pick === undefined ? 0 : 1), o.pick === undefined ? "選這張卡面 with the card's own face: nothing is chosen" : `選這張卡面 chose the face, once (${sent})`);
}

/**
 * 換一張卡面 of the home screen (#736, 定了的, 21 to 23; #900, #902). The app started again, with the permit the phone kept:
 * a face pressed, 換成這一張, and the server has it, of a request with the permit and the face alone; no card is held to the
 * phone and no PIN typed. Three months on by the phone's clock, the permit is deleted and the page is the one without a
 * permit: it asks card-page once for the day's records; a face is previewed without the card; 更新島民證明後換上 is
 * 更新島民證明, and the face is the card's right after it, on the home screen. The permit of before that record,
 * as a phone that did not do it would still keep it, is refused: deleted, and the page offers the update, where the card is
 * at the day's limit: the page says so before a card is read.
 */
async function facesFromHome(shortId: string): Promise<void> {
  console.log("\n換一張卡面 from the home screen");
  await atHome("the home screen", 10_000);
  const pages = (): number => asked.get("POST /api/v1/card-page") ?? 0;
  const records = (): number => asked.get("POST /api/v1/records") ?? 0;
  const designPage = async (file: string): Promise<void> => {
    if (DESIGN_SCREENS === undefined) return;
    // The first category: the card's own face is there too, with 使用中.
    emulator.tap(categoryTabs()[0]!);
    await sleep(1_000);
    // As tall as a phone's screen: the page fills the screen, and its button stands at the bottom.
    // Two more than that: sips does not crop to the very edge of a picture.
    await designSize(STATUS_BAR + 844 + 2);
    designCapture(file, 844);
    await testSize();
  };

  // With the permit the phone kept.
  const earlier = keptPermit();
  check(earlier !== undefined, "the card proof before left its permit to choose a face on the phone");
  if (earlier === undefined) return;
  const recordsBefore = records();
  let first = true;
  for (const f of [FACES.light, FACES.dark]) {
    await startAgain();
    const before = pages();
    const sent = faceChoices.length;
    press(app("home.faces"));
    await waitText(say("faces.use"), "the page of faces, with the permit the phone kept", 20_000);
    await waitNode((n) => n.id.startsWith("face-"), "the faces of the first category", 20_000);
    if (first) {
      shot("faces-page-kept-permit");
      const s = wholeScreen();
      check(![say("faces.page_title"), say("app_faces.use_after_check"), say("app_faces.daily_limit", { count: 3 })].some((x) => s.includes(x)), "the page of faces with the kept permit: 換成這一張, no title, nothing of an update");
      await sleep(1_000);
      check(pages() === before, `with a permit, the day's records are not asked for (${pages() - before})`);
      first = false;
    }
    emulator.tap(await waitNode((n) => n.id === `faces-category-${f.category}`, `the category ${f.category}`));
    emulator.tap(await waitNode((n) => n.id === `face-${f.code}`, `the face ${f.code}`));
    await waitText(faceLine(f.name), "the line of the face picked", 20_000);
    if (f === FACES.light) await designPage("app-faces-phone.png");
    press(say("faces.use"));
    await atHome("the home screen, the server having the face", 20_000);
    check(JSON.stringify(faceChoices.slice(sent)) === JSON.stringify([["face", "face_permit"]]), `換成這一張 chose the face once, with the permit and the face alone: ${JSON.stringify(faceChoices.slice(sent))}`);
    check((await toBackend("GET", `/p/${shortId}`)).text.includes(f.name), `the card's page, /p/${shortId}, names the face ${f.name}`);
    check(emulator.shell(`cat ${KEPT_PREFS}`).includes(`>${f.code}<`) && keptPermit()?.text === earlier.text, "the phone keeps the face chosen, and the permit for another");
  }
  check(records() === recordsBefore, "no card proof was done to choose them");

  // The permit's moment come by the phone's clock: the permit is deleted, and the page is the one without. The moment the
  // phone keeps is put in the past (with adb's root), not the clock three months on: the reminder would ring and the card
  // proof device ID be changed (ADR-0039).
  {
    emulator.shell(`am force-stop ${APP}`);
    emulator.shell(`sed -i 's|name="face_permit_expires">[0-9]*<|name="face_permit_expires">${emulatorNow() - 1}<|' ${KEPT_PREFS}`);
    check((keptPermit()?.expires ?? Infinity) < emulatorNow(), "the test put the permit's moment in the past");
    await startAgain();
    const pagesBefore = pages();
    press(app("home.faces"));
    await waitText(say("app_faces.use_after_check"), "the page of faces, the permit past its moment", 20_000);
    check(keptPermit() === undefined && emulator.shell(`cat ${KEPT_PREFS}`).includes(`>${shortId}<`), "past its moment, the permit is deleted; the island proof stays");
    // The day's records are asked for after the list of faces (the app just started has none): waited for here, so that
    // the request is not counted as the next page's.
    await waitUntil(() => pages() > pagesBefore, 20_000);
    await sleep(1_000);
    check(pages() === pagesBefore + 1, `without a permit any more, the page asked card-page once (${pages() - pagesBefore})`);
    emulator.shell("input keyevent KEYCODE_BACK");
    await atHome("the home screen, after the page of faces", 10_000);
  }

  let before = pages();
  press(app("home.faces"));
  await waitText(say("app_faces.use_after_check"), "the page of faces, without a permit", 20_000);
  await waitNode((n) => n.id.startsWith("face-"), "the faces of the first category", 20_000);
  {
    shot("faces-page-home");
    const s = wholeScreen();
    shows(s, "the page of faces from the home screen", [say("common.back"), say("app_faces.use_after_check")]);
    check(!s.includes(say("faces.use")) && !s.includes(app("settings.open")) && !s.includes(say("faces.page_title")), "the page of faces without a permit: no 換成這一張, no 設定, no title");
    // Which categories there are, and their order, is the server's to say (docs/api/card-proof.md, `faces`): as it answers.
    const listed = (JSON.parse((await toBackend("GET", "/api/v1/faces")).text) as { categories: { name: string }[] }).categories.map((c) => c.name);
    const tabs = categoryTabs().map((n) => n.description);
    check([FACES.dark, FACES.light].every((f) => listed.includes(f.categoryName)) && JSON.stringify(tabs) === JSON.stringify(listed), `the page of faces: the categories in the server's order: ${JSON.stringify(tabs)}`);
    check(!(await useButton()).enabled, "the page of faces: nothing picked, the button cannot be pressed");
  }
  check(pages() === before + 1, `the page of faces asked card-page once, for the day's records (${pages() - before})`);
  emulator.tap(find((n) => n.id === `faces-category-${FACES.light.category}`, "the second category"));
  emulator.tap(await waitNode((n) => n.id === `face-${FACES.light.code}`, `the face ${FACES.light.code}`));
  await waitText(faceLine(FACES.light.name), "the line of the face picked", 20_000);
  await designPage("app-faces-update-phone.png");
  const chosenBefore = faceRequests().chosen;
  // The system's back: the home screen; nothing chosen.
  emulator.shell("input keyevent KEYCODE_BACK");
  await atHome("the home screen, after the system's back on the page of faces", 10_000);
  press(app("home.faces"));
  await waitText(say("app_faces.use_after_check"), "the page of faces again", 20_000);
  // The list is asked for again, and this process answers: not `find`, which keeps it from answering while it looks.
  emulator.tap(await waitNode((n) => n.id === `faces-category-${FACES.light.category}`, "the second category"));
  emulator.tap(await waitNode((n) => n.id === `face-${FACES.light.code}`, `the face ${FACES.light.code}`));
  await waitText(faceLine(FACES.light.name), "the line of the face picked", 20_000);

  await cardProof({
    what: "換一張卡面 from the home screen: an update, the face chosen after it",
    name: "face",
    thorough: false,
    interrupted: true,
    does: "update",
    start: () => press(say("app_faces.use_after_check")),
    face: FACES.light.name,
    shortId,
    account: "alice",
    current: "alice",
    date: today,
  });
  check(faceRequests().chosen === chosenBefore + 1, `the face picked before the card proof was chosen right after it, once (${faceRequests().chosen - chosenBefore})`);
  // The card's page draws the face, and the home screen keeps its new link.
  const page = (await toBackend("GET", `/p/${shortId}`)).text;
  check(page.includes(FACES.light.name), `the card's page, /p/${shortId}, names the face ${FACES.light.name}`);
  const version = new RegExp(`<meta property="og:image" content="[^"]*/${shortId}/card\\.png\\?v=([0-9a-f]+)">`).exec(page)?.[1];
  await atHome("the home screen, after the face was changed", 10_000);
  await homeSaysDone(app("home.finished_updated"), "更新島民證明後換上");
  await waitUntil(() => version !== undefined && emulator.shell(`cat ${KEPT_PREFS}`).includes(`>${version}<`), 20_000);
  check(emulator.shell(`cat ${KEPT_PREFS}`).includes(`>${FACES.light.code}<`) && version !== undefined && emulator.shell(`cat ${KEPT_PREFS}`).includes(`>${version}<`), `the phone keeps the face chosen and the new version of the link (${version})`);
  press(app("home.share"));
  await sleep(2_000);
  check(onTop().includes(encodeURIComponent(`/p/${shortId}?v=${version}`)), "the home screen shares the link with the new version");
  await backHome();

  // A phone that did not do that update still keeps the permit of before it, which the record ended: put in the place of the
  // one kept (with adb's root). A face pressed, 換成這一張: the server refuses it, the permit is deleted, and the page offers the
  // update with the face as its preview, saying nothing went wrong. Three records today: the page says so before a card is
  // read, and its button cannot be pressed.
  const newer = keptPermit();
  check(newer !== undefined && newer.text !== earlier.text, "the update's permit is the one the phone keeps now");
  emulator.shell(`am force-stop ${APP}`);
  emulator.shell(`sed -i 's|name="face_permit">[^<]*<|name="face_permit">${earlier.text}<|' ${KEPT_PREFS}`);
  check(keptPermit()?.text === earlier.text, "the test put the earlier permit in the place of the one kept");
  await startAgain();
  const sent = faceChoices.length;
  press(app("home.faces"));
  await waitText(say("faces.use"), "the page of faces, with the earlier permit", 20_000);
  before = pages();
  emulator.tap(await waitNode((n) => n.id === `face-${FACES.dark.code}`, `the face ${FACES.dark.code}`));
  await waitText(faceLine(FACES.dark.name), "the line of the face picked", 20_000);
  press(say("faces.use"));
  const limit = say("app_faces.daily_limit", { count: 3 });
  await waitText(limit, "the page of faces, the permit refused and the card at the day's limit", 20_000);
  shot("faces-page-limit");
  {
    const s = wholeScreen();
    shows(s, "the page of faces, the permit refused,", [say("app_faces.use_after_check"), faceLine(FACES.dark.name)]);
    check(![say("faces.use"), say("faces.expired"), say("app_faces.not_changed")].some((x) => s.includes(x)), "the permit refused: the update is offered, and nothing says an error");
  }
  check(faceChoices.length === sent + 1 && keptPermit() === undefined, "the server refused the permit of before the last record, once, and the phone deleted it");
  check(emulator.shell(`cat ${KEPT_PREFS}`).includes(`>${FACES.light.code}<`), "the card is as it was");
  check(!(await useButton()).enabled, "the card at the day's limit: the page says so before a card is read, and the button cannot be pressed");
  check(pages() === before + 1, `the page of faces asked card-page once, when it had no permit any more (${pages() - before})`);
  emulator.shell("input keyevent KEYCODE_BACK");
  await atHome("the home screen, after the page of faces", 10_000);
}

/** Pulls the home screen down from its top. */
const pull = (): void => emulator.scrollUp();

/**
 * Pulling down (design/copy/app.md, "主畫面"): card-page asked once, the card stays; the server having no such card any more,
 * everything kept is deleted and the home screen is the introduction again. The files are put back after, for what follows.
 */
async function pullDown(shortId: string): Promise<void> {
  console.log("\npulling the home screen down");
  await atHome("the home screen", 10_000);
  const pages = (): number => asked.get("POST /api/v1/card-page") ?? 0;
  let before = pages();
  pull();
  for (let i = 0; i < 100 && pages() === before; i++) await sleep(100);
  check(pages() === before + 1, `pulled down: card-page asked once (${pages() - before})`);
  await sleep(1_500);
  check(visible().some((n) => n.id === "home-card"), "pulled down: the card stays");
  check(keptFiles().includes(KEPT_PREFS), "pulled down: what is kept stays");

  // With adb's root, under names the app does not look for, and the owner and the mode they had.
  const files = keptFiles();
  for (const f of files) emulator.shell(`cp -p ${f} /data/local/tmp/`);
  failNext.set("POST /api/v1/card-page", { status: 404, code: "proof_unknown", requestId: "5d0b7e3a9c2f4e61" });
  before = pages();
  pull();
  await waitText(HOME_GET, "the introduction, the server having no such card", 20_000);
  check(pages() === before + 1 && keptFiles().length === 0, `the server has no card page for ${shortId} any more: nothing of it is left on the phone (${JSON.stringify(keptFiles())})`);

  emulator.shell(`am force-stop ${APP}`);
  for (const f of files) {
    const copy = `/data/local/tmp/${f.split("/").at(-1)}`;
    emulator.shell(`cp -p ${copy} ${f} && restorecon ${f}; rm ${copy}`);
  }
  emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await waitNode((n) => n.id === "home-card", "the home screen with the island proof put back", 20_000);
}

/**
 * With three records of the card today, 更新島民證明 stops at step 4, which is left as it was (design/copy/card-proof.md,
 * "今天已經到了一天的上限"): its sentence, the card's page, and 重新放上連結, which opens step 6 out of the count.
 */
async function atDailyLimit(account: string): Promise<void> {
  console.log("\n更新島民證明, the card at the day's limit");
  await atHome("the home screen", 10_000);
  startFromHome();
  await pinAndTap();
  const limit = say("stops.daily_limit", { daily_limit: 3 });
  await waitText(limit, "step 4, the day's limit", 120_000);
  shot("step-4-limit");
  const s = wholeScreen();
  shows(s, "step 4, the day's limit,", [step(2, 2), account, limit, LOOK, say("accounts.restart"), say("hang.rehang")]);
  for (const a of [say("accounts.refresh"), say("accounts.switch"), say("accounts.withdraw", { account }), say("common.next")]) check(!s.includes(a), `step 4, the day's limit, does not say "${a}"`);
  press(say("hang.rehang"));
  await waitText(OPEN, "step 6 from the day's limit", 10_000);
  const hang = wholeScreen();
  shows(hang, "step 6 from the day's limit,", [...wholeHang(account).filter((x) => x !== say("common.done")), say("accounts.restart"), say("common.back")]);
  check(!anyStep(hang) && !hang.includes(say("common.done")), "step 6 from the day's limit: no step, no 完成");
  press(say("common.back"));
  await waitText(limit, "step 4 again, the day's limit", 10_000);
  press(say("accounts.restart"));
  await atHome("the home screen, after 回到開頭", 20_000);
}

/**
 * 更新島民證明, and the card held to the phone has no account: the list the card signed (the account the phone remembers) would be
 * a first declaration, not what was pressed. Nothing is sent: the accounts ask for one, as a first island proof does, and the
 * steps are 6 from there on. The account typed there is not the list the card signed, so the card is held to the phone once
 * more. 取消 of the confirmation leaves what the phone keeps.
 */
async function updateWithoutAccount(account: string): Promise<void> {
  console.log("\n更新島民證明 with a card that has no account");
  await atHome("the home screen", 10_000);
  cardStateFromBefore = true;
  const [sent, tapsBefore] = [recordsSent(), taps];
  startFromHome();
  await pinAndTap();
  await waitText(UPDATE_ACCOUNTS, "the accounts, the card has no account", 120_000);
  check(!cardStateFromBefore, "the card's state was answered as before any record");
  const s = wholeScreen();
  shows(s, "the accounts, from 更新島民證明 with a card that has no account,", [UPDATE_ACCOUNTS, say("accounts.none_yet"), say("accounts.fill_one_single", { platform: THREADS }), THREADS, say("common.next"), say("common.cancel")]);
  check(field("account-threads").text === "" && !s.includes(say("accounts.refresh")) && !s.includes(account), `the accounts: an empty field, and nothing of ${account}, which the phone keeps`);
  check(recordsSent() === sent && taps - tapsBefore === 1, "the accounts, the card has no account: nothing was sent, the card held to the phone once so far");
  emulator.tap(field("account-threads"));
  emulator.type("carol");
  hideKeyboard();
  // Not the list the card signed: the line under 下一步 says the card is held to the phone once more.
  shows(wholeScreen(), "the accounts, another account typed,", [say("app_accounts.tap_again")]);
  const handed = pinsHanded;
  press(say("common.next"));
  // The PIN is kept since the first tap: the panel at once.
  await waitText(PANEL, "the panel of the third tap", 20_000);
  await tap();
  await waitText(step(3, 5), "the confirmation, a first account", 120_000);
  check(taps - tapsBefore === 2 && pinsHanded === handed + 1, "another list than the one the card signed: another tap, with the PIN kept since the first");
  press(say("common.cancel"));
  await atHome("the home screen, after 取消", 20_000);
  check(recordsSent() === sent, "取消 of the confirmation: no record was sent");
  check(cardTold(account).test(find((n) => n.id === "home-card", "the card of the home screen").description), `取消: the phone still keeps the island proof of ${account}`);
}

/**
 * The third tap with a card the secure channel cannot be made with: nothing more to do with this card on this phone, so the card
 * proof is over, and the only button is 回到開頭.
 */
async function noChannelAtTheThirdTap(account: string): Promise<void> {
  console.log("\na card without a secure channel at the third tap");
  await atHome("the home screen", 10_000);
  cardStateFromBefore = true;
  const sent = recordsSent();
  startFromHome();
  await pinAndTap();
  await waitText(UPDATE_ACCOUNTS, "the accounts, the card has no account", 120_000);
  emulator.tap(field("account-threads"));
  emulator.type("carol");
  hideKeyboard();
  const handed = pinsHanded;
  press(say("common.next"));
  await waitText(PANEL, "the panel of the third tap", 20_000);
  await hold(cardWithoutChannel);
  await waitText(say("app_stops.channel"), "the third tap: the sentence for a card without a secure channel", 20_000);
  const s = wholeScreen();
  shows(s, "the third tap, no secure channel,", [say("app_sign.title"), say("app_stops.channel"), say("accounts.restart")]);
  for (const a of [say("app_read.tap_again"), say("app_sign.button_sign"), say("app_read.pin_again"), say("common.back"), say("common.cancel")]) check(!s.includes(a), `the third tap, no secure channel: no "${a}"`);
  check(field("pin").text === "" && pinsHanded === handed, "the third tap, no secure channel: the card was not handed the PIN, and its field is empty");
  press(say("accounts.restart"));
  await atHome("the home screen, after 回到開頭", 20_000);
  check(waitingTaps.length === 0 && recordsSent() === sent, "the third tap, no secure channel: no tap waits, nothing was sent");
  check(cardTold(account).test(find((n) => n.id === "home-card", "the card of the home screen").description), `the third tap, no secure channel: the phone still keeps the island proof of ${account}`);
}

/**
 * The app left on the accounts, where another list is to be chosen: the PIN is typed again for the other tap (issue #947). And the signatures'
 * 5 minutes, on the accounts and at the panel of the other tap, which closes half a minute before. The emulator's clock is moved, and back.
 */
async function anotherListTooLate(account: string): Promise<void> {
  console.log("\nthe app left on the accounts; the signatures' 5 minutes there, and at the panel of another tap");
  for (const where of ["the app left on the accounts", "the accounts as the card has them", "the panel of another tap"]) {
    await atHome("the home screen", 10_000);
    const sent = recordsSent();
    cardStateFromBefore = true;
    startFromHome();
    await pinAndTap();
    await waitText(UPDATE_ACCOUNTS, "the accounts, the card has no account", 120_000);
    const later = clockFromHere();
    const handed = pinsHanded;
    const another = async (): Promise<void> => {
      emulator.tap(field("account-threads"));
      emulator.type("carol");
      hideKeyboard();
      press(say("common.next"));
    };
    if (where === "the app left on the accounts") {
      await awayAndBack();
      await waitText(UPDATE_ACCOUNTS, `${where}: the accounts again`, 20_000);
      await another();
      await atSign(`${where}: the PIN's field, not the panel`);
      check(field("pin").text === "" && waitingTaps.length === 0 && pinsHanded === handed && recordsSent() === sent, `${where}: the PIN is to be typed again, and nothing was handed over or sent`);
      later(6 * 60);
    } else if (where === "the panel of another tap") {
      await another();
      await waitText(PANEL, where, 20_000);
      later(4 * 60 + 35);
    } else {
      later(5 * 60 + 5);
    }
    await waitText(say("app_before.confirm_idle"), `${where}: the home screen with the sentence of the signatures' 5 minutes`, 20_000);
    await waitUntil(() => waitingTaps.length === 0);
    check(waitingTaps.length === 0 && pinsHanded === handed && recordsSent() === sent, `${where}, the signatures' 5 minutes over: no tap waits, no PIN handed over, nothing sent`);
    later(0);
    check(cardTold(account).test(find((n) => n.id === "home-card", "the card of the home screen").description), `${where}, the signatures' 5 minutes over: the phone still keeps the island proof of ${account}`);
  }
}

/**
 * The third tap with a PIN typed again: 上一步 of the confirmation, where the PIN was dropped, and another list chosen. The step
 * does not go back before the accounts'. What is typed is the field's until a card took it: 取消 of the panel leaves it there to be
 * corrected, another card shuts the field, with 再感應一次 and 上一步, and 上一步 is the accounts, the PIN gone
 * (design/copy/card-proof.md, "app 的來意和步數" and "app：每個畫面").
 */
async function pinTypedAgainForTheThirdTap(account: string): Promise<void> {
  console.log("\na PIN typed again for the third tap");
  await atHome("the home screen", 10_000);
  const sent = recordsSent();
  await pressInSettings(account, app("settings.switch_account"));
  await waitText(step(1, 4), "the account before the PIN");
  typeAccount("carol");
  press(say("common.next"));
  await pinAndTap();
  await waitText(say("app_sign.confirm_title"), "the confirmation of another account", 120_000);
  press(say("common.back"));
  await waitText(say("accounts.declared_inline", { account }), "the accounts, from the confirmation", 10_000);
  press(say("common.back"));
  const withdraw = say("accounts.withdraw", { account });
  await waitText(withdraw, "the three choices", 10_000);
  press(withdraw);
  await atSign("用自然人憑證簽署 for another list");
  const [handed, dots] = [pinsHanded, (): string => field("pin").text];
  {
    const s = wholeScreen();
    shows(s, "用自然人憑證簽署 for another list,", [step(2, 3), say("app_sign.button_sign"), say("common.back")]);
    // The list was chosen on the accounts as the card has them: not the one of the first tap.
    check(!visible().some((n) => n.id === "framed-sentence") && !s.some((t) => t.includes(NAME_MASKED)) && dots() === "", "用自然人憑證簽署 for another list: no frame of the first list, no name of a card, and the PIN is typed again");
  }
  // One digit wrong, seen once the panel is up.
  emulator.tap(field("pin"));
  emulator.type(`${PIN.slice(0, -1)}${(Number(PIN.at(-1)) + 1) % 10}`);
  hideKeyboard();
  pressSign();
  await waitText(PANEL, "the panel of the third tap", 20_000);
  press(say("common.cancel"));
  await atSign("the PIN's field, the panel given up");
  for (let i = 0; i < 50 && waitingTaps.length > 0; i++) await sleep(100);
  {
    const s = wholeScreen();
    shows(s, "the third tap with a PIN typed again, its panel given up,", [step(2, 3), say("app_sign.button_sign"), say("common.back")]);
    check(!s.includes(say("app_stops.tap_cancelled")) && !s.includes(say("app_read.tap_again")), "the third tap with a PIN typed again, its panel given up: no reason, no 再感應一次");
    check(dots().length === PIN.length && pinsHanded === handed, "the third tap with a PIN typed again, its panel given up: the PIN is in its field, and no card was handed it");
  }
  // Corrected, and another card held to the phone: it gets no PIN.
  emulator.tap(field("pin"));
  emulator.shell("input keyevent KEYCODE_DEL");
  check(dots().length === PIN.length - 1, "the third tap: the PIN in its field can be corrected");
  emulator.type(PIN.at(-1)!);
  hideKeyboard();
  pressSign();
  await hold(otherCard);
  await waitText(say("app_stops.other_card_declare"), "the third tap with a PIN typed again: the sentence for another card", 20_000);
  {
    const s = wholeScreen();
    shows(s, "the third tap with a PIN typed again, another card,", [step(2, 3), say("app_read.tap_again"), say("common.back")]);
    check(!s.includes(say("app_sign.button_sign")) && pinsHanded === handed, "the third tap with a PIN typed again, another card: no PIN handed over, and the buttons are 再感應一次 and 上一步");
  }
  // 上一步: the accounts, the PIN gone; chosen again, it is typed again.
  press(say("common.back"));
  await waitText(withdraw, "the accounts, from the PIN's step of the third tap", 10_000);
  press(withdraw);
  await atSign("用自然人憑證簽署 for another list again");
  check(dots() === "" && visible().some(signButton), "the PIN's step of the third tap again: the field is empty");
  // The card takes the PIN and leaves: the same PIN, the tap again.
  emulator.tap(field("pin"));
  emulator.type(PIN);
  hideKeyboard();
  pressSign();
  await hold(leaving("signing"));
  await waitText(say("app_stops.dropped"), "the third tap with a PIN typed again: the sentence for a card that left after the PIN", 20_000);
  shows(wholeScreen(), "the third tap with a PIN typed again, the card left after the PIN,", [say("app_read.tap_again"), say("common.back")]);
  press(say("app_read.tap_again"));
  await tap();
  await waitText(say("app_sign.confirm_title_withdraw"), "the confirmation of the withdrawal", 120_000);
  check(pinsHanded === handed + 2, "the third tap with a PIN typed again: the PIN was handed to the card at the tap it left and at the one it signed");
  shows(wholeScreen(), "the confirmation of the withdrawal", [step(3, 3)]);
  press(say("common.cancel"));
  await atHome("the home screen, after 取消", 20_000);
  check(recordsSent() === sent && waitingTaps.length === 0, "取消 of the confirmation: no record was sent");
  check(cardTold(account).test(find((n) => n.id === "home-card", "the card of the home screen").description), `取消: the phone still keeps the island proof of ${account}`);
}

/**
 * 取得我的島民證明 on a phone that keeps none, and the account typed before the PIN is the one the card has: the account as
 * it is, so the confirmation is next, of an update (design/copy/card-proof.md, "app 的來意和步數"). 取消 there: nothing sent.
 */
async function firstWithTheCardsAccount(username: string): Promise<void> {
  console.log("\n取得我的島民證明, the account typed is the one the card has");
  const [sent, tapsBefore] = [recordsSent(), taps];
  await atHome("the home screen", 10_000);
  await getToSign(username);
  await pinAndTap();
  await waitText(say("app_sign.confirm_title"), "the confirmation", 120_000);
  // Four steps: no face to choose, and no link to put on a profile again.
  shows(wholeScreen(), "the confirmation, the account typed is the card's own,", [step(4, 4), say("app_sign.button_publish_proof")]);
  toTop();
  check(framed() === framedAs(`@${username}`), "the confirmation, the account typed is the card's own: the frame has it");
  check(taps - tapsBefore === 2 && recordsSent() === sent, "the account typed is the card's own: the card held to the phone twice, nothing sent");
  press(say("common.cancel"));
  await atHome("the home screen, after 取消", 20_000);
  check(recordsSent() === sent && waitingTaps.length === 0, "取消 of the confirmation: no record was sent");
}

/**
 * 取得我的島民證明 on a phone that keeps none, and another account typed than the one the card has: nothing is sent, and the accounts as the card
 * has them show the three choices. 更新島民證明 there is not the list the card signed, so the card signs once more, with the PIN kept since
 * the signing: 取消 on its panel, another card, and a card that leaves, each with its sentence and the same tap again.
 */
async function anotherAccountTyped(current: string, date: string): Promise<void> {
  console.log("\n取得我的島民證明, another account typed than the one the card has: the three choices, then 更新島民證明 and a third tap");
  const [sent, tapsBefore, doneBefore] = [recordsSent(), taps, countsOfDone()];
  toAsk = { proof: "other-phone", lines: [CARD_PAGE, CARD_IMAGE] };
  await atHome("the home screen", 10_000);
  await getToSign("carol");
  await pinAndTap();
  const account = `@${current}`;
  await waitText(say("accounts.refresh"), "the accounts as the card has them", 120_000);
  shot("accounts-other-phone");
  {
    const s = wholeScreen();
    shows(s, "the accounts as the card has them", [step(2, 5), say("accounts.title_single", { platform: THREADS }), say("accounts.last_proof", { days_ago: 1 }), say("accounts.declared_now"), account, say("accounts.refresh"), say("accounts.refresh_note"), say("app_accounts.tap_again"), say("accounts.switch"), say("accounts.withdraw", { account }), say("common.cancel")]);
    for (const a of [say("accounts.none_yet"), say("accounts.last_proof_today"), say("accounts.title"), say("accounts.edit_list"), say("common.next"), say("common.back"), say("app_new_card.another_accounts")]) check(!s.includes(a), `the accounts as the card has them do not say "${a.slice(0, 40)}"`);
    check(field("current-threads").text === account && recordsSent() === sent, `the accounts: the card has ${account}, not the @carol typed before the PIN, and nothing was sent`);
  }
  const handed = pinsHanded;
  press(say("accounts.refresh"));
  // Another tap, with the PIN kept since the first: the panel at once, nothing typed. What stops it is said where the PIN is.
  await waitText(PANEL, "the panel of the third tap", 20_000);
  press(say("common.cancel"));
  await waitText(say("app_stops.tap_cancelled"), "the third tap: the sentence for a panel given up", 20_000);
  await waitUntil(() => waitingTaps.length === 0);
  const stopped = (what: string, sentence: string): void => {
    const s = wholeScreen();
    shows(s, `the third tap, ${what},`, [step(3, 4), say("app_sign.title"), sentence, say("app_read.tap_again"), say("common.cancel")]);
    check(!s.includes(say("app_sign.button_sign")) && !s.includes(say("common.back")) && !visible().some((n) => n.id === "framed-sentence"), `the third tap, ${what}: the buttons are 再感應一次 and 取消, and nothing is said of @carol`);
  };
  stopped("its panel given up", say("app_stops.tap_cancelled"));
  press(say("app_read.tap_again"));
  await hold(otherCard);
  await waitText(say("app_stops.other_card_declare"), "the third tap: the sentence for another card", 20_000);
  stopped("another card", say("app_stops.other_card_declare"));
  check(pinsHanded === handed, "the third tap: no PIN was handed over, by the panel given up or to the other card");
  press(say("app_read.tap_again"));
  await hold(leaving("signing"));
  await waitText(say("app_stops.dropped"), "the third tap: the sentence for a card that left after the PIN", 20_000);
  press(say("app_read.tap_again"));
  await tap();
  await waitText(say("app_sign.confirm_title"), "the confirmation", 120_000);
  shows(wholeScreen(), "the confirmation, the account as it is,", [step(4, 4), date, say("app_sign.button_publish_proof")]);
  toTop();
  check(framed() === framedAs(account), "the confirmation: the frame has the account the card has");
  emulator.tap(field("declare"));
  await recorded({ name: "other-phone", does: "update", account: current, newImage: true }, { tapsBefore, taps: 5, handed: handed + 2, recordsBefore: sent, doneBefore });
}

/**
 * An update signed by another card than the one of the island proof kept (#1017): nothing is sent, whatever that card has. One that never had an island
 * proof: 這是另一張自然人憑證, 換一張卡片, and the signing again; expired, the sentence of the settings and 換一張卡片.
 */
async function updateWithAnotherCard(account: string): Promise<void> {
  console.log("\n更新島民證明 with another card, then with one that expired");
  const sent = recordsSent();
  await atHome("the home screen", 10_000);
  startFromHome();
  await pinAndTap(secondCard);
  await waitNode((n) => n.id === "another-get", "這是另一張自然人憑證", 120_000);
  shot("another-card");
  {
    const s = wholeScreen();
    shows(s, "這是另一張自然人憑證", [say("app_new_card.another_title"), `${say("app_new_card.another_none")}\n${say("app_new_card.another_nothing")}`, say("app_new_card.another_new"), say("app_new_card.another_wrong"), say("app_new_card.another_button"), say("app_new_card.another_change"), say("common.cancel")]);
    check(!anyStep(s) && recordsSent() === sent, "這是另一張自然人憑證: no step, and nothing was sent");
  }
  // 用這張卡取得島民證明: the confirmation, which nothing goes past by itself; 上一步, and 取消 leaves what the phone keeps.
  emulator.tap(field("another-get"));
  await waitText(say("app_sign.confirm_title"), "the confirmation of the other card's first island proof", 20_000);
  await sleep(5_000);
  shows(wholeScreen(), "the confirmation of the other card's first island proof,", [CONFIRM, say("app_sign.button_publish_proof")]);
  check(recordsSent() === sent, "用這張卡取得島民證明: nothing is sent until the confirmation's button");
  press(say("common.back"));
  await waitNode((n) => n.id === "another-get", "這是另一張自然人憑證, from the confirmation", 10_000);
  // 換一張卡片: the signing again, from the beginning.
  press(say("app_new_card.another_change"));
  await pinAndTap(expiredCard);
  const expired = say("app_new_card.expired");
  await waitNode((n) => n.text.includes(expired), "用自然人憑證簽署: the sentence for an expired card", 60_000);
  shot("expired-card");
  {
    const s = wholeScreen();
    shows(s, "用自然人憑證簽署, an expired card,", [say("common.halted"), say("app_sign.change_card"), say("common.cancel")]);
    check(!s.includes(say("app_read.pin_again")) && !s.includes(say("app_read.tap_again")), "an expired card: 換一張卡片, and neither its PIN nor the tap again");
  }
  press(say("app_sign.change_card"));
  await atSign("用自然人憑證簽署, after 換一張卡片");
  check(field("pin").text === "", "換一張卡片: the PIN's field is empty");
  press(say("common.cancel"));
  await atHome("the home screen, after 取消", 20_000);
  check(recordsSent() === sent && waitingTaps.length === 0, "an update with another card: nothing was sent");
  check(cardTold(account).test(find((n) => n.id === "home-card", "the card of the home screen").description), `an update with another card: the phone still keeps the island proof of ${account}`);
}

/**
 * 我換了新的自然人憑證 of the settings (#1017): what it means, then a first island proof of the new card, the account typed as the old one has it. The phone
 * keeps the new one once it is done. Then an update with the old card, which has the same account: nothing is sent. Returns the new card's short ID.
 */
async function newCard(account: string, date: string): Promise<string> {
  console.log("\n我換了新的自然人憑證: a first island proof of the new card, with the account of the old one");
  const username = account.slice(1);
  await pressInSettings(account, app("settings.new_card"));
  await waitNode((n) => n.id === "new-card", "換了新的自然人憑證", 10_000);
  shot("new-card");
  {
    const s = wholeScreen();
    const platform = { platform: THREADS };
    shows(s, "換了新的自然人憑證", [say("app_new_card.title"), say("app_new_card.intro"), say("app_new_card.same_account", platform), say("app_new_card.link", platform), say("app_new_card.old_stays"), say("app_new_card.renewed"), say("app_new_card.button"), say("common.cancel")]);
    check(!anyStep(s), "換了新的自然人憑證: no step");
  }
  const [sent, tapsBefore, doneBefore, handed] = [recordsSent(), taps, countsOfDone(), pinsHanded];
  toAsk = { proof: "new-card", lines: [CARD_PAGE, CARD_IMAGE] };
  emulator.tap(field("new-card"));
  await firstTap(secondCard);
  await waitNode((n) => n.id === "card-name", "the name of the new card", 60_000);
  press(say("common.next"));
  await waitText(BEFORE, "the account before the PIN");
  check(field("account-threads").text === username, `the new card: ${account} is in the field, to be changed or not`);
  hideKeyboard();
  press(say("common.next"));
  await pinAndTap(secondCard);
  await waitText(say("app_sign.confirm_title"), "the confirmation of the new card's island proof", 120_000);
  const s = wholeScreen();
  shows(s, "the confirmation of the new card's island proof", [CONFIRM, say("app_sign.button_publish_proof")]);
  const opening = new RegExp(`^${say("confirm.short_id", { short_id: "([0-9A-Z]{10})" })}$`);
  const shortId = s.map((t) => opening.exec(t)?.[1]).find((x) => x !== undefined) ?? "";
  emulator.tap(field("declare"));
  await recorded({ name: "new-card", does: "get", account: username, newImage: true }, { tapsBefore, taps: 2, handed: handed + 1, recordsBefore: sent, doneBefore });
  await firstFace({ name: "new-card" });
  await hangStep({ name: "new-card", at: step(6), shortId, account, replaces: true });
  press(say("common.done"));
  await atHome("the home screen, after 完成", 10_000);
  await homeSaysDone(app("home.finished_got"), "the new card");
  check(emulator.shell(`cat ${KEPT_PREFS}`).includes(`>${shortId}<`), "the phone keeps the new card's island proof");
  check(storedDay() === weeksAfter(date, 12), `the reminder is of the new card's island proof: ${storedDay()}`);

  // The old card, which has the same account: not the island proof the screen said, so nothing is sent.
  const before = recordsSent();
  startFromHome();
  await pinAndTap();
  await waitNode((n) => n.id === "another-accounts", "the accounts of the old card", 120_000);
  shot("another-card-accounts");
  shows(wholeScreen(), "the accounts of the old card,", [say("accounts.title_single", { platform: THREADS }), say("app_new_card.another_accounts"), say("accounts.declared_now"), account, say("accounts.refresh"), say("common.cancel")]);
  check(recordsSent() === before, "an update with another card that has the same account: nothing was sent");
  press(say("common.cancel"));
  await atHome("the home screen, after 取消", 20_000);
  check(recordsSent() === before && emulator.shell(`cat ${KEPT_PREFS}`).includes(`>${shortId}<`), "取消: nothing was sent, and the phone still keeps the new card's island proof");
  return shortId;
}

/**
 * The app left once the card has signed an update, before its record is sent (#1014): it is given up, the home screen says so, and nothing is sent
 * afterwards either.
 */
async function leftAnUpdate(account: string): Promise<void> {
  console.log("\nan update, the app left before its record is sent");
  const sent = recordsSent();
  await atHome("the home screen", 10_000);
  const go = holdAnswer("POST /api/v1/card-state");
  const states = asked.get("POST /api/v1/card-state") ?? 0;
  startFromHome();
  await pinAndTap();
  check(await waitUntil(() => (asked.get("POST /api/v1/card-state") ?? 0) === states + 1, 60_000), "the card signed, and its state is asked for");
  await awayAndBack();
  go();
  await waitText(say("app_sign.left"), "the home screen: the update was left", 20_000);
  await sleep(5_000);
  check(recordsSent() === sent, "an update left before its record was sent: nothing was sent");
  check(cardTold(account).test(find((n) => n.id === "home-card", "the card of the home screen").description), `an update left: the phone still keeps the island proof of ${account}`);
}

/** The rows of the settings with an island proof kept for [account] (design/copy/app.md, "設定"). */
function keptRows(account: string): string[] {
  return [app("settings.proof"), app("settings.switch_account"), app("settings.switch_account_now", { account }), app("settings.new_card"), app("settings.new_card_means"), app("settings.withdraw", { account }), app("settings.withdraw_means"), app("settings.forget")];
}

/** From the home screen into the settings, which show the island proof of `account`, and `row` pressed there. */
async function pressInSettings(account: string, row: string): Promise<void> {
  await atHome("the home screen", 10_000);
  await pressBar(app("settings.open"));
  await waitText(app("settings.back"), "the settings");
  shows(wholeScreen(), "the settings with an island proof,", keptRows(account));
  press(row);
}

/**
 * 讓這支手機忘記這張島民證明 in the settings, which show [account]: it asks first, and then nothing of it is left, on the phone or
 * in the app; the rows are gone, and behind the settings is the introduction.
 */
async function forgetFromSettings(account: string): Promise<void> {
  console.log("\nthe settings: 讓這支手機忘記這張島民證明");
  const rows = keptRows(account);
  await pressInSettings(account, app("settings.forget"));
  await waitText(app("settings.forget_title"), "the question before forgetting", 10_000);
  shows(textsOf(visible()), "the question before forgetting,", [app("settings.forget_body"), app("settings.forget_confirm"), app("settings.forget_cancel")]);
  press(app("settings.forget_cancel"));
  await sleep(1_000);
  check(keptFiles().includes(KEPT_PREFS), "取消: the island proof is still kept");
  press(app("settings.forget"));
  await waitText(app("settings.forget_confirm"), "the question before forgetting", 10_000);
  press(app("settings.forget_confirm"));
  await sleep(1_500);
  check(keptFiles().length === 0, `忘記: nothing of the island proof is left on the phone (${JSON.stringify(keptFiles())})`);
  const s = wholeScreen();
  check(!rows.some((r) => s.includes(r)), "忘記: the settings no longer show the island proof's rows");
  await pressBar(app("settings.back"));
  await waitText(HOME_GET, "the introduction, after 忘記", 10_000);
  const after = wholeScreen();
  check(!after.some((t) => t.includes(account)), `忘記: ${account} is gone from the app (${JSON.stringify(after.slice(0, 8))})`);
}

// 5. The reminder ---------------------------------------------------------------------

/** Where the app keeps the reminder (src/main/…/reminder/Phone.kt), and what is in it. */
const REMINDER_FILE = `/data/data/${APP}/shared_prefs/reminder.xml`;

/** The members a count of the app may have (spec/counts.md, "A count"). */
const APP_COUNT_MEMBERS = new Set(["client", "event", "step", "reason", "action", "tap", "took", "device_id", "attempt_id", "os_version", "app_version", "model"]);
/** The steps every card proof that is done reaches, each once (spec/counts.md, "Steps": the app's). */
const APP_STEPS = ["open", "read", "config", "pin", "challenge", "certificates", "certificate", "crl", "tree", "circuit", "engine", "checked", "scope_signed", "code_signed", "state", "chosen", "confirmed", "proved", "done"];
/** Of a first island proof: the card is read and checked before the PIN is typed (#1014). */
const CHECKS = ["certificates", "certificate", "crl", "tree", "circuit", "engine", "checked"];
const APP_STEPS_CARD_FIRST = ["open", "read", "config", ...CHECKS, ...APP_STEPS.slice(3).filter((s) => !CHECKS.includes(s))];

/** What the counts the app sent say (9.): what is in them, every step of each card proof of this part that was done, and what its sections say of it. */
function countsChecked(shortIds: string[]): void {
  check(countsSent.length > 0, `the app sent counts: ${countsSent.length}`);
  const text = (c: Record<string, unknown>): string => JSON.stringify(c);
  for (const c of countsSent) {
    const extra = Object.keys(c).filter((k) => !APP_COUNT_MEMBERS.has(k));
    if (!check(c.client === "android" && extra.length === 0 && Object.values(c).every((v) => typeof v === "string"), `a count is the Android app's, with the members of the table only: ${text(c)}`)) return;
  }
  // Nothing of the card, the accounts, the scoped ID or the PIN.
  const all = JSON.stringify(countsSent);
  for (const never of ["alice", "bob", ...shortIds, PIN, NAME, ...backend.certificates.map((c) => c.slice(0, 16))]) check(!all.includes(never), `no count holds "${never}"`);
  // The phone's system as it gives it: the emulator's Android 10; the fake build's version, `dev`, is no version and is left out.
  check(countsSent.every((c) => c.os_version === "10" && c.app_version === undefined && typeof c.model === "string" && /^[A-Za-z0-9 \-_.,()+]{1,32}$/.test(c.model)), `every count carries Android's version, 10, and the emulator's model, and no app version: ${text(countsSent[0]!)}`);
  // Each attempt's counts: one device ID for all of them.
  const attempts = new Map<string, Record<string, unknown>[]>();
  for (const c of countsSent) attempts.set(c.attempt_id as string, [...(attempts.get(c.attempt_id as string) ?? []), c]);
  for (const [id, cs] of attempts) check(new Set(cs.map((c) => c.device_id)).size === 1 && /^[0-9a-f]{32}$/.test(id), `an attempt's counts carry one device ID (${id})`);
  // Each card proof that was done: every step once, and the three timed steps.
  const done = [...attempts.values()].filter((cs) => cs.some((c) => c.event === "step" && c.step === "done"));
  check(done.length === PLAN.proofs.length, `the card proofs that were done sent their step done: ${done.length}`);
  // The first one, the one on a phone that keeps none, and the new card's; and the part's own.
  const cardFirst = done.filter((cs) => cs.findIndex((c) => c.step === "certificates") < cs.findIndex((c) => c.step === "pin")).length;
  check(cardFirst === PLAN.proofs.filter((p) => p.cardFirst).length, `the card was read before the PIN was typed in the card proofs of 取得, and in no other: ${cardFirst}`);
  for (const cs of done) {
    const steps = cs.filter((c) => c.event === "step").map((c) => c.step as string);
    // `open` is the home screen's: a card proof begun again while the home screen stayed (turned away at its start, 8.) has none of its own.
    const order = steps.indexOf("certificates") < steps.indexOf("pin") ? APP_STEPS_CARD_FIRST : APP_STEPS;
    const expected = steps[0] === "open" ? order : order.filter((s) => s !== "open");
    check(JSON.stringify([...steps].sort()) === JSON.stringify([...expected].sort()) && steps.at(-1) === "done", `a card proof that was done sent each step once, from open or read to done: ${steps.join(",")}`);
    // The card signs both at its one tap (#1004): the challenge is in hand before it, the CRL is checked after it, and the card's state is asked last.
    check(JSON.stringify(steps) === JSON.stringify(expected), `the steps came in the app's order: ${steps.join(",")}`);
    const timed = cs.filter((c) => c.event === "duration").map((c) => c.step as string).sort();
    check(JSON.stringify(timed) === JSON.stringify(["crl", "proved", "tree"]), `and how long the CRL, the tree and the proof took: ${timed.join(",")}`);
    check(!cs.some((c) => c.event === "stop"), "and no stop");
  }
  // After the first card proof was done: 複製連結 on step 6, once, under its attempt ID, after its step done. 分享到 Threads and the system's share sheet are on
  // the home screen, where no card proof is under way: no count (spec/counts.md, "Actions of a card proof").
  const after = countsSent.filter((c) => c.event === "action" && typeof c.action === "string" && c.action.startsWith("done_"));
  if (SECTIONS_HERE.includes("firstProof")) {
    const first = done.find((cs) => cs.includes(after[0]!));
    check(
      JSON.stringify(after.map((c) => c.action)) === JSON.stringify(["done_copy_link"]) &&
        first !== undefined &&
        after.every((c) => first.indexOf(c) > first.findIndex((d) => d.event === "step" && d.step === "done")),
      `after the first card proof was done, 複製連結 sent one count, under its attempt ID, and 分享到 Threads none: ${after.map(text).join(" ")}`,
    );
  } else check(after.length === 0, `nothing was copied after a card proof of this part, and no count says so: ${after.map(text).join(" ")}`);
  // The interruptions of 6. and the stops of 7., by their codes; a card that left as an action, with its tap.
  const said = new Set(countsSent.map((c) => (c.event === "action" ? `action:${c.action}:${c.tap}` : c.event === "stop" || c.event === "retry" ? `${c.event}:${c.reason}` : "")));
  // A PIN the card refused ends the card proof (#949): a stop, as a card that was locked before is.
  for (const expected of new Set(SECTIONS_HERE.flatMap((name) => (SECTIONS[name] as Section).counts ?? []))) {
    check(said.has(expected), `the counts say ${expected}`);
  }
  // Every submission carried the card proof device ID of the counts.
  const ids = new Set(countsSent.map((c) => c.device_id));
  check(submittedDeviceIds.length >= PLAN.proofs.length && submittedDeviceIds.every((id) => id !== null && ids.has(id)), `every submission carried the card proof device ID the counts carry: ${JSON.stringify(submittedDeviceIds)}`);
}
const reminderStored = (): string => emulator.shell(`cat ${REMINDER_FILE} 2>/dev/null; true`);
const storedDay = (): string | undefined => /<string name="day">([0-9-]+)<\/string>/.exec(reminderStored())?.[1];

/** The names of what the phone stores of the reminder. */
const reminderNames = (): string => [...reminderStored().matchAll(/name="([a-z]+)"/g)].map((m) => m[1]!).sort().join(",");

/**
 * The reminder set from the home screen (design/copy/app.md, "主畫面"): the first time back from a card proof it is asked about, once;
 * answered 不用, the row says 沒開, in the app opened again too. 提醒我更新 opens the screen of its interval and time, left without
 * saving; again, and 開啟提醒 there sets the defaults and comes back to the home screen, which shows its day.
 */
async function reminderFromHome(shortId: string): Promise<void> {
  console.log("\nthe home screen: the reminder asked about once, then 提醒我更新");
  await atHome("the home screen", 10_000);
  {
    const s = wholeScreen();
    shows(s, "the home screen, the first time back,", [app("home.remind_ask"), app("reminder.turn_on"), app("home.remind_no")]);
    check(!s.includes(app("home.remind")) && !s.includes(app("home.remind_off")), "the home screen, asking: the question is in the place of the reminder's row");
    check(reminderNames() === "", `a card proof done sets no reminder by itself: ${reminderNames()}`);
    shot("home-ask");
    await designShot("app-home-ask-phone.png");
  }
  press(app("home.remind_no"));
  await waitText(app("home.remind_off"), "the reminder's row, after 不用", 10_000);
  check(!wholeScreen().includes(app("home.remind_ask")) && reminderNames() === "asked", `不用: the row says 沒開, and the phone keeps only that it was asked about: ${reminderNames()}`);
  emulator.shell(`am force-stop ${APP}`);
  emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await atHome("the app opened again, after 不用", 20_000);
  {
    const s = wholeScreen();
    check(s.includes(app("home.remind_off")) && !s.includes(app("home.remind_ask")), "the app opened again does not ask about the reminder again");
  }
  press(app("home.remind"));
  await waitText(app("reminder.how_often"), "the screen of the interval and the time");
  check(reminderNames() === "asked", "提醒我更新 stores nothing more of the reminder: the screen of the interval and the time does, on 開啟提醒");
  const next = (weeks: number): string => app("reminder.next", { day: dayText(weeksAfter(today, weeks)), time: NINE });
  {
    shot("reminder-schedule");
    await designShot("app-reminder-2-schedule-phone.png");
    const s = wholeScreen();
    shows(s, "the screen of the interval and the time", [
      app("test_site.mark"), app("reminder.title"), app("reminder.how_often"), app("reminder.weeks_4"), app("reminder.weeks_12"), app("reminder.suggested"),
      app("reminder.weeks_26"), app("reminder.pick_date"), app("reminder.when"), app("reminder.time"), NINE, app("reminder.change"), next(12),
      app("reminder.turn_on"), app("reminder.cancel"),
    ]);
    check(!s.includes(app("reminder.save")) && !s.includes(app("reminder.turn_off")), "the screen of the interval and the time, with the reminder off, says 開啟提醒, not 儲存 or 關閉提醒");
  }
  // The next reminder follows the interval chosen, from today, on the same day of the week.
  press(app("reminder.weeks_4"));
  await waitText(next(4), "the next reminder, a month on", 10_000);
  press(app("reminder.weeks_12"));
  await waitText(next(12), "the next reminder, three months on", 10_000);
  check(true, "the next reminder follows the interval chosen");
  // Left without saving: the home screen as it was, nothing stored.
  press(app("reminder.cancel"));
  await atHome("the home screen again, from the screen of the interval and the time", 10_000);
  check(reminderNames() === "asked", "the screen of the interval and the time, left with 取消, stores nothing");
  // Again, then 開啟提醒 there as it opens: the defaults (this Android asks nothing before it lets an app notify).
  press(app("home.remind"));
  await waitText(app("reminder.how_often"), "the screen of the interval and the time, again");
  press(app("reminder.turn_on"));
  await atHome("the home screen, the reminder on", 10_000);
  check(storedDay() === weeksAfter(today, 12), `the phone stores the day of the next reminder: ${storedDay()}`);
  check(wholeScreen().includes(weeksAfter(today, 12)), "the home screen's row says the day of the next reminder");
  check(reminderNames() === "day,interval,on,time", `the phone stores the reminder's four things and nothing else: ${reminderNames()}`);
  // Opened with the reminder on: 儲存, and the way to turn it off.
  press(app("home.remind"));
  await waitText(app("reminder.save"), "the screen of the interval and the time, the reminder on");
  shows(wholeScreen(), "the screen of the interval and the time, the reminder on,", [next(12), app("reminder.save"), app("reminder.cancel"), app("reminder.turn_off")]);
  shot("reminder-schedule-on");
  await designShot("app-reminder-2-schedule-on-phone.png");
  press(app("reminder.cancel"));
  await atHome("the home screen, the reminder left as it was", 10_000);
  check(!reminderStored().includes(shortId) && !reminderStored().includes("alice"), "the reminder's file has no short ID and no account");
}

/** The settings (design/copy/app.md, "設定"), with an island proof kept, and nothing of the reminder that is on. Back at the home screen. */
async function settingsWithProof(): Promise<void> {
  console.log("\nthe settings");
  await pressBar(app("settings.open"));
  await waitText(app("settings.back"), "the settings");
  {
    shot("settings");
    await designShot("app-settings-phone.png");
    const s = wholeScreen();
    shows(s, "the settings", [
      app("test_site.mark"), app("settings.title"), app("settings.about"), app("settings.version"), app("settings.faq"),
      app("settings.privacy"), app("settings.proof"), app("settings.switch_account"), app("settings.switch_account_now", { account: "@alice" }), app("settings.withdraw", { account: "@alice" }), app("settings.withdraw_means"), app("settings.forget"),
    ]);
    check(!s.some((x) => x.includes("提醒") || x.includes(weeksAfter(today, 12)) || x.includes(NINE)), "the settings say nothing of the reminder");
    check(field("version").text === "dev", `the settings show the build's version: ${field("version").text}`);
  }
  press(app("settings.faq"));
  await sleep(2_000);
  check(onTop().includes(`dat=http://${SITE}/faq`), "the settings: 常見問題 opens the site's /faq in the browser");
  emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await pressBar(app("settings.back"));
  await atHome("the home screen again, from the settings", 10_000);
  check(true, "the settings: 返回 goes back to the home screen");
}

/**
 * The app's notification that is up, as the system describes it, or undefined: its record in the list of
 * notifications posted, up to the next record or the end of that list (not the archive of the ones taken away).
 */
function posted(): string | undefined {
  const lines = emulator.shell("dumpsys notification --noredact").split("\n");
  const at = lines.findIndex((l) => /NotificationRecord\(.*pkg=/.test(l) && l.includes(`pkg=${APP} `));
  if (at < 0) return undefined;
  const end = lines.findIndex((l, i) => i > at && (/NotificationRecord\(/.test(l) || /^ {2}m[A-Z]/.test(l)));
  return lines.slice(at, end < 0 ? undefined : end).join("\n");
}

/**
 * Opens the system's panel of notifications, once it is closed: asked to open while it still closes, Android 10 now and then leaves it
 * closed (14 of 48 times, asked 0.12 to 0.24 s after `collapse`; none of 48 once it was closed, #911). Its window is as tall as the status
 * bar when it is closed, and as the screen otherwise.
 */
async function openNotifications(): Promise<void> {
  const closed = (): boolean => {
    const height = /Window\{\S+ \S+ StatusBar\}:[\s\S]*?Requested w=\d+ h=(\d+)/.exec(emulator.shell("dumpsys window windows"))?.[1];
    if (height === undefined) throw new Error("the system's status bar has no window");
    return Number(height) < emulator.size().height / 2;
  };
  if (!(await waitUntil(closed, 10_000))) throw new Error("the system's panel of notifications did not close");
  emulator.shell("cmd statusbar expand-notifications");
}

/** Waits for the reminder's notification; returns what the system says of it. */
async function notification(what: string): Promise<string> {
  for (const until = clock() + 60_000; clock() < until; await sleep(500)) {
    const ours = posted();
    if (ours !== undefined) return ours;
  }
  throw new Error(`${what}: no notification of the app`);
}

/**
 * Moves the emulator's clock (not the back end's) past `date` at 9 in the evening in Taiwan: past the end of the
 * alarm's window (10 minutes, src/main/…/reminder/Phone.kt), so that the system must deliver it now, whatever
 * other alarms it batches it with.
 */
function eveningOf(date: string): void {
  emulator.shell(`date @${Math.floor(Date.parse(`${date}T21:10:05+08:00`) / 1000)}`);
}

/** The day of the reminder `day`: the notification, 一週後再提醒我 on it, then the notification opening the home screen; then turned off. */
async function reminderComes(day: string): Promise<void> {
  console.log("\nthe reminder's notification");
  check(storedDay() === day, `after the last card proof the reminder is 12 weeks on: ${storedDay()}`);
  eveningOf(day);
  {
    const n = await notification("the reminder's day");
    check(n.includes(`android.title=String (${app("notification.title")})`) && n.includes(`android.text=String (${app("notification.body")})`), "the notification says 該更新島民證明了 and 拿出自然人憑證，花 3 分鐘更新島民證明。");
    check(n.includes(app("notification.snooze")), "the notification has 一週後再提醒我");
    check(!n.includes("alice") && !n.includes("bob"), "the notification names no account");
  }
  // The system's own panel: design/screens/ keeps its sketch of it (design/screens/README.md).
  await openNotifications();
  emulator.tap(await waitText(app("notification.snooze"), "一週後再提醒我 on the notification", 10_000));
  await sleep(2_000);
  emulator.shell("cmd statusbar collapse");
  check(storedDay() === weeksAfter(day, 1), `一週後再提醒我 on the notification: the reminder is 7 days on (${storedDay()})`);
  check(posted() === undefined, "一週後再提醒我 takes the notification away");

  // A week on: the notification opens the home screen, which says it is the reminder.
  const later = weeksAfter(day, 1);
  eveningOf(later);
  await notification("a week on");
  await openNotifications();
  emulator.tap(await waitText(app("notification.title"), "the notification a week on", 10_000));
  await waitText(app("from_notification.note"), "the home screen, opened from the notification", 20_000);
  {
    shot("from-notification");
    await designShot("app-reminder-4-from-notification-phone.png");
    const s = wholeScreen();
    shows(s, "the home screen, opened from the notification,", [app("from_notification.note"), app("notification.snooze")]);
    check(s.includes(HOME_GET) || s.includes(HOME_UPDATE), "opened from the notification: the home screen");
  }
  // Scrolled until the button is the first of the home screen still in sight: what is said in its place is shorter, and was above
  // the screen (#929). The screen goes back to where all of it is.
  toTop();
  const snoozed = app("from_notification.snoozed", { day: dayText(weeksAfter(later, 1)), time: NINE });
  {
    const bar = visible().find((n) => n.text === app("settings.open"))!.bottom;
    const button = find((n) => n.text === app("notification.snooze"), "一週後再提醒我 on the home screen");
    emulator.scrollBy(button.top - bar - 40);
    const nodes = visible();
    const now = nodes.find((n) => n.text === app("notification.snooze"));
    check(now !== undefined && !nodes.some((n) => n.text === app("from_notification.note") && n.top > bar), "scrolled: 一週後再提醒我 is still on the screen, the beginning of the note is not");
    const events = emulator.tapListening(now!);
    check(events.split("\n").some((e) => e.includes("TYPE_ANNOUNCEMENT") && e.includes(snoozed)), "一週後再提醒我 pressed: a screen reader is told when the reminder comes");
  }
  await waitText(snoozed, "the home screen after 一週後再提醒我", 10_000);
  await sleep(1_000);
  shot("from-notification-snoozed");
  /** How high the sentence is drawn on the screen: less than it is, were a part of it above the screen. */
  const said = (): number => {
    const n = visible().find((n) => n.text === snoozed);
    return n === undefined ? 0 : n.bottom - n.top;
  };
  const scrolled = said();
  check(storedDay() === weeksAfter(later, 1), `一週後再提醒我 on the home screen: the reminder is 7 days on (${storedDay()})`);
  // Opened as the notification opens it, and not scrolled: what is under the header stays where it is.
  {
    emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity -f 0x34000000 --ez tw.iamreal.app.FROM_REMINDER true`);
    const button = await waitText(app("notification.snooze"), "the note again", 10_000);
    const boxTop = (): number | undefined => visible().find((n) => n.id === "from-reminder")?.top;
    const before = boxTop();
    emulator.tap(button);
    await waitText(snoozed, "the home screen, not scrolled, after 一週後再提醒我", 10_000);
    await sleep(1_000);
    check(before !== undefined && boxTop() === before, `一週後再提醒我 pressed on a screen not scrolled: it does not move (${before}, ${boxTop()})`);
    const whole = said();
    check(scrolled > 0 && scrolled === whole, `一週後再提醒我 pressed on a screen scrolled down: the whole sentence is on it (${scrolled} of ${whole} pixels of its height)`);
  }

  // The phone keeps no island proof (everything was withdrawn), and the reminder is on: its row is under the introduction's questions.
  check(wholeScreen().includes(weeksAfter(later, 1)), "the introduction, the reminder on: the row says the next reminder");
  press(app("home.remind"));
  // Not 關閉提醒, which is the last of that screen: `press` scrolls to it.
  await waitText(app("reminder.how_often"), "the screen of the interval and the time, from the introduction");
  press(app("reminder.turn_off"));
  await atHome("the home screen, after 關閉提醒", 10_000);
  {
    const s = wholeScreen();
    check(!s.includes(app("home.remind")) && !s.includes(app("home.remind_ask")), "the introduction, the reminder off: no row, and nothing asked");
  }
  check(reminderNames() === "asked", `turned off, the phone keeps only that it was asked about: ${reminderStored()}`);
}

// The sections (parts.ts) ---------------------------------------------------------------

/** The port of the server between the app and the back end. */
let port = 0;
/** The sections gone through, in order. */
const gone: SectionName[] = [];
/** Every short ID a screen showed. */
const shortIds: string[] = [];
/** The island proof the phone keeps: its account and the day it was made, by the back end's clock. */
const island = { shortId: "", account: "", day: today };
const HANDLE = { alice: "@alice", bob: "@bob" };
/** The island proof the phone keeps from now on. */
function keeps(shortId: string, account: string): void {
  if (!shortIds.includes(shortId)) shortIds.push(shortId);
  Object.assign(island, { shortId, account });
}

/**
 * An island proof of the part's own, the shortest way: its sections begin with one that a part before them made in the flow of one phone.
 * What its screens say is read in firstProof; here, that it was recorded, that the phone keeps it, and that the reminder is on.
 */
async function ownProof(account: "alice" | "bob"): Promise<void> {
  console.log(`\nan island proof of this part's own: @${account}`);
  const o = { tapsBefore: taps, taps: 2, handed: pinsHanded + 1, recordsBefore: recordsSent(), doneBefore: countsOfDone() };
  toAsk = { proof: OWN.name, lines: [CARD_PAGE, CARD_IMAGE] };
  await atHome("the home screen");
  await getToSign(account);
  await pinAndTap();
  await waitText(say("app_sign.confirm_title"), "the confirmation", 120_000);
  const opening = new RegExp(`^${say("confirm.short_id", { short_id: "([0-9A-Z]{10})" })}$`);
  const shortId = wholeScreen().map((t) => opening.exec(t)?.[1]).find((x) => x !== undefined) ?? "";
  check(shortId !== "", `the confirmation shows how the card's short ID begins: ${shortId}`);
  emulator.tap(field("declare"));
  await recorded({ name: OWN.name, does: "get", account, newImage: true }, o);
  emulator.tap(await useButton());
  await waitNode((n) => n.id === "hang-copy", "放到 Threads 個人檔案", 20_000);
  press(say("common.done"));
  await waitNode((n) => n.id === "home-card", "the card of the home screen", 20_000);
  // 開啟提醒 of the home screen's question opens the screen of the interval and the time, with the same words at its end.
  press(app("reminder.turn_on"));
  await waitText(app("reminder.how_often"), "the screen of the interval and the time, from the home screen's question");
  press(app("reminder.turn_on"));
  await atHome("the home screen, the reminder on", 10_000);
  check(storedDay() === weeksAfter(today, 12), `開啟提醒 of the home screen's question, and of the screen it opens: the reminder is 12 weeks on: ${storedDay()}`);
  keeps(shortId, `@${account}`);
}

/** A first declaration: @alice. Up to the home screen with the island proof kept. */
async function firstProof(): Promise<void> {
  slow = true;
  const shortId = await cardProof({
    what: "a first declaration: @alice",
    name: "first",
    thorough: true,
    does: "get",
    account: "alice",
    current: "",
    newImage: true,
    date: today,
  });
  await firstFace({ name: "first", pick: FACES.dark, design: "card-proof-app-6-faces-phone.png" });

  // Step 6: the link on the profile.
  await hangStep({ name: "first", at: step(6), shortId, account: HANDLE.alice, buttons: true, design: "card-proof-app-6-hang-phone.png", record: true });
  // The system's back leaves the app. The process goes on and the app opens again at step 6, but the attempt ID of the card proof
  // that was done went with the app: 複製連結 now sends nothing (spec/counts.md, "Actions of a card proof"; countsChecked: one
  // done_copy_link in all).
  emulator.shell("input keyevent KEYCODE_BACK");
  await sleep(1_500);
  check(!new RegExp(`mResumedActivity.*${APP.replaceAll(".", "\\.")}/`).test(onTop()), "step 6: the system's back leaves the app");
  await backToHang();
  const countedBefore = countsSent.length;
  toTop();
  emulator.tap(field("hang-copy"));
  await waitText(say("done.copied"), "the button after the link was copied, in the app opened again", 10_000);
  await sleep(2_000);
  check(!countsSent.slice(countedBefore).some((c) => c.event === "action"), "step 6 in the app opened again: 複製連結 sends no count");
  // 完成: the home screen, with the island proof kept.
  press(say("common.done"));
  await atHome("the home screen, after 完成", 10_000);
  await waitNode((n) => n.id === "home-card", "the card of the home screen", 20_000);
  await homeSaysDone(app("home.finished_got"), "the first island proof");
  check(!anyStep(textsOf(visible())), "the first island proof: six screens, then the home screen with the card");
  await storeShot("phone-4-home.png");
  keeps(shortId, HANDLE.alice);
}

/** The card's page at the Worker, and the home screen with the island proof, which shares its address. */
async function homeAndPage(): Promise<void> {
  const { shortId, account } = island;
  const page = await toBackend("GET", `/p/${shortId}`);
  const html = page.text;
  check(page.status === 200 && html.includes(account), `the Worker's page of the card, /p/${shortId}, lists ${account}`);
  // The card's ordinal as its page writes it, on the card (第 N 張): design/copy/proof-page.md section 1.
  const ordinal = /<p class="card-ordinal">第 ([0-9,]+) 張<\/p>/.exec(html)?.[1] ?? "";
  check(ordinal !== "", `the card's page writes its ordinal, 第 ${ordinal} 張`);
  // The address shared carries the version of the card page's preview, as the answer gave it: the page's own.
  const version = new RegExp(`<meta property="og:image" content="[^"]*/${shortId}/card\\.png\\?v=([0-9a-f]+)">`).exec(html)?.[1];
  check(version !== undefined, "the card's page has an image of its own, whose version the link shared carries");
  // The sentence names the account the card declares on Threads, as the card writes it.
  const text = `${say("done.share_text", { ordinal, platform: THREADS, account })}\nhttp://${SITE}/p/${shortId}?v=${version}`;
  await homeWithProof({ shortId, account, shared: text, port });
}

/** A card proof again, the same day: 更新島民證明 of the home screen, one screen, and the home screen again. */
async function updateTurnedAway(): Promise<void> {
  await cardProof({
    what: "a card proof again: 更新島民證明; too many people on the way",
    name: "again",
    thorough: false,
    does: "update",
    turnedAway: true,
    shortId: island.shortId,
    account: "alice",
    current: "alice",
    date: today,
  });
  await homeSaysDone(app("home.finished_updated"), "更新島民證明");
  check(storedDay() === weeksAfter(today, 12), `the card proof set the reminder again, 12 weeks on: ${storedDay()}`);
}

/**
 * The next day, by the back end's clock and the emulator's. The phone keeps none (忘記, as a phone that is new to the card), and the card
 * has an account. 取得我的島民證明 with that very account typed: the account as it is, straight to the confirmation.
 */
async function nextDayWithTheCardsAccount(): Promise<void> {
  await setClocks(new Date(`${tomorrow}T12:00:00+08:00`));
  island.day = tomorrow;
  await firstWithTheCardsAccount("alice");
}

/**
 * With another account typed: not what the card has. After it, the phone keeps this one.
 * The card's image does not come: the home screen waits for it no longer than 5 seconds (#1015). It is let go before the app's
 * request has waited its 30 seconds.
 */
async function anotherAccountWithoutImage(): Promise<void> {
  const letImageGo = holdAnswer(CARD_IMAGE);
  await anotherAccountTyped("alice", island.day);
  const without = !imageIsNow();
  letImageGo();
  check(without, "an update: the home screen came up without the card's image, which did not come");
  check(await waitUntil(imageIsNow, 20_000), "an update: the card's image is kept once it came, the home screen up");
  await homeSaysDone(app("home.finished_updated"), "updated on a phone that kept nothing");
  check(cardTold(HANDLE.alice).test((await waitNode((n) => n.id === "home-card", "the card of the home screen", 20_000)).description), "the phone keeps the island proof of the card from now on");
  check(storedDay() === weeksAfter(island.day, 12), `the card proof set the reminder again, from its day: ${storedDay()}`);
}

/**
 * 改成別的帳號 of the settings, its four screens, the other account typed before the PIN: @alice gives way to @bob.
 * The first request for this card proof's challenge, the start's (#553), gets no answer: the app asks once more by itself, and the card proof goes on (#404).
 */
async function switchAccount(): Promise<void> {
  const challengesBefore = challengesAsked;
  dropNextChallenge = true;
  const switched = await cardProof({
    what: "改成別的帳號 of the settings: @bob in place of @alice",
    name: "switch",
    thorough: false,
    start: () => pressInSettings(HANDLE.alice, app("settings.switch_account")),
    does: "switch",
    account: "bob",
    current: "alice",
    newImage: true,
    date: island.day,
  });
  check(!dropNextChallenge && challengesAsked - challengesBefore === 2, `step 2: the challenge that got no answer was asked for once more, and the card proof went on (${challengesAsked - challengesBefore} requests)`);
  await hangStep({ name: "switch", at: step(4, 4), shortId: switched, account: HANDLE.bob });
  press(say("common.done"));
  await atHome("the home screen, after 完成", 10_000);
  const bobs = await waitUntil(() => visible().some((n) => n.id === "home-card" && cardTold(HANDLE.bob).test(n.description)), 20_000);
  check(bobs, `the home screen shows the card of ${HANDLE.bob}`);
  await homeSaysDone(app("home.finished_switched", { account: HANDLE.bob }), "改成別的帳號");
  keeps(switched, HANDLE.bob);
}

/** The new card, which the phone keeps from now on. */
async function anotherShortId(): Promise<void> {
  const before = island.shortId;
  const second = await newCard(HANDLE.bob, island.day);
  check(second !== "" && second !== before, `the new card has a short ID of its own: ${second}`);
  keeps(second, HANDLE.bob);
}

/** 停用 @bob 的島民證明 of the settings: two screens, and a third once 上一步 of the confirmation shows the accounts. */
async function withdrawal(): Promise<void> {
  await cardProof({
    what: "停用 @bob 的島民證明 of the settings",
    name: "withdrawal",
    thorough: false,
    start: () => pressInSettings(HANDLE.bob, app("settings.withdraw", { account: HANDLE.bob })),
    does: "withdraw",
    held: secondCard,
    account: "bob",
    current: "bob",
    date: island.day,
  });
  // Everything withdrawn: from step 5 straight to the home screen, the introduction, with the two sentences above it.
  const said = [say("done.withdraw_all"), say("finish.unlink_single", { platform: THREADS })];
  await waitText(said[0]!, "what was done, above the introduction", 10_000);
  shot("home-withdrawn");
  await designShot("app-home-withdrawn-phone.png");
  const now = visible();
  check(said.every((x) => now.some((n) => n.text === x && n.bottom <= homeTop(now))), "everything withdrawn: the two sentences are above the introduction");
  const s = wholeScreen();
  shows(s, "the home screen, everything withdrawn,", [...said, HOME_TITLE, HOME_GET]);
  const absent = [HOME_UPDATE, app("home.share"), app("home.hang"), app("home.faces"), HANDLE.bob, ...wholeHang(HANDLE.bob), ...neverAfter(HANDLE.bob)];
  for (const a of absent) check(!s.includes(a), `the home screen, everything withdrawn, does not say "${a.slice(0, 40)}"`);
  check(!anyStep(s) && keptFiles().length === 0, `everything withdrawn: the phone keeps no island proof (${JSON.stringify(keptFiles())})`);
  check(storedDay() === weeksAfter(island.day, 12), `the reminder that is on is set again by this card proof too: ${storedDay()}`);
  // Said once: the app opened again is the introduction alone.
  emulator.shell(`am force-stop ${APP}`);
  emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await waitText(HOME_GET, "the app opened again, after the withdrawal", 20_000);
  // Read once, from the top: the screen is left at the bottom.
  const reopened = wholeScreen();
  check(!said.some((x) => reopened.includes(x)), "the app opened again says nothing of the withdrawal");
}

/** What each section of parts.ts does. */
const RUN: Record<SectionName, () => Promise<void>> = {
  anotherCardThenCancel,
  noSecureChannel,
  interruptions,
  noClockOfThePin,
  leavingTheApp,
  oldVersionAndNoNfc,
  feedbackForms,
  stoppedTakingCardProofs,
  firstProof,
  reminderFromHome: () => reminderFromHome(island.shortId),
  settingsWithProof,
  homeWithProof: homeAndPage,
  leftAnUpdate: () => leftAnUpdate(HANDLE.alice),
  updateTurnedAway,
  facesFromHome: () => facesFromHome(island.shortId),
  atDailyLimit: () => atDailyLimit(HANDLE.alice),
  pullDown: () => pullDown(island.shortId),
  forgetFromSettings: () => forgetFromSettings(HANDLE.alice),
  firstWithTheCardsAccount: nextDayWithTheCardsAccount,
  anotherAccountTyped: anotherAccountWithoutImage,
  switchAccount,
  updateWithoutAccount: () => updateWithoutAccount(HANDLE.bob),
  noChannelAtTheThirdTap: () => noChannelAtTheThirdTap(HANDLE.bob),
  anotherListTooLate: () => anotherListTooLate(HANDLE.bob),
  pinTypedAgainForTheThirdTap: () => pinTypedAgainForTheThirdTap(HANDLE.bob),
  updateWithAnotherCard: () => updateWithAnotherCard(HANDLE.bob),
  newCard: anotherShortId,
  withdrawal,
  reminderComes: () => reminderComes(weeksAfter(island.day, 12)),
};

/** The emulator's setting for the keyboard on the screen, before the test changed it. */
let imeBefore = "";
try {
  await new Promise<void>((r) => front.listen(0, "127.0.0.1", r));
  port = (front.address() as AddressInfo).port;

  // 3. The app ---------------------------------------------------------------------
  if (process.env.IAMREAL_SKIP_BUILD === undefined) {
    console.log("building the app (build type fake)");
    execFileSync(join(android, "gradlew"), ["-q", ":app:assembleFake"], { cwd: android, stdio: "inherit" });
  }
  emulator.adb("root");
  emulator.adb("wait-for-device");
  emulator.adb("install", "-r", join(android, "app", "build", "outputs", "apk", "fake", "app-fake.apk"));
  // A phone's density, no keyboard drawn over the screen, the clock left alone.
  imeBefore = emulator.shell("settings get secure show_ime_with_hard_keyboard").trim();
  emulator.shell(`wm density ${DENSITY}; settings put secure show_ime_with_hard_keyboard 0; settings put global auto_time 0`);
  // No network but the port forwarded below: what the app opens in a browser (Threads) is asked of no one.
  emulator.shell("svc wifi disable; svc data disable");
  // The emulator's clock is the back end's.
  await setClocks(new Date(backend.now));
  emulator.shell(`pm clear ${APP}`);
  emulator.adb("reverse", `tcp:${DEVICE_PORT}`, `tcp:${port}`);
  emulator.shell("input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard");
  // The reminder's days are the phone's: the test's are Taiwan's.
  if (emulator.shell("getprop persist.sys.timezone").trim() !== "Asia/Taipei") throw new Error("the emulator's time zone is not Asia/Taipei (android/README.md, \"模擬器\")");
  // The splash on a screen of design/screens/'s size: 844 between the system's bars (Android 10's navigation bar is 48 dp).
  if (DESIGN_SCREENS !== undefined) await designSize(STATUS_BAR + 844 + 48);
  // The splash first: the name and the site of app.json, for 1.2 seconds, which may be over before the screen can be read from here.
  // The test's build writes what the first screen had on it (Emulator.firstScreen, #983).
  {
    emulator.shell(`am force-stop ${APP}; am start -n ${APP}/tw.iamreal.app.MainActivity`);
    const seen = emulator.firstScreen(APP);
    if (DESIGN_SCREENS !== undefined && seen.includes(APP_COPY.splash.site)) designCapture("app-splash-phone.png", 844);
    check(seen.includes(APP_COPY.splash.site) && seen.includes(APP_COPY.splash.name), `the app opens on the splash: ${APP_COPY.splash.name} │ ${APP_COPY.splash.site} (${JSON.stringify(seen)})`);
    if (DESIGN_SCREENS !== undefined) await testSize();
  }

  // 4. The sections of this part --------------------------------------------------------
  for (const step of PLAN.steps) {
    const began = Date.now();
    if ("own" in step) await ownProof(step.own);
    else {
      await RUN[step.section]();
      gone.push(step.section);
    }
    console.log(`note   ${"own" in step ? `an island proof of the part's own, @${step.own}` : step.section}: ${Math.round((Date.now() - began) / 1000)} seconds`);
  }

  // What the app's requests say of the phone: nothing. Not Android's own User-Agent, which names the model and the version.
  check(JSON.stringify([...userAgents]) === JSON.stringify(["iamreal"]), `every request of the app to the API and the CRL archive calls itself "iamreal" and nothing more: ${JSON.stringify([...userAgents])}`);

  askingsChecked();
  countsChecked(shortIds);
  // The short ID goes to the API in the bodies of requests only (ADR-0016), never in an address.
  const inAddress = [...asked.keys()].filter((l) => / \/api\//.test(l) && shortIds.some((id) => l.includes(id)));
  check(inAddress.length === 0, `no request of the app to the API has a short ID in its address: ${JSON.stringify(inAddress)}`);

  // What the app left on the emulator: the highest CRL number it used and the card proof device ID, the island proof where this part ends with
  // one, and nothing else. No PIN, no file of a card proof. The reminder's file holds its four things; turned off, only that it was asked about.
  const proofFiles = PLAN.ends.startsWith("@") ? keptFiles() : [];
  check(keptFiles().length === proofFiles.length && proofFiles.includes(KEPT_PREFS) === PLAN.ends.startsWith("@") && proofFiles.every((f) => f === KEPT_PREFS || f === KEPT_IMAGE), `the phone keeps ${PLAN.ends.startsWith("@") ? "the island proof" : "no island proof"} at the end: ${JSON.stringify(keptFiles())}`);
  const stored = emulator.shell(`find /data/data/${APP} -type f`).split("\n").map((l) => l.trim()).filter(Boolean).filter((f) => f !== REMINDER_FILE).sort();
  check(JSON.stringify(stored) === JSON.stringify([`/data/data/${APP}/shared_prefs/card_proof_device_id.xml`, `/data/data/${APP}/shared_prefs/highest_crl_number.xml`, ...proofFiles].sort()), `the app's storage holds the CRL numbers it used and the card proof device ID${proofFiles.length === 0 ? "" : ", the island proof"}, and nothing else: ${JSON.stringify(stored)}`);
  const kept = emulator.shell(`cat /data/data/${APP}/shared_prefs/card_proof_device_id.xml`);
  const keptIds = [...kept.matchAll(/>([0-9a-f]{32})\.(\d{4}-\d{2}-\d{2})</g)];
  check(keptIds.length === 1 && (kept.match(/[0-9a-f]{32}/g) ?? []).length === 1, `the card proof device ID is kept once, with the date it was made on, and no other: ${kept.replace(/\s+/g, " ")}`);
  if (PLAN.ends === "off") check(reminderNames() === "asked" && !/<int|<long|<boolean/.test(reminderStored()), `the reminder's file, turned off, holds only that it was asked about: ${reminderStored()}`);
  else check(reminderNames() === (PLAN.ends === "new" ? "" : "day,interval,on,time"), `the reminder's file holds ${PLAN.ends === "new" ? "nothing" : "its four things only"}: ${reminderStored()}`);
  check(emulator.shell(`grep -r -l ${PIN} /data/data/${APP} /sdcard 2>/dev/null; true`).trim() === "", "the PIN is in no file of the app's or of the shared storage");
} catch (e) {
  check(false, e instanceof Error ? (e.stack ?? e.message) : String(e));
  if (failures > 5) saveFailure();
} finally {
  // The emulator as it was: its own clock, network, density and keyboard setting, the port no longer forwarded, adb not root.
  try {
    emulator.shell(`date @${Math.floor(Date.now() / 1000)}; settings put global auto_time 1; svc wifi enable; svc data enable`);
    emulator.shell(`wm size reset; wm density reset; am force-stop ${APP}`);
    demoStatusBar(false);
    if (/^[01]$/.test(imeBefore)) emulator.shell(`settings put secure show_ime_with_hard_keyboard ${imeBefore}`);
    emulator.adb("reverse", "--remove", `tcp:${DEVICE_PORT}`);
    emulator.adb("unroot");
  } catch {
    // The emulator is gone: nothing to put back.
  }
  for (const res of waitingTaps) res.writeHead(204).end();
  front.closeAllConnections();
  await new Promise((r) => front.close(r));
}

// With every check passed, app-backend.ts goes on to iamreal-verify. What this part went through is read with the other parts' (flow.ts, --all-of).
if (failures === 0) {
  const done: Done = { part: PART, sections: gone, asked: askings.map((a) => ({ proof: a.proof, image: a.image, ms: a.ms! })), lostWindows: emulator.lostWindows };
  writeFileSync(join(out, "done.json"), `${JSON.stringify(done)}\n`);
}
const lost = emulator.lostWindows;
// app-backend.ts prints it as the last of this part, after iamreal-verify; flow.ts --all-of says it of all the parts together.
if (lost > 1) writeFileSync(join(dirname(backendFile), "warning.txt"), `the system gave up the app's window ${lost} times (#898): the computer is too busy for the emulator, or something new is wrong with how the app draws`);
console.log(`\n${failures === 0 ? "all passed" : `${failures} failed`}; times the system gave up the app's window, and it was laid out again: ${lost}`);
process.exit(failures === 0 ? 0 : 1);

// 7. Card proofs stopped ---------------------------------------------------------------
// (A section of parts.ts, before any record.)

/** The maintainer stops taking card proofs, or takes them again: the back end's setting (app-backend.ts, PUT /__app-test/paused). */
async function setPaused(paused: boolean): Promise<void> {
  const res = await toBackend("PUT", "/__app-test/paused", String(paused));
  if (res.status !== 204) throw new Error(`stopping or taking card proofs: HTTP ${res.status}`);
}

/** The app in front again (MainActivity.onResume): the home screen asks the server's config again. */
function bringBack(): void {
  emulator.shell("input keyevent KEYCODE_HOME");
  emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
}

/** The home screen as it is while card proofs are stopped: its sentence in place of its button (design/copy/card-proof.md, step 1). */
async function stepOneStopped(where: string): Promise<void> {
  await waitText(say("before.paused"), `${where}: the home screen's sentence for card proofs stopped`, 20_000);
  const s = wholeScreen();
  shows(s, `${where}, the home screen,`, [HOME_TITLE, say("before.paused"), say("before.why_physical")]);
  check(!s.includes(HOME_GET), `${where}: the home screen has no 取得我的島民證明`);
  // The button comes back near the top, which the whole screen was read past.
  toTop();
}

/** The confirmation stopped at `item` with the server's paused: its sentence and request ID, and only 回到開頭; then back to the home screen, which says so. */
async function stepFiveStopped(item: string, where: string): Promise<void> {
  await waitText(say("stops.paused"), `${where}: stops.paused`, 120_000);
  const s = wholeScreen();
  shows(s, `${where}, step 5,`, [CONFIRM, item, say("common.halted"), say("stops.paused"), say("accounts.restart")]);
  // Stopped at that item: 停在這裡 after its label, the sentence after it.
  const halted = s.indexOf(say("common.halted"));
  check(halted > 0 && s[halted - 1] === item && s[halted + 1] === say("stops.paused"), `${where}: stopped at "${item}" with stops.paused (${JSON.stringify(s.slice(Math.max(0, halted - 1), halted + 2))})`);
  check(s.some((t) => new RegExp(`^${say("stops.request_id", { request_id: "[0-9A-Za-z-]+" })}$`).test(t)), `${where}: the request ID under the sentence`);
  for (const a of [say("progress.retry"), say("app_read.tap_again"), say("app_read.pin_again"), say("common.cancel"), say("stops.submit_failed"), say("stops.report")]) check(!s.includes(a), `${where}: step 5 does not offer or say "${a}"`);
  shot(`paused-5-${where.replaceAll(" ", "-")}`);
  press(say("accounts.restart"));
  await stepOneStopped(`${where}, 回到開頭`);
}

async function stoppedTakingCardProofs(): Promise<void> {
  console.log("\ncard proofs stopped by the maintainer, and taken again");
  // The app opened while card proofs are stopped.
  await setPaused(true);
  emulator.shell(`am force-stop ${APP}`);
  emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await stepOneStopped("opened while card proofs are stopped");
  shot("paused-1-before");
  await designShot("card-proof-app-1-paused-phone.png");

  // Taken again while the app was away: the home screen asks again as it comes back.
  await setPaused(false);
  bringBack();
  await waitText(HOME_GET, "the home screen's 取得我的島民證明, card proofs taken again", 20_000);
  check(!textsOf(visible()).includes(say("before.paused")), "card proofs taken again: the home screen no longer says they are stopped");

  // Stopped after the PIN was typed: challenges answers paused. The challenge the start asks for (#553) is turned away, so
  // that the tap asks for its own first; it is in hand before the panel opens, so no card is asked for and no PIN is
  // handed over. The card proof is over on 感應卡片.
  away("POST /api/v1/challenges", 503, "busy");
  await waitText(HOME_GET, "the home screen's 取得我的島民證明", 20_000);
  await getToSign();
  check((turnAway.get("POST /api/v1/challenges") ?? []).length === 0, "a challenge was asked for by the signing (the start's), and was turned away");
  await setPaused(true);
  {
    const handed = pinsHanded;
    typePin();
    pressSign();
    await waitText(say("stops.paused"), "challenges paused: stops.paused", 60_000);
    const s = wholeScreen();
    shows(s, "challenges paused, 用自然人憑證簽署,", [SIGN, say("stops.paused"), say("accounts.restart")]);
    check(s.some((t) => new RegExp(`^${say("stops.request_id", { request_id: "[0-9A-Za-z-]+" })}$`).test(t)), "challenges paused: the request ID under the sentence");
    for (const a of [say("progress.retry"), say("app_read.pin_again"), say("app_read.tap_again"), say("common.back"), say("stops.report")]) check(!s.includes(a), `challenges paused: the signing does not offer or say "${a}"`);
    check(pinsHanded === handed && waitingTaps.length === 0 && !visible().some(signButton), "challenges paused: no card was asked for, no PIN handed over, and no button for a tap");
    shot("paused-3-challenges");
    // The app opened again: the home screen says so.
    emulator.shell(`am force-stop ${APP}`);
    emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
    await stepOneStopped("challenges paused, the app opened again");
  }

  // Stopped once the card signed: records answers paused, after the confirmation and the proof.
  await setPaused(false);
  bringBack();
  await waitText(HOME_GET, "the home screen's 取得我的島民證明", 20_000);
  await getToSign();
  await pinAndTap();
  await waitText(say("app_sign.confirm_title"), "the confirmation", 120_000);
  await setPaused(true);
  emulator.tap(field("declare"));
  await stepFiveStopped(say("progress.submit"), "records paused");

  // Taken again: the card proof after it goes through.
  await setPaused(false);
  bringBack();
  await waitText(HOME_GET, "the home screen's 取得我的島民證明, card proofs taken again", 20_000);
  taps = 0;
}

// 8. Too many people ---------------------------------------------------------------
// (Called from cardProof, for the card proof again.)

/** The home screen: the config without the mark turned away goes unnoticed; the start turned away keeps the home screen, and says so above its button. */
async function turnedAwayAtStart(): Promise<void> {
  console.log("too many people: the home screen");
  // The config the home screen asks as the app comes back, turned away: the home screen is as it was (docs/api/card-proof.md, `config`).
  const plain = asked.get("GET /api/v1/config") ?? 0;
  away("GET /api/v1/config", 429, "rate_limited");
  bringBack();
  for (let i = 0; i < 100 && (asked.get("GET /api/v1/config") ?? 0) === plain; i++) await sleep(100);
  await atHome("the home screen, its config turned away", 20_000);
  check((turnAway.get("GET /api/v1/config") ?? []).length === 0, "the home screen asked its config as the app came back, and it was turned away");
  for (const a of [say("before.busy"), say("before.paused")]) check(!textsOf(visible()).includes(a), `the home screen's config turned away: the home screen does not say "${a}"`);

  for (const [status, code] of [[503, "busy"], [429, "rate_limited"]] as const) {
    const starts = asked.get("GET /api/v1/config?start") ?? 0;
    const tapsBefore = taps;
    away("GET /api/v1/config?start", status, code);
    startFromHome();
    await waitText(say("before.busy"), `the home screen: too many people (${status})`, 20_000);
    const s = wholeScreen();
    // The island proof kept: the sentence right above the main button, 分享到 Threads; 更新島民證明 stays to be pressed again.
    shows(s, `the home screen, the start turned away (${status}),`, [say("before.busy"), app("home.share"), HOME_UPDATE]);
    check(s.indexOf(say("before.busy")) === s.indexOf(app("home.share")) - 1, `the home screen, ${status}: the sentence is right above the main button`);
    check((asked.get("GET /api/v1/config?start") ?? 0) === starts + 1, `the home screen, ${status}: 更新島民證明 asked config with the mark of a start, once`);
    await sleep(1_000);
    check(waitingTaps.length === 0 && taps === tapsBefore && !anyStep(textsOf(visible())), `the home screen, ${status}: still the home screen, and the app does not wait for a card`);
    if (status === 503) {
      shot("busy-1-before");
      await designShot("card-proof-app-1-busy-phone.png");
    }
  }
  // The start goes through below, with no other config.
  configsBeforeStart = asked.get("GET /api/v1/config") ?? 0;
}

/** The card signed, its state turned away; 再試一次 asks again, the card not held to the phone again, and an update goes on to its submission. */
async function turnedAwayAtCardState(): Promise<void> {
  console.log("too many people: the card's state");
  check((asked.get("GET /api/v1/config") ?? 0) === configsBeforeStart, "the start's config is the card proof's: no other was asked for");
  await waitText(say("stops.too_many"), "用自然人憑證簽署: the card's state turned away", 60_000);
  const s = wholeScreen();
  shows(s, "用自然人憑證簽署, the card's state turned away,", [say("app_sign.title"), STATE_ITEM, say("common.halted"), say("stops.too_many"), say("progress.retry"), say("common.back")]);
  check(!s.includes(say("stops.report")), "the card's state turned away: no 回報問題 (too many people is no error)");
  check(!visible().some(signButton) && !s.includes(say("app_read.tap_again")), "the card's state turned away: 再試一次, and no tap offered");
  shot("busy-3-pin");
  await designShot("card-proof-app-3-busy-phone.png");
  const [tapsBefore, handed, states] = [taps, pinsHanded, asked.get("POST /api/v1/card-state") ?? 0];
  press(say("progress.retry"));
  check(await waitUntil(() => (asked.get("POST /api/v1/card-state") ?? 0) === states + 1, 20_000), "再試一次: the card's state asked once more");
  check(taps === tapsBefore && pinsHanded === handed && waitingTaps.length === 0, "再試一次: the card was not held to the phone again, nor handed the PIN");
}

/** An update stopped at the submission, turned away: stops.too_many, 再試一次 and 取消; 再試一次 sends the same record again, and the card proof goes on. */
async function turnedAwayAtSubmission(): Promise<void> {
  console.log("too many people: the submission");
  const item = say("progress.submit");
  await waitText(say("progress.title"), "the submission, stopped", 300_000);
  await waitText(say("stops.too_many"), "the submission turned away", 10_000);
  const s = wholeScreen();
  shows(s, "the submission turned away,", [say("progress.title"), item, say("common.halted"), say("stops.too_many"), say("progress.retry"), say("common.cancel")]);
  check(!s.includes(say("stops.report")), "the submission turned away: no 回報問題");
  const halted = s.indexOf(say("common.halted"));
  check(halted > 0 && s[halted - 1] === item && s[halted + 1] === say("stops.too_many"), `the submission turned away: stopped at "${item}" (${JSON.stringify(s.slice(Math.max(0, halted - 1), halted + 2))})`);
  for (const a of [say("app_read.tap_again"), say("accounts.restart"), say("stops.submit_failed")]) check(!s.includes(a), `the submission turned away: does not offer or say "${a}"`);
  shot("busy-5-the-submission");
  await designShot("card-proof-app-5-busy-phone.png");
  const [tapsBefore, handed] = [taps, pinsHanded];
  press(say("progress.retry"));
  await sleep(1_000);
  check(taps === tapsBefore && pinsHanded === handed && waitingTaps.length === 0, "再試一次 after the submission: the card was not held to the phone again");
}
