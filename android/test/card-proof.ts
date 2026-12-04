// Card proofs from the app's screens, on an Android emulator, with a fake
// card, against the Worker (worker/) in the local workerd. Nothing real:
// test keys, a card that is not there, a fake MOICA.
//
// The Worker, the keys, the card and the CRLs are web/test/app-backend.ts's,
// which both apps' tests share. It runs this file as its command, and when
// this file ends well has Go's iamreal-verify re-verify the proof log these
// card proofs wrote, record by record:
//
//   cd ../web && IAMREAL_BB=<bb 6.0.0> node --experimental-strip-types test/app-backend.ts \
//     first,refresh,refresh,refresh,switch,withdraw -- node --experimental-strip-types ../android/test/card-proof.ts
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
//    the screen read with uiautomator), six times with the same card, the card
//    held to the phone twice (#949): the certificates, then, with the PIN, both
//    signatures at one tap; the confirmation comes after it and asks for no
//    card. Each way has its own number of steps: a first island proof (six
//    screens, the account typed before the PIN, 放到 Threads last, then the home
//    screen with the card), 更新島民證明 of the home screen (four) and one to
//    change the card's face (換一張卡面); the next day, after 忘記, the card on a
//    phone that keeps none (another account typed: the three choices, 更新島民證明
//    there and a third tap for the list the card had not signed), another
//    account (改成別的帳號 of the settings, six) and its withdrawal (停用 @bob of
//    the settings, three, then the introduction with what was done above it).
//    Between them, without a record: 更新島民證明 at the day's limit, with a card
//    that has no account (a third tap, then 取消), one whose third tap has the
//    PIN typed again, and 取得我的島民證明 typed with the account the card has,
//    after 換一張卡片; the back end's clock and the emulator's are
//    moved a day on. Every sentence it expects on a screen is read from
//    design/copy/card-proof.json. Twice a card with another certificate is
//    held to the phone at a tap that would hand over the PIN (the second, the
//    third): it gets none. A card the secure channel cannot be made with is
//    held there: no PIN goes, the PIN typed is dropped, and the tap is not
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
// 6. What interrupts a card proof (issues #171, #949), before any record is
//    made: a card that leaves at each tap, a PIN the card refuses (once ends
//    the card proof: the home screen says what the card said is left, 2, 1,
//    no number, or that this PIN locked it), a card that was locked before,
//    the PIN on its way when the card leaves (never sent again by itself),
//    NFC turned off after step 2, the app in the background and back, the 5
//    minutes (of the confirmation not pressed, and of a PIN left in its
//    field; the emulator's clock is moved), the app ended by the system. Then
//    the minimum app version (the sentence above the home screen before its
//    start date, the screen in place of the home screen from it on, a field
//    that cannot be read, a config that does not come) and a phone without NFC.
// 7. The maintainer stops taking card proofs, and takes them again (#394, #402;
//    app-backend.ts's PUT /__app-test/paused), before the first declaration:
//    the app opened while stopped (the home screen's sentence in place of its button);
//    stopped after the card was read, so that challenges answers paused before
//    the second tap (no card asked for), then records does after the
//    confirmation (stops.paused, and only 回到開頭); taken again, the first
//    declaration goes through.
// 8. Too many people (ADR-0026, #419), in the card proof again: the server
//    here answers a request as the Worker does when it turns one away
//    (429 rate_limited or 503 busy, Retry-After). The config of the home screen that
//    has no mark turned away: the home screen goes on as it was. The start
//    (config?start) turned away, busy then rate limited: the home screen stays and
//    says so above its button, and the app does not wait for a card. The config
//    the reading asks again, without the mark, turned away: the card is
//    read all the same. Then the challenge (before the second tap), the card's
//    state (after it) and the submission (after the confirmation) turned away:
//    the same request is sent again, and the card is
//    held to the phone no more than in any card proof.
// 9. The counts (spec/counts.md, #433), as the server in between saw them:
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
import { PHOTO_CAMERA, holds, jpegMarkers, jpegSize, noisePng, photo } from "./photo.ts";

const here = dirname(fileURLToPath(import.meta.url));
const android = join(here, "..");
const repo = join(android, "..");
const out = join(android, "test-output");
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
const key = createPrivateKey({ key: Buffer.from(backend.private_key, "base64"), format: "der", type: "pkcs1" }).export({ format: "der", type: "pkcs8" }).toString("base64");
/** The card as the fake build takes it (src/fake/…/FakeCard.kt). `pauseMs`: how long it takes over each thing, so that the panel can be read. */
const card = async (pauseMs = 0): Promise<string> => JSON.stringify({ certificates: backend.certificates, key, pin: PIN, pause_ms: pauseMs });
/**
 * A card that is not the one read: where the app looks for the signing certificate, it has another one
 * (the same two certificates, in the other order). Same key, same PIN: only the comparison keeps the PIN from it.
 */
const otherCard = JSON.stringify({ certificates: [...backend.certificates].reverse(), key, pin: PIN, pause_ms: 0 });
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
/** How many times a card was handed a PIN (src/fake/…/FakeCard.kt tells). */
let pinsHanded = 0;
/** The requests for a challenge that came (`POST /api/v1/challenges`), and whether the next one gets no answer: its connection is closed with the request read (issue #404). */
let challengesAsked = 0;
let dropNextChallenge = false;
/** Whether the phone the app is on has NFC (src/fake/…/FakeCard.kt asks once, when the app opens). */
let phoneHasNfc = true;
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
 * The app's own time, from the submission's answer to its last request for the card; what the server and the drawing take is in none of
 * it. What else this machine does can only add to it, so the shortest of the card proofs tells the app's: an app that waits longer each
 * time does in the shortest too. Of those that ask for the image: the others have `card-page` only, and would be the shortest of an app
 * that is late with the image. The first, where a wait of the first time only would be, has a limit of its own.
 */
const APP_MS = 500;
const FIRST_MS = 1_000;
function ownTimeChecked(): void {
  const said = askings.map((a) => `${a.proof} ${a.ms ?? "never"}`).join(", ");
  console.log(`#880 Android: asked for the card after the submission's answer, in ms: ${said}`);
  check(askings.length === 5, `five card proofs ended in 你的島民證明 (${askings.length})`);
  const withImage = askings.filter((a) => a.image);
  check(withImage.length === 3, `three of them asked for the card's image (${withImage.map((a) => a.proof).join(", ")})`);
  check(Math.min(...withImage.map((a) => a.ms ?? Infinity)) < APP_MS, `你的島民證明: the app asked for the card and its image within ${APP_MS} ms of the submission's answer, in the shortest of the three (${said})`);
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
    if (path === "/__test/phone") return void res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ nfc: phoneHasNfc }));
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
 * "第 2 步，共 6 步": each way's own length (design/copy/card-proof.md, "app 的來意和步數"; #736, 定了的, 14). What this file calls
 * step 2 to step 6 in its messages are that file's sections, whatever number the screen writes.
 */
const step = (n: number, steps = 6): string => say("common.step", { step: n, steps });
/** What the screens of a first island proof say above, by those sections: until the confirmation, whatever becomes of it. */
const [READ, BEFORE, PIN_STEP, CONFIRM] = [step(1), step(2), step(3), step(4)];
/** The accounts as the card has them, shown to an update: its third step, and the way goes on as a first island proof's. */
const UPDATE_ACCOUNTS = step(3);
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
/** Begins a card proof from the home screen. */
const startFromHome = (): void => emulator.tap(find(atHomeButton, "the home screen's button for a card proof"));
/** The introduction's headline, in its two lines. */
const HOME_TITLE = `${app("home.title_1")}\n${app("home.title_2")}`;
/** Where the home screen's first part is, its headline or its card: what stands above it is above everything of it. */
const homeTop = (nodes: Node[]): number => nodes.find((n) => n.id === "home-title" || n.id === "home-card")?.top ?? Number.NaN;
const READ_ITEMS = [say("read.server"), say("read.certificate"), say("read.check"), say("read.crl")];
/** The confirmation in progress: the proof and the submission; the card signed before it (design/copy/card-proof.md, "確認和進行中"). */
const PROGRESS_ITEMS = [say("app_progress.compute", { seconds: 10 }), say("progress.submit")];

/** The panel of a tap, while the card is read or signs: what it says in turn (design/copy/card-proof.md, "app：感應的面板"). */
async function tapWithPanel(o: { signs: boolean; store?: string }): Promise<void> {
  await waitText(say("app_panel.android_wait_title"), "the panel");
  shot("panel-waiting");
  if (o.store !== undefined) await storeShot(o.store, false);
  shows(textsOf(visible()), "the panel, waiting for the card,", [say("app_panel.android_wait_title"), say("app_panel.android_wait"), say("common.cancel")]);
  await hold(await card(6_000));
  await waitText(say("app_panel.reading"), "the panel while the card is read", 20_000);
  shows(textsOf(visible()), "the panel, reading,", [say("app_panel.android_busy_title"), say("app_panel.reading")]);
  if (o.signs) {
    await waitText(say("app_panel.signing"), "the panel while the card signs", 20_000);
    shows(textsOf(visible()), "the panel, signing,", [say("app_panel.android_busy_title"), say("app_panel.signing")]);
  }
  const done = o.signs ? say("app_panel.signed") : say("app_panel.read");
  await waitText(done, "the panel when the card is done", 20_000);
  shot("panel-done");
  shows(textsOf(visible()), "the panel, done,", [say("app_panel.android_done_title"), done]);
}

/** A tap without reading the panel: the card is held to the phone as soon as the app waits for it. */
const tap = async (): Promise<void> => hold(await card());

/**
 * A first island proof, from its step 2 on the screen to the PIN's step: the first tap, 下一步, `account` typed before the PIN
 * (design/copy/card-proof.md, "你的帳號（輸入 PIN 之前）"), 下一步.
 */
async function readToPin(account = "alice"): Promise<void> {
  press(say("app_read.tap_card"));
  await tap();
  await waitText(say("app_read.lift"), "step 2's list to end", 120_000);
  press(say("common.next"));
  await waitText(BEFORE, "the account before the PIN");
  emulator.tap(field("account-threads"));
  emulator.type(account);
  hideKeyboard();
  press(say("common.next"));
  await waitText(PIN_STEP, "the PIN's step");
}

/** The PIN typed and the second tap made, with the card that was read: the card signs both. */
async function pinAndTap(): Promise<void> {
  emulator.tap(field("pin"));
  emulator.type(PIN);
  press(say("app_read.tap_card"));
  await tap();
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
   * What is done about the accounts (design/copy/card-proof.md, "app：感應兩次"), and what the accounts as the card has them
   * say when they are shown (`shows`, `absent`):
   * fill: a first island proof, the account typed before the PIN; the card has none, so the confirmation is next.
   * refresh: a first island proof on a phone that keeps none, `typed` before the PIN, and the card has another account: the
   *   three choices, 更新島民證明 there, and a third tap for the list the card has not signed.
   * switch (from the settings): the other account typed before the PIN; the confirmation is next (`after`: what the accounts
   *   say of the change when 上一步 of the confirmation shows them).
   * withdraw (from the settings), skipped (an update, a face chosen without the card): nothing typed; the confirmation is next.
   */
  accounts: { shows: string[]; absent: string[]; act: { do: "fill"; type: string } | { do: "refresh"; typed: string } | { do: "switch"; type: string; after: string[] } | { do: "withdraw" } | { do: "skipped" } };
  /** Begins the card proof from where the screen is, in place of the home screen's button. */
  start?: () => void | Promise<void>;
  /** How many steps the screens say there are: until the confirmation, by what was pressed; from it on, by what the card proof does. */
  steps: { before: number; from: number };
  /** An update: 上一步 of the confirmation is pressed, which shows the three choices after all, and 更新島民證明 there; one step more. */
  back?: boolean;
  /** At the third tap (`refresh`), another card is held to the phone first, then the card leaves once. */
  otherCardAtLastTap?: boolean;
  /** The server turns requests away as too many people (section 8): the home screen's config, the start, the challenge, the card's state, the submission. */
  turnedAway?: boolean;
  /** The account the card declares before: "" for none. */
  current: string;
  /**
   * Step 5 with one platform (design/copy/card-proof.md, "5. 確認"): the sentence printed as it is (`sentence`), with the
   * date and short ID under it; `unchanged`: confirm.unchanged under them; `linked`: the paragraph of a switch above the points.
   */
  confirm: { intro: string; sentence: string; unchanged: boolean; linked: string | null; button: string; shows: string[]; absent: string[] };
  /** What comes after the submission: 你的島民證明, or the home screen for a card proof that withdrew everything. */
  after: "faces" | "home";
  /** The submission's answer has a version of the card's image the phone has no image of, which the app asks for with `card-page`. */
  newImage?: true;
  date: string;
}

/** One card proof, from the home screen to the screen after the submission (`p.after`), which is left on the screen. Returns the short ID the screens showed. */
async function cardProof(p: Proof): Promise<string> {
  console.log(`\n${p.what}`);
  const tapsBefore = taps;
  const doneBefore = countsOfDone();
  toAsk = p.after === "faces" ? { proof: p.name, lines: p.newImage ? [CARD_PAGE, CARD_IMAGE] : [CARD_PAGE] } : undefined;
  /** What is typed before the PIN: the account of a first island proof, or the other account; null where none is typed. */
  const typedFirst = p.accounts.act.do === "fill" || p.accounts.act.do === "switch" ? p.accounts.act.type : p.accounts.act.do === "refresh" ? p.accounts.act.typed : null;
  const [read, before, pin] = [step(1, p.steps.before), step(2, p.steps.before), step(typedFirst === null ? 2 : 3, p.steps.before)];
  /** The confirmation's number: the fourth where an account was typed before the PIN, otherwise the third. */
  let confirmAt = typedFirst === null ? 3 : 4;
  let steps = p.steps.from;

  // The home screen
  if (p.start === undefined) await atHome("the home screen");
  if (p.thorough) {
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
  if (p.turnedAway) await turnedAwayAtStart();
  await (p.start ?? startFromHome)();

  // Step 2
  await waitText(read, "step 2");
  if (p.thorough) {
    // The demonstration of where the card goes (design/copy/card-proof.md, "示範"): one element to a screen reader; it plays by itself
    // when the step comes up, three rounds, and 停止播放 goes straight to its rest: the card in place.
    {
      const picture = find((n) => n.id === "sense-demo", "the demonstration of step 2");
      check(picture.description === say("app_demo.sense_android"), `step 2's demonstration reads as its one sentence of the copy ("${picture.description.slice(0, 20)}…")`);
      const [stop, replay] = [say("app_demo.stop"), say("app_demo.replay")];
      const says = (label: string): boolean => textsOf(visible()).includes(label);
      check(says(stop) && !says(replay), "step 2: the demonstration plays by itself, and its button says 停止播放");
      press(stop);
      await waitText(replay, "step 2's demonstration stopped", 10_000);
      check(says(replay) && !says(stop), "step 2: 停止播放 stops the demonstration, and its button says 再看一次");
      // Pressing the picture itself does what its words in the corner say.
      emulator.tap(find((n) => n.id === "sense-demo", "the demonstration of step 2"));
      await waitText(stop, "step 2's demonstration played again by pressing it", 10_000);
      emulator.tap(find((n) => n.id === "sense-demo", "the demonstration of step 2"));
      await waitText(replay, "step 2's demonstration stopped by pressing it", 10_000);
      check(true, "step 2: pressing the demonstration plays it again, and stops it");
      if (RECORD_SENSE !== undefined) {
        emulator.adb("emu", "screenrecord", "start", "--fps", "60", "--bit-rate", "12M", "--time-limit", "40", RECORD_SENSE);
        await sleep(1_000);
        press(replay);
        await sleep(28_000);
        emulator.adb("emu", "screenrecord", "stop");
        await waitText(replay, "step 2's demonstration at rest after its three rounds", 10_000);
        check(true, `step 2: the demonstration came to rest by itself after its rounds, recorded as ${RECORD_SENSE}`);
      }
      toTop();
    }
    shot("step-2");
    await designShot("card-proof-app-2-read-android-phone.png");
    {
      // Before the card is read: 感應卡片 on the first screen, right under the demonstration, beside 上一步; no list.
      toTop();
      const now = visible();
      const tapCard = now.find((n) => n.text === say("app_read.tap_card"));
      const back = now.find((n) => n.text === say("common.back"));
      const picture = now.find((n) => n.id === "sense-demo");
      if (check(tapCard !== undefined && back !== undefined && picture !== undefined && tapCard.bottom < emulator.size().height, "step 2: 感應卡片 is on the first screen, without scrolling")) {
        check(picture!.bottom < tapCard!.top, "step 2: 感應卡片 is under the demonstration");
        check(Math.abs(tapCard!.y - back!.y) < 40 && back!.x < tapCard!.x, `step 2: 上一步 and 感應卡片 are side by side, 上一步 on the left (${back!.x},${back!.y} and ${tapCard!.x},${tapCard!.y})`);
        toTop();
      }
    }
    const s = wholeScreen();
    shows(s, "step 2", [say("read.title"), say("app_read.how_android"), say("app_demo.replay"), say("common.back"), say("app_read.tap_card")]);
    // The list comes once 感應卡片 is pressed (#738). Its item read.certificate is also the step's title: on the screen once.
    const items = READ_ITEMS.filter((x) => x !== say("read.title"));
    check(!items.some((x) => s.includes(x)), "step 2: before 感應卡片 is pressed, none of the list's items");
    check(s.filter((t) => t === say("read.title")).length === 1, "step 2: before 感應卡片 is pressed, 讀取卡片 only as the title");
    check(![say("read.component"), say("read.reader")].some((x) => s.includes(x)), "step 2's list has no item of MOICA's component or a card reader");
    // Where on its back differs from one Android phone to another: nothing here says the middle, or not to move the card.
    check(!s.some((t) => t.includes(say("app_read.spot_iphone")) || t === say("app_read.how", { spot: say("app_read.spot_iphone") })), "step 2 does not say where on the phone's back, nor the iPhone's sentence that says not to move the card");
  }
  // The challenge the reading asks for, before the CRL's index (#553), turned away: that is no stop, and the second tap asks for its own first.
  const challengesAtReading = asked.get("POST /api/v1/challenges") ?? 0;
  if (p.turnedAway) away("POST /api/v1/challenges", 429, "rate_limited");
  press(say("app_read.tap_card"));
  if (p.thorough) await tapWithPanel({ signs: false, store: "phone-1-read.png" });
  else await tap();
  await waitText(say("app_read.lift"), "step 2's list to end", 120_000);
  if (p.turnedAway) check((asked.get("POST /api/v1/challenges") ?? 0) - challengesAtReading === 1 && (turnAway.get("POST /api/v1/challenges") ?? []).length === 0, "step 2: the reading asked for a challenge, and was turned away");
  {
    if (p.thorough) shot("step-2-read");
    const s = wholeScreen();
    check(s.filter((t) => t === say("common.done")).length >= 1 && !s.includes(say("common.halted")) && !s.includes(say("common.working")), "step 2: the card was read, its certificate checked, the CRL the Worker mirrored downloaded and checked");
    shows(s, "step 2, done,", [say("app_read.lift"), ...READ_ITEMS, say("common.next")]);
    check(!s.includes(say("app_read.tap_card")), "step 2, done: 感應卡片 gave way to 下一步");
  }
  press(say("common.next"));

  // The account before the PIN (design/copy/card-proof.md, "你的帳號（輸入 PIN 之前）"): a first island proof, and another account.
  const act = p.accounts.act;
  /** Types an account into the Threads field, which is empty. */
  const typeAccount = (account: string): void => {
    emulator.tap(field("account-threads"));
    emulator.type(account);
    hideKeyboard();
    check(field("account-threads").text === account, `the accounts: the field now holds "${account}"`);
    check(!textsOf(visible()).includes(say("accounts.need_one")), "the accounts: once an account is typed, 請至少填一個帳號。 is gone");
  };
  if (typedFirst !== null) {
    await waitText(before, "the account before the PIN");
    shot(`before-${p.name}`);
    const s = wholeScreen();
    const note = say("accounts.preview_note_single", { platform: THREADS });
    shows(s, "the account before the PIN", [say("accounts.title_single", { platform: THREADS }), THREADS, "@", say("app_accounts.preview"), note, say("common.next"), say("common.back"), say("common.cancel")]);
    // The card's state is not known yet: nothing of what the card has now, nor of how many changes are left.
    for (const a of [say("accounts.none_yet"), say("accounts.nothing_now"), say("accounts.declared_now"), say("accounts.refresh"), say("accounts.withdraw", { account: `@${p.current}` }), say("accounts.title"), say("accounts.edit_list"), say("accounts.preview"), ...(p.current === "" ? [] : [`@${p.current}`])]) {
      check(!s.includes(a), `the account before the PIN does not say "${a.slice(0, 40)}"`);
    }
    check(!s.some((t) => t.startsWith(say("accounts.declared_inline", { account: "\u0000" }).split("\u0000")[0]!)), "the account before the PIN does not say what the card has now");
    if (act.do === "switch") shows(s, "the account before the PIN, for another account,", [say("accounts.switch"), say("app_accounts.switches_later")]);
    else {
      shows(s, "the account before the PIN, of a first island proof,", [say("accounts.fill_one_single", { platform: THREADS })]);
      check(!s.includes(say("app_accounts.switches_later")) && !s.includes(say("accounts.switch")), "the account before the PIN, of a first island proof, says nothing of changing it");
    }
    check(field("account-threads").text === "", "the account before the PIN: the field is empty");
    // Nothing typed: 下一步 goes nowhere.
    press(say("common.next"));
    await waitText(say("accounts.need_one"), "the account before the PIN: the sentence for an empty field", 10_000);
    check(true, "the account before the PIN: with nothing typed, 下一步 stays and says 請至少填一個帳號。");
    typeAccount(typedFirst);
    if (p.thorough) await designShot("card-proof-app-4-accounts-phone.png");
    if (p.thorough) await storeShot("phone-3-accounts.png");
    press(say("common.next"));
  }

  // The PIN
  await waitText(pin, "the PIN's step");
  {
    if (p.thorough) shot("step-3");
    const s = wholeScreen();
    // The way to another card before a PIN is sent: under the name.
    shows(s, "the PIN's step", [NAME, say("pin.name_note"), say("app_pin.other_card"), say("app_pin.change_card"), say("app_pin.purpose")]);
    check(!s.includes(say("pin.purpose_single", { platform: THREADS })) && !s.includes(say("pin.purpose")), "the PIN's step does not say the tap only looks the card's account up: the card signs both at it");
    if (p.thorough) {
      shows(s, "the PIN's step", [say("pin.title"), say("pin.card_read"), say("pin.label"), say("app_pin.stays"), say("common.back"), say("app_read.tap_card")]);
      check(!s.includes(say("pin.stays")) && !s.includes(say("pin.pin_characters")), "the PIN's step says 這支手機, and nothing about characters a PIN may not have");
      // Who can look the card's accounts up with the card and the PIN is in the FAQ (ADR-0004).
      check(!s.some((t) => t.includes(say("pin.label")) && t !== say("pin.label") && t !== say("pin.title") && t !== say("app_pin.purpose") && t !== say("app_pin.stays")), "the PIN's step has the two points and no third");
      // 上一步: the account as it was typed; 下一步 there, the PIN's step again.
      press(say("common.back"));
      await waitText(before, "the account before the PIN again, from the PIN's step", 10_000);
      check(field("account-threads").text === typedFirst, `the PIN's step: 上一步 goes back to the account, "${typedFirst}" still in the field`);
      press(say("common.next"));
      await waitText(pin, "the PIN's step again");
      // Without a PIN, no panel.
      press(say("app_read.tap_card"));
      await waitText(say("app_pin.need_pin"), "the sentence for an empty PIN", 10_000);
      check(waitingTaps.length === 0 && !textsOf(visible()).includes(say("app_panel.android_wait_title")), "the PIN's step: with no PIN typed, no panel and no tap");
      // A PIN no card takes: not sent, no panel, and gone (the right PIN typed next into an empty field signs below).
      emulator.tap(field("pin"));
      emulator.type("12345");
      press(say("app_read.tap_card"));
      await waitText(say("app_pin.pin_format"), "the sentence for a PIN no card takes", 10_000);
      check(waitingTaps.length === 0 && !textsOf(visible()).includes(say("app_panel.android_wait_title")), "the PIN's step: a PIN of 5 characters brings no panel and no tap");
    }
  }
  emulator.tap(field("pin"));
  emulator.type(PIN);
  if (p.thorough && (DESIGN_SCREENS !== undefined || STORE_SCREENS !== undefined)) {
    hideKeyboard();
    await designShot("card-proof-app-3-pin-phone.png");
    await storeShot("phone-2-pin.png");
  }
  {
    const s = wholeScreen();
    check(!s.some((t) => t.includes(PIN)), "the PIN's step: the PIN typed is not on the screen");
    check(!s.includes(say("app_pin.need_pin")) && !s.includes(say("app_pin.pin_format")), "the PIN's step: with a PIN typed, no 請輸入 PIN 碼。 and no sentence of the PIN's form");
  }
  if (p.turnedAway) {
    // The challenge is in hand before the panel opens: the reading's was turned away, and so is the one asked for now. Nothing
    // was signed, the PIN was not handed to a card and stays in its field; the button again asks for a challenge, then the tap.
    const handed = pinsHanded;
    away("POST /api/v1/challenges", 429, "rate_limited");
    press(say("app_read.tap_card"));
    await waitText(say("stops.too_many"), "the PIN's step: the challenge turned away", 60_000);
    await sleep(1_000);
    const s = wholeScreen();
    shows(s, "the PIN's step, the challenge turned away,", [pin, say("stops.too_many"), say("app_read.tap_card"), say("common.back")]);
    check(!s.includes(say("stops.report")) && !s.includes(say("progress.retry")) && !s.includes(say("app_read.tap_again")), "the PIN's step, the challenge turned away: no 回報問題, and the button is still 感應卡片");
    check(waitingTaps.length === 0 && pinsHanded === handed && (turnAway.get("POST /api/v1/challenges") ?? []).length === 0, "the PIN's step, the challenge turned away: the app waits for no card, and no PIN was handed over");
    check(field("pin").text !== "", "the PIN's step, the challenge turned away: the PIN is still in its field");
    away("POST /api/v1/card-state", 503, "busy");
  }
  // Tap 2: the card signs the scope string and the declaration code of the list decided before it.
  const [statesBefore, recordsBefore] = [asked.get("POST /api/v1/card-state") ?? 0, asked.get("POST /api/v1/records") ?? 0];
  press(say("app_read.tap_card"));
  if (p.thorough) await tapWithPanel({ signs: true });
  else await tap();
  if (p.turnedAway) await turnedAwayAtCardState(pin, say("confirm.title"));

  // The accounts as the card has them, when what the list the card signed does is not what was pressed.
  if (act.do === "refresh") {
    await waitText(say("accounts.refresh"), "the accounts as the card has them", 120_000);
    shot(`step-4-${p.name}`);
    const account = `@${p.current}`;
    const s = wholeScreen();
    // Still step 2 of the six: the account typed before the PIN was this step.
    shows(s, "the accounts as the card has them", [before, say("accounts.title_single", { platform: THREADS }), ...p.accounts.shows, say("accounts.declared_now"), account, say("accounts.refresh"), say("accounts.refresh_note"), say("accounts.switch"), say("accounts.withdraw", { account }), say("common.cancel")]);
    for (const a of [...p.accounts.absent, say("accounts.title"), say("accounts.edit_list"), say("accounts.switches_limited"), say("accounts.preview"), say("common.next"), say("app_accounts.preview"), say("common.back")]) check(!s.includes(a), `the accounts as the card has them do not say "${a.slice(0, 40)}"`);
    check(field("current-threads").text === account, `the accounts: the card has ${account}, not the @${act.typed} typed before the PIN`);
    // The card signed another list: the line under the button says the card is held to the phone once more.
    shows(s, "the accounts as the card has them", [say("app_accounts.tap_again")]);
    check((asked.get("POST /api/v1/records") ?? 0) === recordsBefore, "the accounts as the card has them: nothing was sent");
    const handed = pinsHanded;
    press(say("accounts.refresh"));
    // The third tap, with the PIN kept since the second: the panel at once, nothing typed.
    await waitText(say("app_panel.android_wait_title"), "the panel of the third tap", 20_000);
    if (p.otherCardAtLastTap) {
      // What stops the third tap says step 5's sentences, where the PIN is, with 再感應一次 and 取消 (design/copy/card-proof.md,
      // "app：感應兩次"). 取消 on its panel first.
      press(say("common.cancel"));
      await waitText(say("app_stops.tap_cancelled"), "the third tap: the sentence for a panel given up", 20_000);
      for (let i = 0; i < 50 && waitingTaps.length > 0; i++) await sleep(100);
      {
        const now = wholeScreen();
        shows(now, "the third tap, its panel given up,", [pin, say("app_stops.tap_cancelled"), say("app_read.tap_again"), say("common.cancel")]);
        check(!now.includes(say("app_read.tap_card")) && !now.includes(say("common.back")) && pinsHanded === handed, "the third tap, its panel given up: no PIN handed over, and the buttons are 再感應一次 and 取消");
        check(!now.includes(say("app_pin.other_card")) && !now.includes(say("app_pin.change_card")), "the third tap: no 換一張卡片, the card is the one that signed");
      }
      press(say("app_read.tap_again"));
      await waitText(say("app_panel.android_wait_title"), "the panel of the third tap again", 20_000);
      // Not the card that was read: it gets no PIN, and the same tap is offered again.
      await hold(otherCard);
      await waitText(say("app_stops.other_card_declare"), "the third tap: the sentence for another card", 20_000);
      {
        const now = wholeScreen();
        shows(now, "the third tap, with another card held to the phone,", [pin, say("app_stops.other_card_declare"), say("app_read.tap_again"), say("common.cancel")]);
        check(!now.includes(say("app_read.tap_card")) && !now.includes(say("common.back")) && pinsHanded === handed, "the third tap: the other card was not handed the PIN, and the button is 再感應一次");
      }
      taps--;
      // The card leaves once it took the PIN: the PIN is kept, the tap again.
      press(say("app_read.tap_again"));
      await hold(leaving("signing"));
      await waitText(say("app_stops.dropped"), "the third tap: the sentence for a card that left after the PIN", 20_000);
      check(pinsHanded === handed + 1, "the third tap: the PIN kept since the second tap was handed to the card");
      taps--;
      press(say("app_read.tap_again"));
      await waitText(say("app_panel.android_wait_title"), "the panel of the third tap again", 20_000);
    }
    await tap();
    [confirmAt, steps] = [4, p.steps.from];
  }

  // The confirmation: the card has signed, nothing is sent yet.
  await waitText(say("confirm.title"), "the confirmation", 120_000);
  let shortId = "";
  {
    shot(`step-5-${p.name}`);
    if (p.thorough) await designShot("card-proof-app-5-confirm-phone.png");
    const s = wholeScreen();
    const unchanged = say("confirm.unchanged");
    shows(s, "the confirmation", [step(confirmAt, steps), p.confirm.intro, p.confirm.sentence, ...(p.confirm.unchanged ? [unchanged] : []), ...(p.confirm.linked === null ? [] : [p.confirm.linked]), ...p.confirm.shows, say("confirm.read_privacy", { privacy_statement: say("confirm.privacy_statement") }), p.confirm.button, say("common.back"), say("common.cancel")]);
    if (!p.confirm.unchanged) check(!s.includes(unchanged), `the confirmation does not say "${unchanged}"`);
    // Not a switch: no paragraph that begins as confirm.linked does (its words before the first account).
    const linkedStart = say("confirm.linked", { previous: "\u0000", account: "\u0000" }).split("\u0000")[0]!;
    if (p.confirm.linked === null) check(!s.some((t) => t.startsWith(linkedStart)), "the confirmation does not say what a switch links");
    // With one platform: the sentence in place of the list, and nothing of a list of several.
    for (const a of [...p.confirm.absent, say("confirm.intro"), say("confirm.listed_together"), say("confirm.withdraw_stays"), say("confirm.date"), say("confirm.short_id_label"), THREADS]) check(!s.includes(a), `the confirmation does not say "${a.slice(0, 40)}"`);
    const opening = new RegExp(`^${say("confirm.dated", { date: p.date, short_id: "([0-9A-Z]{10})" })}$`);
    shortId = s.map((t) => opening.exec(t)?.[1]).find((x) => x !== undefined) ?? "";
    check(shortId !== "", `the confirmation shows how the card's short ID begins: ${shortId}`);
    // The card's state was asked once (and once more where it was turned away), and nothing was sent: the card signed, and the screen waits.
    check((asked.get("POST /api/v1/card-state") ?? 0) - statesBefore === (p.turnedAway ? 2 : 1), `the confirmation: the card's state was asked ${p.turnedAway ? "twice, the first turned away" : "once"}`);
    check((asked.get("POST /api/v1/records") ?? 0) === recordsBefore && waitingTaps.length === 0, "the confirmation: no record was sent, and the app waits for no card");
    if (p.thorough) {
      // The privacy statement, in the browser; back in the app, the confirmation is as it was, and the card proof goes on from it.
      emulator.tap(find((n) => n.id === "confirm-privacy", "the confirmation's line of the privacy statement"));
      await sleep(2_000);
      check(onTop().includes(`dat=http://${SITE}/privacy`), "the confirmation: 隱私權說明 opens the site's /privacy in the browser");
      emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
      await waitText(say("confirm.title"), "the confirmation again, from the browser", 10_000);
    }
  }
  // 上一步 of the confirmation: the accounts as the card has them. The list chosen there is the one the card signed: the
  // confirmation again, and the card is not held to the phone again.
  const tapsAtConfirm = taps;
  if (act.do === "fill") {
    // The card has no account: its field, with what was typed before the PIN.
    press(say("common.back"));
    await waitText(say("accounts.none_yet"), "the accounts as the card has them, from the confirmation", 10_000);
    const s = wholeScreen();
    shows(s, "the accounts as the card has them, from the confirmation,", [before, ...p.accounts.shows, say("common.next"), say("common.cancel")]);
    for (const a of [...p.accounts.absent, say("app_accounts.tap_again")]) check(!s.includes(a), `the accounts as the card has them, from the confirmation, do not say "${a.slice(0, 40)}"`);
    check(field("account-threads").text === act.type, `the confirmation: 上一步 goes back to the accounts with "${act.type}" in the field`);
    press(say("common.next"));
    await waitText(say("confirm.title"), "the confirmation again");
  } else if (act.do === "switch") {
    // The card's account, the field of 改成別的帳號 with what was typed before the PIN, and what the change does and uses up.
    const inline = say("accounts.declared_inline", { account: `@${p.current}` });
    press(say("common.back"));
    await waitText(inline, "the accounts as the card has them, from the confirmation", 10_000);
    {
      shot(`step-4-${p.name}-field`);
      const s = wholeScreen();
      shows(s, "the accounts, from the confirmation of another account,", [before, say("accounts.title_single", { platform: THREADS }), inline, say("accounts.switch"), THREADS, "@", say("app_accounts.preview"), ...act.after, say("accounts.preview_note_single_counted", { platform: THREADS }), say("common.next"), say("common.back"), say("common.cancel"), app("settings.switch_under_way", { account: `@${p.current}` })]);
      check(!s.includes(say("accounts.refresh")) && !s.includes(say("accounts.declared_now")) && !s.includes(say("app_accounts.tap_again")), "the accounts, from the confirmation of another account: no 更新島民證明, and no tap again for the list the card signed");
      check(field("account-threads").text === act.type, `the confirmation: 上一步 goes back to the accounts with "${act.type}" in the field`);
    }
    // 上一步 there: what the card has, with the three choices; then 改成別的帳號, its field empty.
    press(say("common.back"));
    await waitText(say("accounts.refresh"), "the three choices, after 上一步", 10_000);
    {
      const s = wholeScreen();
      shows(s, "the three choices,", [before, ...p.accounts.shows, say("accounts.switch"), say("accounts.withdraw", { account: `@${p.current}` }), say("app_accounts.tap_again")]);
      check(!s.includes(inline), "the accounts: 上一步 goes back to what the card has");
    }
    press(say("accounts.switch"));
    await waitText(inline, "the accounts after 改成別的帳號", 10_000);
    check(field("account-threads").text === "", "the accounts after 改成別的帳號: the field is empty");
    // An empty field goes nowhere: withdrawing is another thing to do.
    press(say("common.next"));
    await waitText(say("accounts.need_one"), "the accounts: the sentence for an empty field", 10_000);
    typeAccount(act.type);
    press(say("common.next"));
    await waitText(say("confirm.title"), "the confirmation again");
  } else if (act.do === "withdraw" || p.back) {
    // What the card has; the same thing pressed there. The accounts are a screen of this card proof from here on: one step more.
    const again = act.do === "withdraw" ? say("accounts.withdraw", { account: `@${p.current}` }) : say("accounts.refresh");
    press(say("common.back"));
    await waitText(again, "the accounts as the card has them, from the confirmation", 10_000);
    const s = wholeScreen();
    check(s.includes(act.do === "withdraw" ? step(3, 4) : step(3)) && s.includes(`@${p.current}`), "the confirmation: 上一步 goes back to what the card has, the third step");
    check(s.includes(say("accounts.switch")) === (act.do !== "withdraw"), `the confirmation: 上一步 goes back to ${act.do === "withdraw" ? "停用 only" : "the three choices"}`);
    // The line of a tap again is not under the list the card signed; beside 更新島民證明 it is under 停用, which is another list.
    const tapAgainAt = s.indexOf(say("app_accounts.tap_again"));
    if (act.do === "withdraw") check(tapAgainAt === -1, "the accounts, from the confirmation: no tap again for the list the card signed");
    else check(tapAgainAt > s.indexOf(say("accounts.withdraw", { account: `@${p.current}` })), "the accounts, from the confirmation: a tap again under 停用 only, not under the list the card signed");
    if (act.do === "withdraw") {
      shot(`step-4-${p.name}`);
      await designShot("card-proof-app-4-withdraw-phone.png");
      shows(s, "the accounts, from the confirmation of a withdrawal,", [say("accounts.title_single", { platform: THREADS }), say("accounts.declared_now"), ...p.accounts.shows, say("common.cancel"), app("settings.withdraw_under_way")]);
      for (const a of [say("accounts.refresh"), say("accounts.refresh_note"), say("common.next"), say("common.back")]) check(!s.includes(a), `the accounts, from the confirmation of a withdrawal, do not say "${a}"`);
      [confirmAt, steps] = [4, 4];
      // 停用's words are above the steps too (settings.withdraw_under_way's heading): the button by its name.
      emulator.tap(field("accounts-withdraw"));
    } else {
      [confirmAt, steps] = [4, 5];
      press(again);
    }
    await waitText(say("confirm.title"), "the confirmation again");
    check(textsOf(visible()).includes(step(confirmAt, steps)), `the confirmation again is "${step(confirmAt, steps)}"`);
  }
  check(taps === tapsAtConfirm && waitingTaps.length === 0, "the list the card signed, chosen again on the accounts: the card was not held to the phone again");

  // The button: the proof and the submission, no card.
  const handedAtConfirm = pinsHanded;
  if (p.turnedAway) away("POST /api/v1/records", 503, "busy");
  press(p.confirm.button);
  if (p.thorough) {
    await waitText(say("progress.title"), "the confirmation in progress", 20_000);
    const s = textsOf(visible());
    shows(s, "the confirmation, in progress,", [step(confirmAt, steps), say("app_progress.keep_open"), ...PROGRESS_ITEMS]);
    for (const a of [say("progress.server"), say("app_read.lift")]) check(!s.includes(a), `the confirmation, in progress, does not say "${a}"`);
    shot("step-5-in-progress");
    await designShot("card-proof-app-5-progress-phone.png");
  }
  if (p.turnedAway) await turnedAwayAtSubmission(step(confirmAt, steps));

  // Recorded: the screen after the submission.
  if (p.after === "home") {
    check(confirmAt === steps, `the confirmation was the last step: "${step(confirmAt, steps)}"`);
    await waitText(HOME_GET, "the introduction, right after the submission", 300_000);
  } else await waitText(step(confirmAt + 1, steps), "你的島民證明", 300_000);
  const tapped = act.do === "refresh" ? 3 : 2;
  check(taps - tapsBefore === tapped, `the card was held to the phone ${tapped} times (${taps - tapsBefore})`);
  check(waitingTaps.length === 0 && pinsHanded === handedAtConfirm, "after the confirmation's button, the card was not asked for, nor handed a PIN");
  check((asked.get("POST /api/v1/records") ?? 0) - recordsBefore === (p.turnedAway ? 2 : 1), `the record was sent ${p.turnedAway ? "twice, the first turned away" : "once"}`);
  // The app sends its counts one after the other, each once the one before was answered, and this process answers nothing while it reads
  // the screen: an app stopped right after this would take `done` with it, never sent (#911).
  check(await waitUntil(() => countsOfDone() === doneBefore + 1, 40_000), "the app sent the count of its step done");
  if (p.after === "faces") {
    const a = askings.at(-1);
    const what = p.newImage ? "card-page and the card's image" : "card-page";
    check(
      a?.proof === p.name && a.ms !== undefined,
      a?.waitedFor === undefined
        ? `你的島民證明 (${p.name}): the app asked for ${what} without waiting for any other answer`
        : `你的島民證明 (${p.name}): the app did not ask for ${[...a.left].join(" and ")} in ${ASKED_WITHIN / 1000} s of the submission's answer; meanwhile it had no answer to ${a.waitedFor.join(", ") || "nothing: it asked for nothing"}`,
    );
  }
  return shortId;
}

/** The activity on top of the screen, and the address it was opened with, as the system reports them. */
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
/** What step 6 says (design/copy/card-proof.md, "6. 掛上去", app): two things, then 我放好了 and 之後再放. */
const wholeHang = (_account: string): string[] => [
  say("hang.title_single", { platform: THREADS }),
  WHY,
  say("hang.copy"),
  say("hang.part_paste", { platform: THREADS }),
  OPEN,
  say("hang.hung"),
  say("hang.later"),
];
/** What step 6 no longer says (#739): the button to the card's page, the words for a card hung before, 下一步. */
const NOT_ON_HANG = [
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
 * Step 6 (design/copy/card-proof.md, "6. 掛上去", app), where an account is new or changed: two things (#739). `buttons`: presses what opens something outside the app. Leaves step 6 on the screen, from its top.
 */
async function hangStep(o: { name: string; shortId: string; account: string; buttons?: boolean; design?: string; record?: boolean }): Promise<void> {
  const link = `${SITE}/p/${o.shortId}`;
  await demonstration(o.record === true);
  toTop();
  shot(`step-6-${o.name}`);
  if (o.design !== undefined) await designShot(o.design);
  const s = wholeScreen();
  shows(s, "step 6", [step(6), ...wholeHang(o.account), link, say("app_demo.replay")]);
  // The words drawn in the demonstration, and the line under it, are not read: a screen reader gets its one sentence.
  check(!s.includes(say("app_demo_hang.found")) && !s.includes(say("app_demo_hang.row_bio")), "step 6: what is drawn in the demonstration is not read");
  check(!DEMO_LINES.some((x) => s.includes(x)), "step 6: the line under the demonstration is not read");
  {
    // 1 above 2: copying the link above the demonstration, the profile's button under it.
    // One look at the screen from the step's top: 複製連結 and the top of the demonstration. 打開 Threads is under it.
    toTop();
    const now = visible();
    const copy = now.find((n) => n.id === "hang-copy");
    const picture = now.find((n) => n.id === "hang-demo");
    if (check(copy !== undefined && picture !== undefined, "step 6: 複製連結 and the top of the demonstration are on the screen together")) {
      check(copy!.bottom < picture!.top, "step 6: 複製連結 is above the demonstration");
    }
    // Scrolled to 打開 Threads: the demonstration, where it is still on the screen, ends above it.
    const open = find((n) => n.text === OPEN, "打開 Threads");
    const demo = visible().find((n) => n.id === "hang-demo");
    check(demo === undefined || open.top >= demo.bottom - 1, "step 6: 打開 Threads is under the demonstration");
    const told = say("done.open_profile", { account: o.account, platform: THREADS });
    check(open.description === told, `step 6: 打開 Threads reads to a screen reader as "${told}" ("${open.description}")`);
  }
  check(!s.includes(app("settings.open")), "step 6 has no 設定 in its header");
  const absent = [...NOT_ON_HANG, say("common.back"), say("done.withdrawn_link"), say("done.share", { platform: THREADS }), app("reminder.title"), app("home.remind_ask"), ...neverAfter(o.account)];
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
 * Before any record: the first tap is given up on the panel and made again; at the second tap a card with another certificate is held to the phone. It gets no PIN; the first card
 * then signs, and 取消 of the confirmation goes back to the home screen: nothing was sent.
 */
async function anotherCardThenCancel(): Promise<void> {
  console.log("\n取消 on the panel, another card at the second tap, then 取消");
  await atHome("the home screen");
  startFromHome();
  await waitText(READ, "step 2");
  // 取消 on the panel: back to the screen as it was, nothing said.
  press(say("app_read.tap_card"));
  await waitText(say("app_panel.android_wait_title"), "the panel");
  press(say("common.cancel"));
  for (let i = 0; i < 50 && waitingTaps.length > 0; i++) await sleep(100);
  const back = textsOf(visible());
  check(waitingTaps.length === 0 && !back.includes(say("app_panel.android_wait_title")) && back.includes(say("app_read.tap_card")) && !back.includes(say("common.halted")), "step 2: 取消 on the panel gives the tap up and leaves the step as it was");
  await readToPin();
  emulator.tap(field("pin"));
  emulator.type(PIN);
  press(say("app_read.tap_card"));
  await hold(otherCard);
  await waitText(say("app_stops.other_card"), "step 3: the sentence for another card", 20_000);
  check(pinsHanded === 0, "step 3: the other card was not handed the PIN");
  // The PIN is kept: the same tap again, with the card that was read.
  check(!textsOf(visible()).includes(say("app_read.tap_card")), "step 3, another card: the button is 再感應一次, not 感應卡片");
  const sent = recordsSent();
  press(say("app_read.tap_again"));
  await tap();
  await waitText(say("confirm.title"), "the confirmation", 120_000);
  check(pinsHanded === 1, "step 3: the card that was read was handed the PIN, once");
  check(textsOf(visible()).includes(CONFIRM), `the confirmation of a first island proof is "${CONFIRM}"`);
  // 取消: the card's signatures are dropped, and nothing was sent.
  press(say("common.cancel"));
  await atHome("the home screen again, after 取消", 20_000);
  await sleep(1_000);
  check(recordsSent() === sent && waitingTaps.length === 0, "the confirmation: 取消 goes back to the home screen, and no record was sent");
  taps = 0;
}

/**
 * Before any record: a card the secure channel cannot be made with, at the tap that would hand over the PIN (design/copy/card-proof.md, "3. 輸入 PIN 碼",
 * app; issue #365). The sentence sends the cardholder to a card reader, so the tap is not offered again with the PIN kept: the PIN is gone
 * and is typed again.
 */
async function noSecureChannel(): Promise<void> {
  console.log("\na card the secure channel cannot be made with, at the second tap");
  const channel = say("app_stops.channel");
  await atHome("the home screen");
  startFromHome();
  await waitText(READ, "step 2");
  await readToPin();
  emulator.tap(field("pin"));
  emulator.type(PIN);
  const handed = pinsHanded;
  press(say("app_read.tap_card"));
  await hold(cardWithoutChannel);
  await waitText(channel, "step 3: the sentence for a card without a secure channel", 20_000);
  {
    // The step is scrolled to its sentence, and its count can be above the screen.
    toTop();
    const s = wholeScreen();
    shows(s, "step 3, no secure channel,", [PIN_STEP, channel, say("common.back"), say("app_read.tap_card")]);
    check(!s.includes(say("app_read.tap_again")) && !s.includes(say("app_read.restart")), "step 3, no secure channel: no 再感應一次");
    check(field("pin").text === "", `step 3, no secure channel: the PIN's field is empty ("${field("pin").text}")`);
    check(pinsHanded === handed, "step 3, no secure channel: the card was not handed the PIN");
  }
  // The PIN is gone: 感應卡片 brings no panel and no tap until it is typed again.
  press(say("app_read.tap_card"));
  await waitText(say("app_pin.need_pin"), "step 3: the sentence for an empty PIN, after the channel failed", 10_000);
  check(waitingTaps.length === 0 && !textsOf(visible()).includes(say("app_panel.android_wait_title")), "step 3, no secure channel: 感應卡片 with the PIN gone brings no panel and no tap");
  // Typed again, with a card whose channel works: the card signs, and the confirmation comes.
  await pinAndTap();
  await waitText(say("confirm.title"), "the confirmation", 120_000);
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
 * What interrupts a card proof, before any record (issues #171, #949; design/copy/card-proof.md, "app：感應兩次"): a tap that
 * did not get to the card's answer is made again alone, and the PIN is sent again only when the card took it once. A PIN the
 * card refuses ends the card proof at once: the home screen says so, with the tries the card says are left.
 */
async function interruptions(): Promise<void> {
  console.log("\na card that leaves, a PIN the card refuses, NFC turned off, the background, the 5 minutes, the app ended");
  const again = say("app_read.tap_again");
  const sent = recordsSent();
  await atHome("the home screen");
  startFromHome();
  await waitText(READ, "step 2");

  // Tap 1: the card leaves while it is read.
  press(say("app_read.tap_card"));
  await hold(leaving("reading"));
  await waitText(say("app_stops.read_dropped_android"), "step 2: Android's sentence for a card that left", 20_000);
  shows(wholeScreen(), "step 2, the card left,", [say("common.halted"), again]);
  press(again);
  await tap();
  await waitText(say("app_read.lift"), "step 2's list to end, at the tap made again", 120_000);
  press(say("common.next"));
  await waitText(BEFORE, "the account before the PIN");
  emulator.tap(field("account-threads"));
  emulator.type("alice");
  hideKeyboard();
  press(say("common.next"));
  await waitText(PIN_STEP, "the PIN's step");

  // A PIN the card refuses, once: the card proof is over, the PIN gone, and the home screen says what the card said is left
  // (design/copy/card-proof.md, "PIN 碼不正確之後"). Each time from the home screen: the card read again, its name seen again.
  const refusing = (o: { tries_left?: number; locked?: boolean }): string => JSON.stringify({ certificates: backend.certificates, key, pin: PIN, pause_ms: 0, ...o });
  const nothing = say("read.pin_incorrect");
  const restart = say("app_before.pin_restart");
  const refusals: { what: string; card: string; lines: string[] }[] = [
    { what: "2 tries left", card: refusing({ tries_left: 2 }), lines: [nothing, say("read.pin_tries_2"), restart] },
    { what: "1 try left", card: refusing({ tries_left: 1 }), lines: [nothing, say("read.pin_tries_1"), restart] },
    { what: "no number the app writes", card: refusing({}), lines: [nothing, say("read.pin_tries_unknown"), restart] },
    { what: "this PIN locked the card", card: refusing({ tries_left: 0 }), lines: [say("app_before.pin_locked"), say("app_before.pin_unlock")] },
  ];
  let first = true;
  for (const r of refusals) {
    if (!first) {
      startFromHome();
      await waitText(READ, "step 2");
      await readToPin();
      check(textsOf(visible()).includes(NAME) && field("pin").text === "", `after a PIN the card refused: the card is read again, its name shown again, the PIN's field empty`);
    }
    first = false;
    const handed = pinsHanded;
    emulator.tap(field("pin"));
    emulator.type(WRONG_PIN);
    press(say("app_read.tap_card"));
    await hold(r.card);
    const notice = r.lines.join("\n");
    await waitText(notice, `the home screen after a PIN the card refused (${r.what})`, 20_000);
    const nodes = visible();
    const s = textsOf(nodes);
    check(s.some(atHomeText) && !anyStep(s), `a PIN the card refused (${r.what}): back at the home screen, not at the PIN's step`);
    check((nodes.find((n) => n.text === notice)?.top ?? Number.NaN) < homeTop(nodes), `a PIN the card refused (${r.what}): the sentences are above everything of the home screen`);
    check(pinsHanded === handed + 1 && waitingTaps.length === 0, `a PIN the card refused (${r.what}): handed to the card once, and the app waits for no card`);
    for (const a of [say("stops.report"), say("app_before.idle")]) check(!s.includes(a), `a PIN the card refused (${r.what}): the home screen does not say "${a.slice(0, 30)}"`);
    if (r.what === "2 tries left") shot("home-pin-refused");
  }

  // A card that was locked before takes no PIN: its own sentence where the PIN is typed, and the only way on is to read a card again.
  startFromHome();
  await waitText(READ, "step 2");
  await readToPin();
  emulator.tap(field("pin"));
  emulator.type(PIN);
  press(say("app_read.tap_card"));
  await hold(refusing({ locked: true }));
  await waitText(say("stops.card_locked"), "the PIN's step: the sentence for a card that was locked before", 20_000);
  {
    const s = wholeScreen();
    shows(s, "the PIN's step, a card locked before,", [PIN_STEP, say("stops.card_locked"), say("app_read.restart")]);
    check(!s.includes(again) && !s.includes(say("app_read.tap_card")) && field("pin").text === "", "the PIN's step, a card locked before: no tap offered, the PIN's field empty");
  }
  press(say("app_read.restart"));
  await waitText(say("app_panel.android_wait_title"), "the panel of a card read again", 20_000);
  await tap();
  await waitText(say("app_read.lift"), "step 2's list to end, read again", 120_000);
  press(say("common.next"));
  await waitText(BEFORE, "the account before the PIN");
  emulator.tap(field("account-threads"));
  emulator.type("alice");
  hideKeyboard();
  press(say("common.next"));
  await waitText(PIN_STEP, "the PIN's step");

  // The card leaves while the PIN is on its way, and never took a PIN before: not sent again, typed again. Not a PIN the card refused.
  let handed = pinsHanded;
  emulator.tap(field("pin"));
  emulator.type(PIN);
  press(say("app_read.tap_card"));
  await hold(leaving("pin"));
  await waitText(say("app_stops.pin_maybe_received"), "the PIN's step: the sentence for a PIN that may have reached the card", 20_000);
  await sleep(2_000);
  {
    const s = textsOf(visible());
    check(pinsHanded === handed + 1 && waitingTaps.length === 0, "the PIN on its way: handed once, and the app waits for no card by itself");
    check(field("pin").text === "" && !s.includes(again), "the PIN on its way: the field is empty, no 再感應一次");
    check(s.includes(PIN_STEP), "the PIN on its way: still the PIN's step, the card proof is not over");
  }
  press(say("app_read.tap_card"));
  await waitText(say("app_pin.need_pin"), "the PIN's step: the sentence for an empty PIN, after the PIN was dropped", 10_000);
  check(waitingTaps.length === 0, "the PIN on its way: 感應卡片 without a PIN brings no tap");

  // The card took the PIN, then left: the PIN is kept, the tap is made again.
  emulator.tap(field("pin"));
  emulator.type(PIN);
  press(say("app_read.tap_card"));
  await hold(leaving("signing"));
  await waitText(say("app_stops.dropped_pin_kept"), "the PIN's step: the sentence for a card that left after the PIN", 20_000);
  {
    const s = wholeScreen();
    shows(s, "the PIN's step, the card left after the PIN,", [again, say("common.back")]);
    check(!s.includes(say("app_read.tap_card")), "the PIN's step, the card left after the PIN: 再感應一次 in the place of 感應卡片");
  }
  // 上一步, and a PIN typed anew: it may be another one, so what the card did with the one before says nothing of it. The card
  // leaves while it is on its way: it is not kept to be sent again, but typed again.
  press(say("common.back"));
  await waitText(BEFORE, "the account before the PIN, from the PIN's step");
  press(say("common.next"));
  await waitText(PIN_STEP, "the PIN's step, after the account");
  check(field("pin").text === "" && !textsOf(visible()).includes(again), "上一步 of the PIN's step and back: the PIN's field is empty, and no 再感應一次");
  handed = pinsHanded;
  emulator.tap(field("pin"));
  emulator.type(PIN);
  press(say("app_read.tap_card"));
  await hold(leaving("pin"));
  await waitText(say("app_stops.pin_maybe_received"), "a PIN typed after one the card took: the sentence for a PIN that may have reached the card", 20_000);
  await sleep(2_000);
  check(pinsHanded === handed + 1 && waitingTaps.length === 0 && field("pin").text === "" && !textsOf(visible()).includes(again), "a PIN typed after one the card took: handed once, its field empty, no 再感應一次");
  // Typed again, and the card takes it and leaves, as before: from here on it is kept.
  emulator.tap(field("pin"));
  emulator.type(PIN);
  press(say("app_read.tap_card"));
  await hold(leaving("signing"));
  await waitText(say("app_stops.dropped_pin_kept"), "the PIN's step again: the sentence for a card that left after the PIN", 20_000);
  // 上一步, the PIN typed, and 取消 on the panel once the card took it and is signing: the field is open, and can be changed. With one
  // character typed again it may be another PIN. The card leaves while it is on its way: it is typed again, not kept to be sent again.
  press(say("common.back"));
  await waitText(BEFORE, "the account before the PIN, from the PIN's step, a second time");
  press(say("common.next"));
  await waitText(PIN_STEP, "the PIN's step, after the account, a second time");
  emulator.tap(field("pin"));
  emulator.type(PIN);
  press(say("app_read.tap_card"));
  await hold(await card(6_000));
  await waitText(say("app_panel.signing"), "the panel while the card signs, before 取消", 20_000);
  press(say("common.cancel"));
  await waitText(say("app_read.tap_card"), "the PIN's step, after 取消 while the card was signing", 30_000);
  check(field("pin").text.length === PIN.length, "取消 while the card was signing: the PIN is in its field");
  emulator.tap(field("pin"));
  emulator.shell("input keyevent KEYCODE_DEL");
  emulator.type(PIN.slice(-1));
  handed = pinsHanded;
  press(say("app_read.tap_card"));
  await hold(leaving("pin"));
  await waitText(say("app_stops.pin_maybe_received"), "a PIN changed after the card took the one before: the sentence for a PIN that may have reached the card", 20_000);
  check(pinsHanded === handed + 1 && field("pin").text === "" && !textsOf(visible()).includes(again), "a PIN changed after the card took the one before: handed once, its field empty, no 再感應一次");
  // Typed again, and the card takes it and leaves: from here on it is kept.
  emulator.tap(field("pin"));
  emulator.type(PIN);
  press(say("app_read.tap_card"));
  await hold(leaving("signing"));
  await waitText(say("app_stops.dropped_pin_kept"), "the PIN's step once more: the sentence for a card that left after the PIN", 20_000);
  // The notifications pulled down and put away: the app was not left, and the PIN is kept.
  await shadeDownAndUp();
  await waitText(again, "the PIN's step again, after the notifications, with 再感應一次", 20_000);
  // 取消 on the panel of the tap made again: the PIN stays kept, 感應卡片 and an open field do not come back.
  press(again);
  await waitText(say("app_panel.android_wait_title"), "the panel of the tap made again");
  press(say("common.cancel"));
  for (let i = 0; i < 50 && waitingTaps.length > 0; i++) await sleep(100);
  await waitText(again, "the PIN's step again, after 取消 on the panel", 10_000);
  check(!textsOf(visible()).includes(say("app_read.tap_card")), "the PIN kept, 取消 on the panel: still 再感應一次, not 感應卡片");
  // NFC turned off since step 2: no PIN goes, the tap is made again.
  handed = pinsHanded;
  press(again);
  await hold(nfc("off"));
  await waitText(say("app_stops.nfc_off_tap"), "the PIN's step: the sentence for NFC turned off", 20_000);
  press(again);
  await hold(otherCard);
  await waitText(say("app_stops.other_card"), "the PIN's step: the sentence for another card, at the tap made again", 20_000);
  check(pinsHanded === handed, "the PIN's step: with NFC off, and with another card, no PIN was handed over");
  // The card leaves while the PIN is on its way again; it took this PIN before, so the PIN is kept.
  press(again);
  await hold(leaving("pin"));
  await waitText(say("app_stops.dropped_pin_kept"), "a PIN the card took before is kept when the card leaves as it is sent", 20_000);
  check(textsOf(visible()).includes(again), "the PIN's step: 再感應一次 again");
  press(again);
  await tap();
  await waitText(say("confirm.title"), "the confirmation, with the PIN typed once since it was last dropped", 120_000);
  check(pinsHanded === handed + 2, "the PIN in memory was handed to the card at each tap made again");

  // More than 5 minutes since the second tap without the confirmation: the signatures are dropped, back to the home screen,
  // which says why. No PIN is on the phone by then, and the sentence does not speak of one.
  const later = clockFromHere();
  later(6 * 60);
  await waitText(say("app_before.confirm_idle"), "the home screen with the sentence of a confirmation not pressed in 5 minutes", 20_000);
  {
    const nodes = visible();
    const top = (text: string): number => nodes.find((n) => n.text === text)?.top ?? Number.NaN;
    check(top(say("app_before.confirm_idle")) < homeTop(nodes), "the home screen, after the 5 minutes: the sentence is above everything of it");
    check(!textsOf(nodes).includes(say("app_before.idle")), "the home screen, after the 5 minutes of the confirmation: not the sentence of a PIN left on the phone");
  }
  shot("step-1-idle");
  later(0);
  startFromHome();
  await waitText(READ, "step 2");
  await readToPin();
  check(field("pin").text === "", "after the 5 minutes: the PIN is typed again");
  press(say("common.back"));
  await waitText(BEFORE, "the account before the PIN, from the PIN's step, after the 5 minutes");
  press(say("common.back"));
  await waitText(READ, "step 2, from the account before the PIN");
  press(say("common.back"));
  await atHome("the home screen, from step 2", 20_000);
  startFromHome();
  await waitText(READ, "step 2");
  await readToPin();
  await pinAndTap();
  await waitText(say("confirm.title"), "the confirmation", 120_000);

  // In the background and back within the 5 minutes: the confirmation as it was left.
  await awayAndBack();
  await waitText(say("confirm.title"), "the confirmation again, after the background", 20_000);
  check(!textsOf(visible()).some((t) => t === say("app_before.idle") || t === say("app_before.confirm_idle")), "the confirmation, back within the 5 minutes: nothing dropped");

  // The app ended by the system, with the card's signatures in memory: from the home screen, with nothing said.
  emulator.shell(`am force-stop ${APP}`);
  emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await atHome("the home screen, after the app was ended", 20_000);
  check(!textsOf(visible()).some((t) => t === say("app_before.idle") || t === say("app_before.confirm_idle")), "the app ended and opened again: the home screen, without a sentence of the 5 minutes");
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
 * 5 minutes from the PIN's first character, whatever is going on by then (issue #947): the PIN is gone and the card proof over, with
 * nothing pressed and the app left in front. Half a minute before, a panel that waits for a card closes. The places of the third tap
 * are [pinTooOldForTheThirdTap]'s. Then two presses that are none.
 */
async function fiveMinutes(): Promise<void> {
  console.log("\nthe 5 minutes from the PIN's first character, and presses that are none");
  const sent = recordsSent();
  const [states, challenges] = ["POST /api/v1/card-state", "POST /api/v1/challenges"];
  const handed = pinsHanded;
  /** The PIN's step of a card proof just begun, the PIN typed; the clock from there. */
  const typed = async (): Promise<(seconds: number) => void> => {
    startFromHome();
    await waitText(READ, "step 2");
    await readToPin();
    const later = clockFromHere();
    emulator.tap(field("pin"));
    emulator.type(PIN);
    return later;
  };
  const over = async (where: string): Promise<void> => {
    await waitText(say("app_before.idle"), `${where}, the 5 minutes over: the home screen with the sentence of the PIN`, 20_000);
    await waitUntil(() => waitingTaps.length === 0);
    const s = textsOf(visible());
    check(waitingTaps.length === 0 && !s.includes(say("app_panel.android_wait_title")) && !s.includes(say("app_panel.signing")), `${where}, the 5 minutes over: no panel, and the app waits for no card`);
  };

  let later = await typed();
  later(4 * 60 + 40);
  await sleep(3_000);
  check(textsOf(visible()).includes(PIN_STEP), "the PIN in its field, 4 minutes and 40 seconds: still there");
  later(5 * 60 + 5);
  await over("the PIN in its field, nothing pressed");
  later(0);

  later = await typed();
  press(say("app_read.tap_card"));
  await waitText(say("app_panel.android_wait_title"), "the panel of the second tap");
  later(4 * 60);
  await sleep(3_000);
  check(waitingTaps.length === 1 && textsOf(visible()).includes(say("app_panel.android_wait_title")), "the panel that waits for a card, 4 minutes: still there");
  later(4 * 60 + 35);
  await over("the panel that waits for a card, half a minute before");
  later(0);
  check(pinsHanded === handed, "the 5 minutes: no PIN was handed to a card");

  // A card that came before signs to the end; then its state is asked for, the PIN still kept.
  later = await typed();
  press(say("app_read.tap_card"));
  let go = holdAnswer(states);
  const askedBefore = asked.get(states) ?? 0;
  await hold(await card(5_000));
  await waitText(say("app_panel.signing"), "the panel while the card signs", 20_000);
  later(4 * 60 + 35);
  check(await waitUntil(() => (asked.get(states) ?? 0) === askedBefore + 1, 40_000), "a card that came before the last half minute: it signed to the end, and its state is asked for");
  later(5 * 60 + 5);
  await over("the card's state asked for");
  go();
  await sleep(2_000);
  check(textsOf(visible()).includes(say("app_before.idle")) && recordsSent() === sent, "the card's state answered after the 5 minutes: nothing comes of it");
  later(0);

  // The system's back while a tap is prepared: the challenge of the reading is too old, and another is asked for before the panel opens.
  startFromHome();
  await waitText(READ, "step 2");
  await readToPin();
  later = clockFromHere();
  later(3 * 60 + 30);
  emulator.tap(field("pin"));
  emulator.type(PIN);
  hideKeyboard();
  go = holdAnswer(challenges);
  const challengesBefore = asked.get(challenges) ?? 0;
  press(say("app_read.tap_card"));
  check(await waitUntil(() => (asked.get(challenges) ?? 0) === challengesBefore + 1, 20_000), "a challenge too old: another is asked for before the tap");
  emulator.shell("input keyevent KEYCODE_BACK");
  await sleep(1_500);
  check(textsOf(visible()).includes(PIN_STEP) && field("pin").text.length === PIN.length && waitingTaps.length === 0, "the system's back while the tap is prepared: still the PIN's step, the PIN in its field, no panel yet");
  go();
  await waitText(say("app_panel.android_wait_title"), "the panel, the challenge answered", 20_000);
  await tap();
  const confirm = await waitText(say("confirm.button_get"), "the confirmation's button", 120_000);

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
  check(apart < 600 && textsOf(visible()).includes(say("confirm.title")) && recordsSent() === sent, `下一步 pressed twice, ${apart} ms apart, the second on the confirmation's button: still the confirmation, and no record was sent`);
  press(say("common.cancel"));
  await atHome("the home screen, after 取消", 20_000);
  later(0);
  check(recordsSent() === sent && pinsHanded === handed + 2, "the 5 minutes: no record was sent, and the PIN was handed to a card at the two taps that had one");
  taps = 0;
}

/**
 * The app left or the phone locked with a PIN on it (issue #947): the PIN is gone when the app is back, and the card proof goes on with it
 * typed again. What counts as leaving is in android/README.md, "什麼算離開 app"; the place of the accounts is [pinTooOldForTheThirdTap]'s.
 */
async function leavingTheApp(): Promise<void> {
  console.log("\nthe app left with a PIN on the phone");
  const sent = recordsSent();
  const handed = pinsHanded;
  const front = `am start -n ${APP}/tw.iamreal.app.MainActivity`;
  const typeIt = (): void => {
    emulator.tap(field("pin"));
    emulator.type(PIN);
  };
  const empty = async (where: string): Promise<void> => {
    await waitText(PIN_STEP, `${where}: the PIN's step again`, 20_000);
    hideKeyboard();
    await waitText(say("app_read.tap_card"), `${where}: 感應卡片`, 10_000);
    const s = textsOf(visible());
    check(field("pin").text === "" && s.includes(say("app_read.tap_card")) && !s.some((t) => t.includes("PIN 碼還在")), `${where}: the PIN's field is empty, to be typed again, and nothing says it is still there`);
    check(waitingTaps.length === 0 && !s.includes(say("app_panel.android_wait_title")), `${where}: no panel, and the app waits for no card`);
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
  startFromHome();
  await waitText(READ, "step 2, on half of a split screen");
  await readToPin();
  typeIt();
  hideKeyboard();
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
  startFromHome();
  await waitText(READ, "step 2");
  await readToPin();
  typeIt();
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
    if (field("pin").text === "") typeIt();
    check(field("pin").text.length === PIN.length, `before ${way}: the PIN is in its field`);
    await leave();
    await empty(way);
  }

  typeIt();
  press(say("app_read.tap_card"));
  await waitText(say("app_panel.android_wait_title"), "the panel of the second tap");
  await awayAndBack();
  await empty("the app left while the panel waits for a card");

  // Kept for the tap again, with the sentence that says so.
  typeIt();
  press(say("app_read.tap_card"));
  await hold(otherCard);
  await waitText(say("app_stops.other_card"), "the PIN's step: the sentence for another card", 20_000);
  await awayAndBack();
  await empty("the app left with the PIN kept for 再感應一次");
  check(pinsHanded === handed, "the app left: no PIN was handed to a card");

  // The tap being prepared: the challenge of the reading is too old, and another is asked for. Back after the PIN's 5 minutes, which went with it.
  const challenges = "POST /api/v1/challenges";
  const later = clockFromHere();
  later(3 * 60 + 30);
  typeIt();
  hideKeyboard();
  const answer = holdAnswer(challenges);
  const challengesBefore = asked.get(challenges) ?? 0;
  press(say("app_read.tap_card"));
  check(await waitUntil(() => (asked.get(challenges) ?? 0) === challengesBefore + 1, 20_000), "a challenge too old: another is asked for before the tap");
  emulator.shell("input keyevent KEYCODE_HOME");
  later(9 * 60);
  await sleep(1_500);
  emulator.shell(front);
  answer();
  await empty("the app left while the tap is prepared, and back after 5 minutes");
  check(pinsHanded === handed, "the app left while the tap is prepared: no PIN was handed to a card");
  later(0);

  // The card's state asked for while the app is left: the card has signed, and the confirmation needs no PIN.
  typeIt();
  const states = "POST /api/v1/card-state";
  const go = holdAnswer(states);
  const before = asked.get(states) ?? 0;
  press(say("app_read.tap_card"));
  await tap();
  check(await waitUntil(() => (asked.get(states) ?? 0) === before + 1, 40_000), "the card signed, and its state is asked for");
  await awayAndBack();
  go();
  await waitText(say("confirm.title"), "the app left while the card's state is asked for: the confirmation", 60_000);
  press(say("common.cancel"));
  await atHome("the home screen, after 取消", 20_000);
  check(recordsSent() === sent && pinsHanded === handed + 1, "the app left: no record was sent, and one PIN was handed to a card");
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

  // The start date comes with the home screen on the screen: the tap of step 2 is not made, and the home screen is replaced.
  const before = emulatorNow();
  const started = Date.now();
  emulator.shell(`date @${Math.floor(Date.parse(`${tomorrow}T00:00:30+08:00`) / 1000)}`);
  startFromHome();
  await waitText(READ, "step 2");
  press(say("app_read.tap_card"));
  await waitText(say("app_before.too_old_title"), "the screen in place of the home screen, from step 2", 20_000);
  check(waitingTaps.length === 0, "from the start date: step 2 stops before it waits for a card");
  emulator.shell(`date @${before + Math.round((Date.now() - started) / 1000)}`);
  await awayAndBack();
  await waitText(soon, "the home screen again, the clock back before the start date", 20_000);

  // The start date comes after the card was read: step 3 asks no card for the PIN.
  startFromHome();
  await waitText(READ, "step 2");
  await readToPin();
  {
    const at = emulatorNow();
    const since = Date.now();
    const handedBefore = pinsHanded;
    // Before the PIN is typed: its own 5 minutes are not what stops this tap.
    emulator.shell(`date @${Math.floor(Date.parse(`${tomorrow}T00:00:30+08:00`) / 1000)}`);
    emulator.tap(field("pin"));
    emulator.type(PIN);
    press(say("app_read.tap_card"));
    await waitText(say("app_before.too_old_title"), "the screen in place of the home screen, from step 3", 20_000);
    check(waitingTaps.length === 0 && pinsHanded === handedBefore, "from the start date: step 3 stops before it waits for a card, no PIN handed over");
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
    check(![HOME_TITLE, HOME_GET, HOME_UPDATE, say("app_read.tap_card")].some((x) => s.includes(x)), "an old version: no step, no 下一步");
  }
  shot("step-1-too-old");
  press(update);
  await sleep(2_000);
  check(onTop().includes(STORE_PAGE), "an old version: the button opens the app's page of Google Play outside the app");
  emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  await waitText(say("app_before.too_old_title"), "the app again, still replaced", 20_000);

  // A minimum version the app cannot read: the home screen as usual, and step 2 stops before the card, as for any config it cannot read.
  minApp = { value: "2" };
  await awayAndBack();
  await atHome("the home screen, with a minimum version that cannot be read", 20_000);
  startFromHome();
  await waitText(READ, "step 2");
  press(say("app_read.tap_card"));
  await waitText(say("stops.server_unreadable", { code: "malformed_response" }), "step 2: the sentence for a config that cannot be read", 20_000);
  check(waitingTaps.length === 0, "a minimum version that cannot be read: step 2 stops before it waits for a card");
  // A config that does not come.
  minApp = "unanswered";
  press(say("app_read.restart"));
  await waitText(say("stops.server_unreadable", { code: "network" }), "step 2: the sentence for a server that does not answer", 40_000);
  check(waitingTaps.length === 0, "a config that does not come: step 2 stops before it waits for a card");
  // The back end's own again: the card is read.
  minApp = undefined;
  press(say("app_read.restart"));
  await tap();
  await waitText(say("app_read.lift"), "step 2's list to end, with the back end's own config", 120_000);
  press(say("common.back"));
  await atHome("the home screen");

  // A phone whose NFC is not there when the card is asked for: the home screen is replaced.
  startFromHome();
  await waitText(READ, "step 2");
  press(say("app_read.tap_card"));
  await hold(nfc("none"));
  await waitText(say("app_before.no_nfc_title"), "the screen in place of the home screen, from step 2", 20_000);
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
    check(![HOME_TITLE, HOME_GET, HOME_UPDATE, say("app_read.tap_card")].some((x) => s.includes(x)), "a phone without NFC: no step, no 下一步");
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

  // From a card proof that stopped: step 3's card state answered with an error, with a request ID.
  const REQUEST_ID = "3f9c2a7e5b1d4c80";
  startFromHome();
  await waitText(READ, "step 2");
  await readToPin();
  // The app does not keep the system from taking a picture of the screen, even of step 3, which shows the card's name (ADR-0041).
  {
    const ours = emulator.shell("dumpsys window windows").split(/\n(?=  Window #)/).filter((w) => w.includes(`${APP}/tw.iamreal.app.MainActivity`));
    check(ours.length > 0 && ours.every((w) => /\bfl=/.test(w) && !/\bSECURE\b/.test(w)), "step 3, with the card's name: the app's window is not FLAG_SECURE, so a screenshot can be taken");
  }
  failNext.set("POST /api/v1/card-state", { status: 500, code: "internal", requestId: REQUEST_ID });
  emulator.tap(field("pin"));
  emulator.type(PIN);
  press(say("app_read.tap_card"));
  await tap();
  const idLine = say("stops.request_id", { request_id: REQUEST_ID });
  await waitText(idLine, "step 3: the request ID of the card state that failed", 60_000);
  shot("feedback-from-stop");
  {
    const s = wholeScreen();
    const at = (t: string): number => s.indexOf(t);
    shows(s, "step 3, the card state failed,", [say("stops.server_unreadable", { code: "internal" }), idLine, say("stops.report"), say("app_read.restart")]);
    check(at(say("stops.server_unreadable", { code: "internal" })) < at(idLine) && at(idLine) < at(say("stops.report")) && at(say("stops.report")) < at(say("app_read.restart")), "step 3: the sentence, the request ID, 回報問題, then the button");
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
  // 返回: step 3 as it stopped. The system's back: step 2, then the home screen.
  await pressBar(app("settings.back"));
  await waitText(idLine, "step 3 as it stopped, after 返回", 10_000);
  emulator.shell("input keyevent KEYCODE_BACK");
  await waitText(READ, "step 2, after the system's back", 10_000);
  emulator.shell("input keyevent KEYCODE_BACK");
  await atHome("the home screen, after the system's back", 10_000);
}

// 4¾. The home screen with an island proof (#731) ----------------------------------------

/** The files of the island proof the phone keeps (ADR-0016): its public content, and the card's image when the server drew one. */
const KEPT_PREFS = `/data/data/${APP}/shared_prefs/island_proof.xml`;
const KEPT_IMAGE = `/data/data/${APP}/files/island_proof_card.png`;
/** The names it keeps its values under (src/main/…/home/KeptProofs.kt). */
const KEPT_NAMES = new Set(["short_id", "account", "ordinal", "last_card_proof", "face_code", "face_name", "face_credit", "card_image_version", "image_version", "face_permit", "face_permit_expires"]);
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
  await atHome("the home screen, after 我放好了", 10_000);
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

  // 放到 Threads 個人檔案上: step 6 for the account kept, out of the count; 我放好了 and 之後再放 both lead back here.
  for (const way of ["hang.hung", "hang.later"]) {
    press(app("home.hang"));
    // Not 打開 Threads: it is further down than the screen.
    await waitText(say("hang.part_paste", { platform: THREADS }), "step 6 from the home screen", 10_000);
    if (way === "hang.hung") {
      const s = wholeScreen();
      shows(s, "step 6 from the home screen,", wholeHang(o.account));
      check(!anyStep(s) && ![say("common.next"), say("common.back"), app("settings.open")].some((x) => s.includes(x)), "step 6 from the home screen: no step, no 下一步, 上一步 or 設定");
    }
    press(say(way));
    await atHome(`the home screen, after ${say(way)}`, 10_000);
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
/** The faces on the screen (their tiles read as their names), left to right and top to bottom. */
const faceTiles = (): Node[] => visible().filter((n) => n.id.startsWith("face-")).sort((a, b) => a.top - b.top || a.left - b.left);
/** The categories' tabs on the screen (each reads as its name), left to right. */
const categoryTabs = (): Node[] => visible().filter((n) => n.id.startsWith("faces-category-")).sort((a, b) => a.left - b.left);
/** The button of the page of faces. At the bottom of the screen, where `find` takes nothing for being there whole. */
const useButton = (): Promise<Node> => waitNode((n) => n.id === "faces-use", "the button of the page of faces");
const faceRequests = (): { previews: number; chosen: number } => ({ previews: asked.get("POST /api/v1/face-preview") ?? 0, chosen: asked.get("POST /api/v1/card-face") ?? 0 });

/** The card's image and the row's thumbnails: the requests of what 你的島民證明 shows first. */
let pictureLines: string[] = [];

/** Waits until each of [pictureLines] was answered, for 20 seconds at most. */
async function picturesAnswered(): Promise<void> {
  const submitted = sentAt.get(SUBMISSION)!;
  const list = JSON.parse(await (await fetch(`${backend.origin}/api/v1/faces`)).text()) as { faces: { code: string; thumbnail: string }[]; row: string[] };
  pictureLines = [CARD_IMAGE, ...list.row.map((code) => `GET ${list.faces.find((f) => f.code === code)!.thumbnail}`)];
  const came = (line: string): boolean => (line.startsWith("GET") ? sentAt.has(line) : (sentAt.get(line) ?? 0) > submitted);
  await waitUntil(() => pictureLines.every(came), 20_000);
}

/** The server answering as on an ordinary network, how long after the submission's answer the card and the row's thumbnails had all come (#880). */
function soonAfterTheSubmission(): void {
  const submitted = sentAt.get(SUBMISSION)!;
  const ms = Math.max(...pictureLines.map((line) => (sentAt.get(line) ?? Infinity) - submitted));
  console.log(`#880 Android: the card and the row's thumbnails came ${ms} ms after the submission's answer`);
  for (const line of [CARD_PAGE, "GET /api/v1/faces", ...pictureLines]) {
    console.log(`   ${line.slice(0, 40)}: asked ${askedAt.get(line)! - submitted} ms after it, answered after ${sentAt.get(line)! - submitted} ms, of which the back end here ${tookMs.get(line)} ms`);
  }
  check(pictureLines.every((line) => !line.startsWith("GET") || sentAt.get(line)! < submitted), "你的島民證明: the row's thumbnails came before the submission");
  const own = askings.at(-1)!.ms ?? Infinity;
  check(own < FIRST_MS, `你的島民證明, the first time: the app asked for the card within ${FIRST_MS} ms of the submission's answer (${own} ms)`);
  slow = false;
}

/**
 * 你的島民證明, right after the submission (design/copy/card-proof.md, "你的島民證明和卡面"): the card, the row of faces as the
 * server lists them, 看全部, 下一步. A face pressed is the one chosen (#879): the card is shown with it, and it is sent once
 * the presses stop, or by 下一步, once in all. Nothing pressed, nothing is sent.
 * `wanted`: the face chosen before the card proof (from the page of faces), which the app sends by itself once this screen is
 * there; `chosenBefore`: how many were sent before that card proof.
 * `at`: its number. `then`: what 下一步 leads to, step 6 where an account is new or changed, the home screen otherwise.
 */
async function facesStep(o: { name: string; at: string; then: "hang" | "home"; pick?: keyof typeof FACES; wanted?: { face: keyof typeof FACES; chosenBefore: number }; viaPage?: keyof typeof FACES; design?: string }): Promise<void> {
  console.log(`\n你的島民證明 (${o.name})`);
  await waitText(say("faces.title"), "你的島民證明", 20_000);
  await waitNode((n) => n.id === `face-${FACES.light.code}`, "the row of faces", 20_000);
  if (slow) soonAfterTheSubmission();
  let before = faceRequests();
  {
    shot(`step-6-faces-${o.name}`);
    if (o.design !== undefined) await designShot(o.design);
    const s = wholeScreen();
    shows(s, "你的島民證明", [o.at, say("faces.title"), say("faces.pick"), say("faces.all"), say("common.next")]);
    const row = faceTiles();
    check(JSON.stringify(row.map((n) => n.description)) === JSON.stringify([FACES.dark.name, FACES.light.name]), `你的島民證明: the row in the server's order, each face read as its name: ${JSON.stringify(row.map((n) => n.description))}`);
    check(![say("common.back"), say("faces.unavailable"), say("app_faces.not_changed"), say("hang.copy")].some((x) => s.includes(x)), "你的島民證明: no 上一步, nothing of step 6 yet");
    if (o.wanted !== undefined) {
      const { face, chosenBefore } = o.wanted;
      await waitText(faceLine(FACES[face].name), "the face chosen before the card proof, under the card", 20_000);
      check(true, `你的島民證明: the face picked before the card proof (${FACES[face].name}) is the card's`);
      // Sent while this screen is up, maybe after `before` was read: what 下一步 sends is counted from there on.
      check(await waitUntil(() => faceRequests().chosen > chosenBefore, 20_000), "你的島民證明: the face picked before the card proof was sent before 下一步");
      before = faceRequests();
    }
  }
  if (o.pick !== undefined) {
    const f = FACES[o.pick];
    // The row's faces are drawn before one is pressed (#880), each once; the card has the one the server draws itself.
    const row = 2;
    await waitUntil(() => faceRequests().previews >= row, 20_000);
    emulator.tap(find((n) => n.id === `face-${f.code}`, `the face ${f.code} in the row`));
    await waitText(faceLine(f.name), "the line of the face picked", 20_000);
    await sleep(1_000);
    check(faceRequests().previews === row, `你的島民證明: the server drew the row's faces before one was pressed, and nothing more once it was (face-preview: ${faceRequests().previews})`);
  }
  if (o.viaPage !== undefined) {
    // 看全部, with the permit of the card proof just done: a face pressed is chosen, and 選好了 goes back to 你的島民證明.
    const f = FACES[o.viaPage];
    emulator.tap(find((n) => n.id === "faces-all", "看全部"));
    await waitText(say("faces.back"), "the page of faces, with a permit", 20_000);
    {
      shot(`faces-page-${o.name}`);
      const s = wholeScreen();
      check(!s.includes(say("faces.page_title")), "the page of faces: no title (#900, 5)");
      check(categoryTabs().some((n) => n.description === f.categoryName), `the page of faces with a permit: the category ${f.categoryName}`);
      check(!s.includes(say("app_faces.use_after_check")), "the page of faces with a permit: 選好了, no card proof asked for");
    }
    emulator.tap(find((n) => n.id === `faces-category-${f.category}`, `the category ${f.category}`));
    emulator.tap(await waitNode((n) => n.id === `face-${f.code}`, `the face ${f.code}`));
    await waitText(faceLine(f.name), "the line of the face picked", 20_000);
    press(say("faces.back"));
    await waitText(say("faces.pick"), "你的島民證明 again, after 選好了", 20_000);
    check(wholeScreen().includes(faceLine(f.name)), `你的島民證明 after 選好了: the card is ${f.name}`);
    // Nothing else pressed: sent once the presses stopped (ui/Model.kt, QUIET_MS).
    await waitUntil(() => faceRequests().chosen > before.chosen, 10_000);
    await sleep(3_000);
    const sent = faceRequests().chosen - before.chosen;
    check(sent === 1 + (o.pick === undefined ? 0 : 1), `the face pressed was chosen on its own, once (${sent})`);
  }
  const beforeNext = faceRequests();
  press(say("common.next"));
  const left = await waitUntil(() => {
    const now = visible();
    return o.then === "home" ? now.some(atHomeButton) : textsOf(now).includes(step(6)) && !textsOf(now).includes(say("faces.title"));
  }, 20_000);
  check(left, `下一步 left 你的島民證明 for ${o.then === "home" ? "the home screen" : "step 6"}: ${JSON.stringify(textsOf(visible()))}`);
  if (o.viaPage !== undefined) check(faceRequests().chosen === beforeNext.chosen, "下一步 after 選好了: nothing more is chosen");
  const after = faceRequests();
  check(after.chosen === before.chosen + (o.pick === undefined ? 0 : 1) + (o.viaPage === undefined ? 0 : 1), o.pick === undefined ? "你的島民證明: nothing pressed, 下一步 chooses nothing" : `你的島民證明: 下一步 chose the face, once (${after.chosen - before.chosen})`);
}

/**
 * 換一張卡面 of the home screen (#736, 定了的, 21 to 23; #900, #902). The app started again, with the permit the phone kept:
 * a face pressed, 選好了, and the server has it, of a request with the permit and the face alone; no card is held to the
 * phone and no PIN typed. Three months on by the phone's clock, the permit is deleted and the page is the one without a
 * permit: it asks card-page once for the day's records; a face is previewed without the card; 更新島民證明後換上 is
 * 更新島民證明 without step 4, and the face is the card's right after it, on 你的島民證明. The permit of before that record,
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
    await waitText(say("faces.back"), "the page of faces, with the permit the phone kept", 20_000);
    await waitNode((n) => n.id.startsWith("face-"), "the faces of the first category", 20_000);
    if (first) {
      shot("faces-page-kept-permit");
      await designPage("app-faces-phone.png");
      const s = wholeScreen();
      check(![say("faces.page_title"), say("app_faces.use_after_check"), say("app_faces.daily_limit", { count: 3 })].some((x) => s.includes(x)), "the page of faces with the kept permit: 選好了 only, no title, nothing of an update");
      await sleep(1_000);
      check(pages() === before, `with a permit, the day's records are not asked for (${pages() - before})`);
      first = false;
    }
    emulator.tap(await waitNode((n) => n.id === `faces-category-${f.category}`, `the category ${f.category}`));
    emulator.tap(await waitNode((n) => n.id === `face-${f.code}`, `the face ${f.code}`));
    await waitText(faceLine(f.name), "the line of the face picked", 20_000);
    press(say("faces.back"));
    await atHome("the home screen, the server having the face", 20_000);
    check(JSON.stringify(faceChoices.slice(sent)) === JSON.stringify([["face", "face_permit"]]), `選好了 chose the face once, with the permit and the face alone: ${JSON.stringify(faceChoices.slice(sent))}`);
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
    await designPage("app-faces-update-phone.png");
    const s = wholeScreen();
    shows(s, "the page of faces from the home screen", [say("app_faces.use_after_check")]);
    check(!s.includes(say("faces.back")) && !s.includes(app("settings.open")) && !s.includes(say("faces.page_title")), "the page of faces without a permit: no 選好了, no 設定, no title");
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
    what: "換一張卡面 from the home screen: 更新島民證明 without step 4, the face chosen after it",
    name: "face",
    thorough: false,
    start: () => press(say("app_faces.use_after_check")),
    steps: { before: 4, from: 4 },
    back: true,
    accounts: { shows: [], absent: [], act: { do: "skipped" } },
    current: "alice",
    confirm: { intro: say("confirm.intro_sentence"), sentence: say("confirm.sentence", { platform: THREADS, account: "@alice" }), unchanged: true, linked: null, button: say("confirm.button_refresh"), shows: [], absent: [] },
    after: "faces",
    date: today,
  });
  await facesStep({ name: "face", at: step(5, 5), then: "home", wanted: { face: "light", chosenBefore } });
  check(faceRequests().chosen === chosenBefore + 1, `the face picked before the card proof was chosen right after it, once (${faceRequests().chosen - chosenBefore})`);
  // The card's page draws the face, and the home screen keeps its new link.
  const page = (await toBackend("GET", `/p/${shortId}`)).text;
  check(page.includes(FACES.light.name), `the card's page, /p/${shortId}, names the face ${FACES.light.name}`);
  const version = new RegExp(`<meta property="og:image" content="[^"]*/${shortId}/card\\.png\\?v=([0-9a-f]+)">`).exec(page)?.[1];
  await atHome("the home screen, after the face was changed", 10_000);
  await waitUntil(() => version !== undefined && emulator.shell(`cat ${KEPT_PREFS}`).includes(`>${version}<`), 20_000);
  check(emulator.shell(`cat ${KEPT_PREFS}`).includes(`>${FACES.light.code}<`) && version !== undefined && emulator.shell(`cat ${KEPT_PREFS}`).includes(`>${version}<`), `the phone keeps the face chosen and the new version of the link (${version})`);
  press(app("home.share"));
  await sleep(2_000);
  check(onTop().includes(encodeURIComponent(`/p/${shortId}?v=${version}`)), "the home screen shares the link with the new version");
  await backHome();

  // A phone that did not do that update still keeps the permit of before it, which the record ended: put in the place of the
  // one kept (with adb's root). A face pressed, 選好了: the server refuses it, the permit is deleted, and the page offers the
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
  await waitText(say("faces.back"), "the page of faces, with the earlier permit", 20_000);
  before = pages();
  emulator.tap(await waitNode((n) => n.id === `face-${FACES.dark.code}`, `the face ${FACES.dark.code}`));
  await waitText(faceLine(FACES.dark.name), "the line of the face picked", 20_000);
  press(say("faces.back"));
  const limit = say("app_faces.daily_limit", { count: 3 });
  await waitText(limit, "the page of faces, the permit refused and the card at the day's limit", 20_000);
  shot("faces-page-limit");
  {
    const s = wholeScreen();
    shows(s, "the page of faces, the permit refused,", [say("app_faces.use_after_check"), faceLine(FACES.dark.name)]);
    check(![say("faces.back"), say("faces.expired"), say("app_faces.not_changed")].some((x) => s.includes(x)), "the permit refused: the update is offered, and nothing says an error");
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
  await readAndSign(startFromHome, 4);
  const limit = say("stops.daily_limit", { daily_limit: 3 });
  await waitText(limit, "step 4, the day's limit", 120_000);
  shot("step-4-limit");
  const s = wholeScreen();
  shows(s, "step 4, the day's limit,", [step(3, 4), account, limit, LOOK, say("accounts.restart"), say("hang.rehang")]);
  for (const a of [say("accounts.refresh"), say("accounts.switch"), say("accounts.withdraw", { account }), say("common.next")]) check(!s.includes(a), `step 4, the day's limit, does not say "${a}"`);
  press(say("hang.rehang"));
  await waitText(say("hang.part_paste", { platform: THREADS }), "step 6 from the day's limit", 10_000);
  const hang = wholeScreen();
  shows(hang, "step 6 from the day's limit,", [...wholeHang(account).filter((x) => x !== say("hang.hung") && x !== say("hang.later")), say("accounts.restart"), say("common.back")]);
  check(!anyStep(hang) && ![say("hang.hung"), say("hang.later")].some((x) => hang.includes(x)), "step 6 from the day's limit: no step, no 我放好了 or 之後再放");
  press(say("common.back"));
  await waitText(limit, "step 4 again, the day's limit", 10_000);
  press(say("accounts.restart"));
  await atHome("the home screen, after 回到開頭", 20_000);
}

/** An update, from `start` to the second tap, the screens saying `steps` steps: what comes after it is the caller's to look at. */
async function readAndSign(start: () => void | Promise<void>, steps: number): Promise<void> {
  await start();
  await waitText(step(1, steps), "step 2");
  press(say("app_read.tap_card"));
  await tap();
  await waitText(say("app_read.lift"), "step 2's list to end", 120_000);
  press(say("common.next"));
  await waitText(step(2, steps), "step 3");
  emulator.tap(field("pin"));
  emulator.type(PIN);
  press(say("app_read.tap_card"));
  await tap();
}

/**
 * 更新島民證明, and the card held to the phone has no account: the list the card signed (the account the phone remembers) would be
 * a first declaration, not what was pressed. Nothing is sent: the accounts ask for one, as a first island proof does, and the
 * steps are 6 from there on. The account typed there is not the list the card signed, so the card is held to the phone a third
 * time. 取消 of the confirmation leaves what the phone keeps.
 */
async function updateWithoutAccount(account: string): Promise<void> {
  console.log("\n更新島民證明 with a card that has no account");
  await atHome("the home screen", 10_000);
  cardStateFromBefore = true;
  const [sent, tapsBefore] = [recordsSent(), taps];
  await readAndSign(startFromHome, 4);
  await waitText(UPDATE_ACCOUNTS, "the accounts, the card has no account", 120_000);
  check(!cardStateFromBefore, "the card's state was answered as before any record");
  const s = wholeScreen();
  shows(s, "the accounts, from 更新島民證明 with a card that has no account,", [UPDATE_ACCOUNTS, say("accounts.none_yet"), say("accounts.fill_one_single", { platform: THREADS }), THREADS, say("common.next"), say("common.cancel")]);
  check(field("account-threads").text === "" && !s.includes(say("accounts.refresh")) && !s.includes(account), `the accounts: an empty field, and nothing of ${account}, which the phone keeps`);
  check(recordsSent() === sent && taps - tapsBefore === 2, "the accounts, the card has no account: nothing was sent, the card held to the phone twice so far");
  emulator.tap(field("account-threads"));
  emulator.type("carol");
  hideKeyboard();
  // Not the list the card signed: the line under 下一步 says the card is held to the phone once more.
  shows(wholeScreen(), "the accounts, another account typed,", [say("app_accounts.tap_again")]);
  const handed = pinsHanded;
  press(say("common.next"));
  // The PIN is kept since the second tap: the panel at once.
  await waitText(say("app_panel.android_wait_title"), "the panel of the third tap", 20_000);
  await tap();
  await waitText(CONFIRM, "the confirmation, a first account", 120_000);
  check(taps - tapsBefore === 3 && pinsHanded === handed + 1, "another list than the one the card signed: a third tap, with the PIN kept since the second");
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
  await readAndSign(startFromHome, 4);
  await waitText(UPDATE_ACCOUNTS, "the accounts, the card has no account", 120_000);
  emulator.tap(field("account-threads"));
  emulator.type("carol");
  hideKeyboard();
  const handed = pinsHanded;
  press(say("common.next"));
  await waitText(say("app_panel.android_wait_title"), "the panel of the third tap", 20_000);
  await hold(cardWithoutChannel);
  await waitText(say("app_stops.channel"), "the third tap: the sentence for a card without a secure channel", 20_000);
  const s = wholeScreen();
  shows(s, "the third tap, no secure channel,", [say("pin.title"), say("app_stops.channel"), say("accounts.restart")]);
  for (const a of [say("app_read.tap_again"), say("app_read.tap_card"), say("app_read.restart"), say("common.back"), say("common.cancel")]) check(!s.includes(a), `the third tap, no secure channel: no "${a}"`);
  check(field("pin").text === "" && pinsHanded === handed, "the third tap, no secure channel: the card was not handed the PIN, and its field is empty");
  press(say("accounts.restart"));
  await atHome("the home screen, after 回到開頭", 20_000);
  check(waitingTaps.length === 0 && recordsSent() === sent, "the third tap, no secure channel: no tap waits, nothing was sent");
  check(cardTold(account).test(find((n) => n.id === "home-card", "the card of the home screen").description), `the third tap, no secure channel: the phone still keeps the island proof of ${account}`);
}

/**
 * The PIN is on the phone 5 minutes at most, also while the accounts wait for another list to be chosen, and while the third tap
 * waits for a card, whose panel closes half a minute before (issue #947). The card signed less than 5 minutes ago, so only the PIN is
 * too old. The emulator's clock is moved before the second tap and after it, and back.
 */
async function pinTooOldForTheThirdTap(account: string): Promise<void> {
  console.log("\nthe 5 minutes of the PIN on the accounts, and at the panel of the third tap; the app left on the accounts");
  for (const where of ["the app left on the accounts", "the accounts as the card has them", "the panel of the third tap"]) {
    await atHome("the home screen", 10_000);
    const sent = recordsSent();
    startFromHome();
    await waitText(step(1, 4), "step 2");
    press(say("app_read.tap_card"));
    await tap();
    await waitText(say("app_read.lift"), "step 2's list to end", 120_000);
    press(say("common.next"));
    await waitText(step(2, 4), "the PIN's step");
    const later = clockFromHere();
    emulator.tap(field("pin"));
    emulator.type(PIN);
    // The card signs 3 minutes after the first character: the PIN's 5 minutes are over first, not the signatures'.
    later(3 * 60);
    cardStateFromBefore = true;
    press(say("app_read.tap_card"));
    await tap();
    await waitText(UPDATE_ACCOUNTS, "the accounts, the card has no account", 120_000);
    const handed = pinsHanded;
    if (where === "the app left on the accounts") {
      await awayAndBack();
      await waitText(UPDATE_ACCOUNTS, `${where}: the accounts again`, 20_000);
      emulator.tap(field("account-threads"));
      emulator.type("carol");
      hideKeyboard();
      press(say("common.next"));
      await waitText(say("pin.title"), `${where}: the PIN's step, not the panel`, 20_000);
      check(field("pin").text === "" && waitingTaps.length === 0 && pinsHanded === handed && recordsSent() === sent, `${where}: the PIN is to be typed again, and nothing was handed over or sent`);
      later(6 * 60);
      await waitText(say("app_before.confirm_idle"), `${where}: the signatures' 5 minutes go on`, 20_000);
      later(0);
      continue;
    }
    if (where === "the panel of the third tap") {
      emulator.tap(field("account-threads"));
      emulator.type("carol");
      hideKeyboard();
      press(say("common.next"));
      await waitText(say("app_panel.android_wait_title"), where, 20_000);
      later(4 * 60 + 35);
    } else {
      later(5 * 60 + 5);
    }
    await waitText(say("app_before.idle"), `${where}: the home screen with the sentence of a PIN 5 minutes on the phone`, 20_000);
    await waitUntil(() => waitingTaps.length === 0);
    check(waitingTaps.length === 0 && pinsHanded === handed && recordsSent() === sent, `${where}, the PIN's 5 minutes over: no tap waits, no PIN handed over, nothing sent`);
    later(0);
    check(cardTold(account).test(find((n) => n.id === "home-card", "the card of the home screen").description), `${where}, the PIN's 5 minutes over: the phone still keeps the island proof of ${account}`);
  }
}

/**
 * The third tap with a PIN typed again: 上一步 of the confirmation, where the PIN was dropped, and another list chosen. The step
 * does not go back before the accounts'. What is typed is the field's until a card took it: 取消 of the panel leaves it there to be
 * corrected, another card shuts the field, with 再感應一次 and 上一步, and 上一步 is the accounts, the PIN gone
 * (design/copy/card-proof.md, "app：感應兩次", 來意和步數 and 確認和進行中).
 */
async function pinTypedAgainForTheThirdTap(account: string): Promise<void> {
  console.log("\na PIN typed again for the third tap");
  await atHome("the home screen", 10_000);
  const sent = recordsSent();
  await readAndSign(startFromHome, 4);
  await waitText(say("confirm.title"), "the confirmation of an update", 120_000);
  press(say("common.back"));
  await waitText(say("accounts.refresh"), "the accounts, from the confirmation", 10_000);
  const withdraw = say("accounts.withdraw", { account });
  press(withdraw);
  await waitText(say("pin.title"), "the PIN's step of the third tap", 10_000);
  const [handed, dots] = [pinsHanded, (): string => field("pin").text];
  {
    const s = wholeScreen();
    // The third step of as many as the accounts said.
    shows(s, "the PIN's step of the third tap,", [step(3), NAME, say("app_read.tap_card"), say("common.back")]);
    check(!s.includes(say("app_pin.other_card")) && !s.includes(say("app_pin.change_card")) && dots() === "", "the PIN's step of the third tap: no 換一張卡片, and the PIN is typed again");
  }
  // One digit wrong, seen once the panel is up.
  emulator.tap(field("pin"));
  emulator.type(`${PIN.slice(0, -1)}${(Number(PIN.at(-1)) + 1) % 10}`);
  press(say("app_read.tap_card"));
  await waitText(say("app_panel.android_wait_title"), "the panel of the third tap", 20_000);
  press(say("common.cancel"));
  await waitText(say("app_read.tap_card"), "the PIN's step, the panel given up", 10_000);
  for (let i = 0; i < 50 && waitingTaps.length > 0; i++) await sleep(100);
  {
    const s = wholeScreen();
    shows(s, "the third tap with a PIN typed again, its panel given up,", [step(3), say("app_read.tap_card"), say("common.back")]);
    check(!s.includes(say("app_stops.tap_cancelled")) && !s.includes(say("app_read.tap_again")), "the third tap with a PIN typed again, its panel given up: no reason, no 再感應一次");
    check(dots().length === PIN.length && pinsHanded === handed, "the third tap with a PIN typed again, its panel given up: the PIN is in its field, and no card was handed it");
  }
  // Corrected, and another card held to the phone: it gets no PIN.
  emulator.tap(field("pin"));
  emulator.shell("input keyevent KEYCODE_DEL");
  check(dots().length === PIN.length - 1, "the third tap: the PIN in its field can be corrected");
  emulator.type(PIN.at(-1)!);
  press(say("app_read.tap_card"));
  await hold(otherCard);
  await waitText(say("app_stops.other_card_declare"), "the third tap with a PIN typed again: the sentence for another card", 20_000);
  {
    const s = wholeScreen();
    shows(s, "the third tap with a PIN typed again, another card,", [step(3), say("app_read.tap_again"), say("common.back")]);
    check(!s.includes(say("app_read.tap_card")) && !s.includes(say("common.cancel")) && !s.includes(say("app_pin.change_card")) && pinsHanded === handed, "the third tap with a PIN typed again, another card: no PIN handed over, and the buttons are 再感應一次 and 上一步");
  }
  // 上一步: the accounts, the PIN gone; chosen again, it is typed again.
  press(say("common.back"));
  await waitText(withdraw, "the accounts, from the PIN's step of the third tap", 10_000);
  press(withdraw);
  await waitText(say("pin.title"), "the PIN's step of the third tap again", 10_000);
  check(dots() === "" && textsOf(visible()).includes(say("app_read.tap_card")), "the PIN's step of the third tap again: the field is empty");
  // The card takes the PIN and leaves: the same PIN, the tap again.
  emulator.tap(field("pin"));
  emulator.type(PIN);
  press(say("app_read.tap_card"));
  await hold(leaving("signing"));
  await waitText(say("app_stops.dropped"), "the third tap with a PIN typed again: the sentence for a card that left after the PIN", 20_000);
  shows(wholeScreen(), "the third tap with a PIN typed again, the card left after the PIN,", [say("app_read.tap_again"), say("common.back")]);
  press(say("app_read.tap_again"));
  await tap();
  await waitText(say("confirm.title"), "the confirmation of the withdrawal", 120_000);
  check(pinsHanded === handed + 2, "the third tap with a PIN typed again: the PIN was handed to the card at the tap it left and at the one it signed");
  shows(wholeScreen(), "the confirmation of the withdrawal", [step(4, 4)]);
  press(say("common.cancel"));
  await atHome("the home screen, after 取消", 20_000);
  check(recordsSent() === sent && waitingTaps.length === 0, "取消 of the confirmation: no record was sent");
  check(cardTold(account).test(find((n) => n.id === "home-card", "the card of the home screen").description), `取消: the phone still keeps the island proof of ${account}`);
}

/**
 * 取得我的島民證明 on a phone that keeps none, and the account typed before the PIN is the one the card has: the account as
 * it is, so the confirmation is next, of an update (design/copy/card-proof.md, "app：感應兩次", 來意和步數). 取消 there: nothing sent.
 */
async function firstWithTheCardsAccount(username: string): Promise<void> {
  console.log("\n取得我的島民證明, the account typed is the one the card has");
  const [sent, tapsBefore] = [recordsSent(), taps];
  await atHome("the home screen", 10_000);
  startFromHome();
  await waitText(READ, "step 2");
  await readToPin(username);
  // Not the card that was meant: 換一張卡片 reads one again. The account is still in its field, the PIN typed so far is gone.
  emulator.tap(field("pin"));
  emulator.type("123");
  hideKeyboard();
  const handed = pinsHanded;
  press(say("app_pin.change_card"));
  await waitText(READ, "step 2 again, after 換一張卡片", 10_000);
  check(waitingTaps.length === 0 && textsOf(visible()).includes(say("app_read.tap_card")), "換一張卡片: step 2, which waits for 感應卡片");
  press(say("app_read.tap_card"));
  await tap();
  await waitText(say("app_read.lift"), "step 2's list to end, the other card", 120_000);
  press(say("common.next"));
  await waitText(BEFORE, "the account before the PIN, the other card read");
  check(field("account-threads").text === username, `換一張卡片: "${username}" is still in the account's field`);
  press(say("common.next"));
  await waitText(PIN_STEP, "the PIN's step, the other card read");
  check(field("pin").text === "" && pinsHanded === handed, "換一張卡片: the PIN's field is empty, and no card was handed one");
  await pinAndTap();
  await waitText(say("confirm.title"), "the confirmation", 120_000);
  const s = wholeScreen();
  // Five steps: the account typed, and no link to put on a profile again.
  shows(s, "the confirmation, the account typed is the card's own,", [step(4, 5), say("confirm.sentence", { platform: THREADS, account: `@${username}` }), say("confirm.unchanged"), say("confirm.button_refresh")]);
  check(!s.includes(say("confirm.button_get")), "the confirmation, the account typed is the card's own: the button is 更新島民證明's");
  check(taps - tapsBefore === 3 && recordsSent() === sent, "the account typed is the card's own: the card held to the phone twice after it was changed, nothing sent");
  press(say("common.cancel"));
  await atHome("the home screen, after 取消", 20_000);
  check(recordsSent() === sent && waitingTaps.length === 0, "取消 of the confirmation: no record was sent");
}

/** The rows of the settings with an island proof kept for [account] (design/copy/app.md, "設定"). */
function keptRows(account: string): string[] {
  return [app("settings.proof"), app("settings.switch_account"), app("settings.switch_account_now", { account }), app("settings.withdraw", { account }), app("settings.withdraw_means"), app("settings.forget")];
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
const APP_STEPS = ["open", "read", "config", "certificates", "certificate", "crl", "tree", "circuit", "engine", "pin", "checked", "scope_signed", "state", "chosen", "confirmed", "challenge", "code_signed", "proved", "done"];

/** What the counts the app sent say (8.): what is in them, every step of each card proof that was done, and the interruptions. */
function countsChecked(shortId: string): void {
  check(countsSent.length > 0, `the app sent counts: ${countsSent.length}`);
  const text = (c: Record<string, unknown>): string => JSON.stringify(c);
  for (const c of countsSent) {
    const extra = Object.keys(c).filter((k) => !APP_COUNT_MEMBERS.has(k));
    if (!check(c.client === "android" && extra.length === 0 && Object.values(c).every((v) => typeof v === "string"), `a count is the Android app's, with the members of the table only: ${text(c)}`)) return;
  }
  // Nothing of the card, the accounts, the scoped ID or the PIN.
  const all = JSON.stringify(countsSent);
  for (const never of ["alice", "bob", shortId, PIN, NAME, ...backend.certificates.map((c) => c.slice(0, 16))]) check(!all.includes(never), `no count holds "${never}"`);
  // The phone's system as it gives it: the emulator's Android 10; the fake build's version, `dev`, is no version and is left out.
  check(countsSent.every((c) => c.os_version === "10" && c.app_version === undefined && typeof c.model === "string" && /^[A-Za-z0-9 \-_.,()+]{1,32}$/.test(c.model)), `every count carries Android's version, 10, and the emulator's model, and no app version: ${text(countsSent[0]!)}`);
  // Each attempt's counts: one device ID for all of them.
  const attempts = new Map<string, Record<string, unknown>[]>();
  for (const c of countsSent) attempts.set(c.attempt_id as string, [...(attempts.get(c.attempt_id as string) ?? []), c]);
  for (const [id, cs] of attempts) check(new Set(cs.map((c) => c.device_id)).size === 1 && /^[0-9a-f]{32}$/.test(id), `an attempt's counts carry one device ID (${id})`);
  // Each card proof that was done: every step once, and the three timed steps.
  const done = [...attempts.values()].filter((cs) => cs.some((c) => c.event === "step" && c.step === "done"));
  check(done.length === 6, `the card proofs that were done sent their step done: ${done.length}`);
  for (const cs of done) {
    const steps = cs.filter((c) => c.event === "step").map((c) => c.step as string);
    // `open` is the home screen's: a card proof begun again while the home screen stayed (turned away at its start, 8.) has none of its own.
    const expected = steps[0] === "open" ? APP_STEPS : APP_STEPS.filter((s) => s !== "open");
    check(JSON.stringify([...steps].sort()) === JSON.stringify([...expected].sort()) && steps.at(-1) === "done", `a card proof that was done sent each step once, from open or read to done: ${steps.join(",")}`);
    // The card signs both at the second tap (#949): the challenge is in hand before it, and both signatures are made before the card's state is asked.
    const late = ["pin", "challenge", "scope_signed", "code_signed", "state", "chosen", "confirmed", "proved", "done"];
    check(JSON.stringify(steps.filter((x) => late.includes(x))) === JSON.stringify(late), `from the PIN on, the steps came in the app's order: ${steps.filter((x) => late.includes(x)).join(",")}`);
    const timed = cs.filter((c) => c.event === "duration").map((c) => c.step as string).sort();
    check(JSON.stringify(timed) === JSON.stringify(["crl", "proved", "tree"]), `and how long the CRL, the tree and the proof took: ${timed.join(",")}`);
    check(!cs.some((c) => c.event === "stop"), "and no stop");
  }
  // After the first card proof was done: 複製連結 on step 6, once, under its attempt ID, after its step done. 分享到 Threads and the system's share sheet are on
  // the home screen, where no card proof is under way: no count (spec/counts.md, "Actions of a card proof").
  const after = countsSent.filter((c) => c.event === "action" && typeof c.action === "string" && c.action.startsWith("done_"));
  const first = done.find((cs) => cs.includes(after[0]!));
  check(
    JSON.stringify(after.map((c) => c.action)) === JSON.stringify(["done_copy_link"]) &&
      first !== undefined &&
      after.every((c) => first.indexOf(c) > first.findIndex((d) => d.event === "step" && d.step === "done")),
    `after the first card proof was done, 複製連結 sent one count, under its attempt ID, and 分享到 Threads none: ${after.map(text).join(" ")}`,
  );
  // The interruptions of 6. and the stops of 7., by their codes; a card that left as an action, with its tap.
  const said = new Set(countsSent.map((c) => (c.event === "action" ? `action:${c.action}:${c.tap}` : c.event === "stop" || c.event === "retry" ? `${c.event}:${c.reason}` : "")));
  // A PIN the card refused ends the card proof (#949): a stop, as a card that was locked before is.
  for (const expected of ["retry:other_card", "stop:pin_incorrect", "stop:card_locked", "retry:pin_maybe_received", "retry:channel", "stop:idle", "stop:app_too_old", "stop:no_nfc", "stop:server_paused", "action:tap_dropped:1", "action:tap_dropped:2", "action:tap_dropped:3"]) {
    check(said.has(expected), `the counts say ${expected}`);
  }
  // Every submission carried the card proof device ID of the counts.
  const ids = new Set(countsSent.map((c) => c.device_id));
  check(submittedDeviceIds.length >= 4 && submittedDeviceIds.every((id) => id !== null && ids.has(id)), `every submission carried the card proof device ID the counts carry: ${JSON.stringify(submittedDeviceIds)}`);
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

/** The emulator's setting for the keyboard on the screen, before the test changed it. */
let imeBefore = "";
try {
  await new Promise<void>((r) => front.listen(0, "127.0.0.1", r));
  const port = (front.address() as AddressInfo).port;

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
  emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
  // The splash first: the name and the site of app.json, for a moment.
  {
    let seen: string[] = [];
    for (const until = clock() + 5_000; clock() < until && !seen.includes(APP_COPY.splash.site); ) seen = textsOf(visible());
    if (DESIGN_SCREENS !== undefined && seen.includes(APP_COPY.splash.site)) designCapture("app-splash-phone.png", 844);
    check(seen.includes(APP_COPY.splash.site) && seen.includes(APP_COPY.splash.name), `the app opens on the splash: ${APP_COPY.splash.name} │ ${APP_COPY.splash.site} (${JSON.stringify(seen)})`);
    if (DESIGN_SCREENS !== undefined) await testSize();
  }

  // 4. Six card proofs ---------------------------------------------------------------
  const HANDLE = { alice: "@alice", bob: "@bob" };
  /** Step 5's two points when the list is not empty, and the two when it is. */
  const cannotDelete = say("confirm.cannot_delete");
  const KEPT = [say("confirm.stays", { cannot_delete: cannotDelete }), say("confirm.private")];
  const WITHDRAWN = [say("confirm.stays_withdraw", { cannot_delete: cannotDelete }), say("confirm.private")];
  // The second point is the same in both.
  const NOT_WITHDRAWN = [KEPT[0]!];
  const NOT_KEPT = [WITHDRAWN[0]!];
  const sentence = (account: string): string => say("confirm.sentence", { platform: THREADS, account });

  await anotherCardThenCancel();
  await noSecureChannel();
  await interruptions();
  await fiveMinutes();
  await leavingTheApp();
  await oldVersionAndNoNfc();
  await feedbackForms();
  // Card proofs stopped and taken again (#394, #402): the first declaration below is the card proof that goes through after.
  await stoppedTakingCardProofs();

  // A first declaration: @alice.
  slow = true;
  const shortId = await cardProof({
    what: "a first declaration: @alice",
    name: "first",
    thorough: true,
    accounts: { shows: [say("accounts.none_yet"), say("accounts.fill_one_single", { platform: THREADS })], absent: [say("accounts.row_unused"), say("accounts.nothing_now")], act: { do: "fill", type: "alice" } },
    current: "",
    steps: { before: 6, from: 6 },
    confirm: { intro: say("confirm.intro_sentence"), sentence: sentence(HANDLE.alice), unchanged: false, linked: null, button: say("confirm.button_get"), shows: KEPT, absent: NOT_KEPT },
    after: "faces",
    newImage: true,
    date: today,
  });
  // 你的島民證明: the first face of the row picked, and chosen with 下一步.
  await facesStep({ name: "first", at: step(5), then: "hang", pick: "dark", design: "card-proof-app-6-faces-phone.png" });

  // Step 6: the link on the profile.
  await hangStep({ name: "first", shortId, account: HANDLE.alice, buttons: true, design: "card-proof-app-6-hang-phone.png", record: true });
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
  // 我放好了: the home screen, with the island proof kept.
  press(say("hang.hung"));
  await atHome("the home screen, after 我放好了", 10_000);
  await waitNode((n) => n.id === "home-card", "the card of the home screen", 20_000);
  check(!anyStep(textsOf(visible())), "the first island proof: six screens, then the home screen with the card");
  await storeShot("phone-4-home.png");
  await reminderFromHome(shortId);
  await settingsWithProof();
  const page = await toBackend("GET", `/p/${shortId}`);
  const html = page.text;
  check(page.status === 200 && html.includes("@alice"), `the Worker's page of the card, /p/${shortId}, lists @alice`);
  // The card's ordinal as its page writes it, on the card (第 N 張): design/copy/proof-page.md section 1.
  const ordinal = /<p class="card-ordinal">第 ([0-9,]+) 張<\/p>/.exec(html)?.[1] ?? "";
  check(ordinal !== "", `the card's page writes its ordinal, 第 ${ordinal} 張`);
  // The address shared carries the version of the card page's preview, as the answer gave it: the page's own.
  const version = new RegExp(`<meta property="og:image" content="[^"]*/${shortId}/card\\.png\\?v=([0-9a-f]+)">`).exec(html)?.[1];
  check(version !== undefined, "the card's page has an image of its own, whose version the link shared carries");
  // The sentence names the account the card declares on Threads, as the card writes it.
  const text = `${say("done.share_text", { ordinal, platform: THREADS, account: HANDLE.alice })}\nhttp://${SITE}/p/${shortId}?v=${version}`;
  await homeWithProof({ shortId, account: HANDLE.alice, shared: text, port });

  // A card proof again, the same day: 更新島民證明 of the home screen, four screens, nothing of the accounts or the profile.
  const again = await cardProof({
    what: "a card proof again: 更新島民證明; too many people on the way",
    name: "again",
    thorough: false,
    turnedAway: true,
    accounts: { shows: [], absent: [], act: { do: "skipped" } },
    current: "alice",
    steps: { before: 4, from: 4 },
    confirm: { intro: say("confirm.intro_sentence"), sentence: sentence(HANDLE.alice), unchanged: true, linked: null, button: say("confirm.button_refresh"), shows: KEPT, absent: NOT_KEPT },
    after: "faces",
    date: today,
  });
  check(again === shortId, "the same card has the same short ID");
  await facesStep({ name: "again", at: step(4, 4), then: "home" });
  check(storedDay() === weeksAfter(today, 12), `the card proof set the reminder again, 12 weeks on: ${storedDay()}`);
  await facesFromHome(shortId);
  await atDailyLimit(HANDLE.alice);
  await pullDown(shortId);
  await forgetFromSettings(HANDLE.alice);

  // The next day, by the back end's clock and the emulator's.
  await setClocks(new Date(`${tomorrow}T12:00:00+08:00`));

  // The phone keeps none (忘記, as a phone that is new to the card), and the card has an account. 取得我的島民證明 with that very
  // account typed: the account as it is, straight to the confirmation.
  await firstWithTheCardsAccount("alice");
  // With another account typed: not what the card has, so nothing is sent and the accounts show the three choices; 更新島民證明
  // there is not the list the card signed, and the card is held to the phone a third time. After it, the phone keeps this one.
  await cardProof({
    what: "the next day, the phone keeps none, another account typed: the three choices, then 更新島民證明 and a third tap",
    name: "other-phone",
    thorough: false,
    otherCardAtLastTap: true,
    accounts: { shows: [say("accounts.last_proof", { days_ago: 1 })], absent: [say("accounts.none_yet"), say("accounts.last_proof_today")], act: { do: "refresh", typed: "carol" } },
    current: "alice",
    steps: { before: 6, from: 5 },
    confirm: { intro: say("confirm.intro_sentence"), sentence: sentence(HANDLE.alice), unchanged: true, linked: null, button: say("confirm.button_refresh"), shows: KEPT, absent: NOT_KEPT },
    after: "faces",
    newImage: true,
    date: tomorrow,
  });
  await facesStep({ name: "other-phone", at: step(5, 5), then: "home" });
  check(cardTold(HANDLE.alice).test((await waitNode((n) => n.id === "home-card", "the card of the home screen", 20_000)).description), "the phone keeps the island proof of the card from now on");
  check(storedDay() === weeksAfter(tomorrow, 12), `the card proof set the reminder again, from its day: ${storedDay()}`);

  // 改成別的帳號 of the settings, its six screens, the other account typed before the PIN: @alice gives way to @bob.
  // The first request for this card proof's challenge, the reading's (#553), gets no answer: the app asks once more by itself, and the card proof goes on (#404).
  const challengesBefore = challengesAsked;
  dropNextChallenge = true;
  const switched = await cardProof({
    what: "改成別的帳號 of the settings: @bob in place of @alice",
    name: "switch",
    thorough: false,
    start: () => pressInSettings(HANDLE.alice, app("settings.switch_account")),
    steps: { before: 6, from: 6 },
    accounts: {
      shows: [say("accounts.last_proof_today")],
      absent: [],
      // What the change does, and the switches left after it: said on its own screen.
      act: { do: "switch", type: "bob", after: [say("accounts.switch_effect", { account: HANDLE.alice }) + say("accounts.switch_limit", { switches_left: 4 })] },
    },
    current: "alice",
    confirm: {
      intro: say("confirm.intro_sentence"),
      sentence: sentence(HANDLE.bob),
      unchanged: false,
      // What anyone can see after the switch, and the switches left: one paragraph above the points (#736, point 30).
      linked: `${say("confirm.linked", { previous: HANDLE.alice, account: HANDLE.bob })}${say("confirm.uses_switch", { switches_left: 4 })}`,
      button: say("confirm.button_switch", { account: HANDLE.bob }),
      shows: KEPT,
      absent: NOT_KEPT,
    },
    after: "faces",
    newImage: true,
    date: tomorrow,
  });
  check(!dropNextChallenge && challengesAsked - challengesBefore === 2, `step 2: the challenge that got no answer was asked for once more, and the card proof went on (${challengesAsked - challengesBefore} requests)`);
  await facesStep({ name: "switch", at: step(5), then: "hang", viaPage: "dark" });
  // Another account: step 6 as the first time. 之後再放 goes home as 我放好了 does.
  await hangStep({ name: "switch", shortId: switched, account: HANDLE.bob });
  press(say("hang.later"));
  await atHome("the home screen, after 之後再放", 10_000);
  const bobs = await waitUntil(() => visible().some((n) => n.id === "home-card" && cardTold(HANDLE.bob).test(n.description)), 20_000);
  check(bobs, `the home screen shows the card of ${HANDLE.bob}`);
  await updateWithoutAccount(HANDLE.bob);
  await noChannelAtTheThirdTap(HANDLE.bob);
  await pinTooOldForTheThirdTap(HANDLE.bob);
  await pinTypedAgainForTheThirdTap(HANDLE.bob);

  // 停用 @bob 的島民證明 of the settings: three screens, and a fourth once 上一步 of the confirmation shows the accounts.
  await cardProof({
    what: "停用 @bob 的島民證明 of the settings",
    name: "withdrawal",
    thorough: false,
    start: () => pressInSettings(HANDLE.bob, app("settings.withdraw", { account: HANDLE.bob })),
    steps: { before: 3, from: 3 },
    accounts: { shows: [say("accounts.last_proof_today")], absent: [], act: { do: "withdraw" } },
    current: "bob",
    confirm: {
      intro: say("confirm.intro_withdraw_all"),
      sentence: say("confirm.withdrawn", { platform: THREADS, account: HANDLE.bob }),
      unchanged: false,
      linked: null,
      button: say("confirm.button_withdraw", { account: HANDLE.bob }),
      shows: [say("confirm.withdraw_search", { account: HANDLE.bob }), ...WITHDRAWN],
      absent: [...NOT_WITHDRAWN, say("confirm.intro_sentence"), sentence(HANDLE.bob)],
    },
    after: "home",
    date: tomorrow,
  });
  // Everything withdrawn: from step 5 straight to the home screen, the introduction, with the two sentences above it.
  {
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
    check(storedDay() === weeksAfter(tomorrow, 12), `the reminder that is on is set again by this card proof too: ${storedDay()}`);
    // Said once: the app opened again is the introduction alone.
    emulator.shell(`am force-stop ${APP}`);
    emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
    await waitText(HOME_GET, "the app opened again, after the withdrawal", 20_000);
    // Read once, from the top: the screen is left at the bottom.
    const reopened = wholeScreen();
    check(!said.some((x) => reopened.includes(x)), "the app opened again says nothing of the withdrawal");
  }

  await reminderComes(weeksAfter(tomorrow, 12));

  // What the app's requests say of the phone: nothing. Not Android's own User-Agent, which names the model and the version.
  check(JSON.stringify([...userAgents]) === JSON.stringify(["iamreal"]), `every request of the app to the API and the CRL archive calls itself "iamreal" and nothing more: ${JSON.stringify([...userAgents])}`);

  ownTimeChecked();
  countsChecked(shortId);
  // The short ID goes to the API in the bodies of requests only (ADR-0016), never in an address.
  const inAddress = [...asked.keys()].filter((l) => / \/api\//.test(l) && [shortId, switched].some((id) => l.includes(id)));
  check(inAddress.length === 0, `no request of the app to the API has a short ID in its address: ${JSON.stringify(inAddress)}`);

  // What the app left on the emulator: the highest CRL number it used and the card proof device ID, and nothing else; the reminder's file,
  // turned off, holds only that it was asked about. No PIN, no file of a card proof.
  const stored = emulator.shell(`find /data/data/${APP} -type f`).split("\n").map((l) => l.trim()).filter(Boolean).filter((f) => f !== REMINDER_FILE).sort();
  check(JSON.stringify(stored) === JSON.stringify([`/data/data/${APP}/shared_prefs/card_proof_device_id.xml`, `/data/data/${APP}/shared_prefs/highest_crl_number.xml`]), `the app's storage holds the CRL numbers it used and the card proof device ID, and nothing else: ${JSON.stringify(stored)}`);
  const kept = emulator.shell(`cat /data/data/${APP}/shared_prefs/card_proof_device_id.xml`);
  const keptIds = [...kept.matchAll(/>([0-9a-f]{32})\.(\d{4}-\d{2}-\d{2})</g)];
  check(keptIds.length === 1 && (kept.match(/[0-9a-f]{32}/g) ?? []).length === 1, `the card proof device ID is kept once, with the date it was made on, and no other: ${kept.replace(/\s+/g, " ")}`);
  check(reminderNames() === "asked" && !/<int|<long|<boolean/.test(reminderStored()), `the reminder's file, turned off, holds only that it was asked about: ${reminderStored()}`);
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

// With every check passed, app-backend.ts goes on to iamreal-verify.
const lost = emulator.lostWindows;
// app-backend.ts prints it as the last of the whole run, after iamreal-verify.
if (lost > 1) writeFileSync(join(dirname(backendFile), "warning.txt"), `the system gave up the app's window ${lost} times (#898): the computer is too busy for the emulator, or something new is wrong with how the app draws`);
console.log(`\n${failures === 0 ? "all passed" : `${failures} failed`}; times the system gave up the app's window, and it was laid out again: ${lost}`);
process.exit(failures === 0 ? 0 : 1);

// 7. Card proofs stopped ---------------------------------------------------------------
// (Called in section 4, before the first declaration.)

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

/** From the home screen to the PIN's step of a first island proof, @alice typed before it. */
async function toPinStep(): Promise<void> {
  await waitText(HOME_GET, "the home screen's 取得我的島民證明", 20_000);
  press(HOME_GET);
  await waitText(READ, "step 2");
  await readToPin();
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
  for (const a of [say("progress.retry"), say("app_read.tap_again"), say("app_read.restart"), say("common.cancel"), say("stops.submit_failed"), say("stops.report")]) check(!s.includes(a), `${where}: step 5 does not offer or say "${a}"`);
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

  // Stopped after the card was read: challenges answers paused. The challenge the reading asks for (#553) is turned away, so
  // that the second tap asks for its own first; it is in hand before the panel opens, so no card is asked for and no PIN is
  // handed over. The card proof is over where the PIN is typed.
  away("POST /api/v1/challenges", 503, "busy");
  await toPinStep();
  check((turnAway.get("POST /api/v1/challenges") ?? []).length === 0, "a challenge was asked for by the PIN's step (the reading's), and was turned away");
  await setPaused(true);
  {
    const handed = pinsHanded;
    emulator.tap(field("pin"));
    emulator.type(PIN);
    press(say("app_read.tap_card"));
    await waitText(say("stops.paused"), "challenges paused: stops.paused", 60_000);
    const s = wholeScreen();
    shows(s, "challenges paused, the PIN's step,", [PIN_STEP, say("stops.paused"), say("accounts.restart")]);
    check(s.some((t) => new RegExp(`^${say("stops.request_id", { request_id: "[0-9A-Za-z-]+" })}$`).test(t)), "challenges paused: the request ID under the sentence");
    for (const a of [say("progress.retry"), say("app_read.restart"), say("app_read.tap_again"), say("app_read.tap_card"), say("stops.report")]) check(!s.includes(a), `challenges paused: the PIN's step does not offer or say "${a}"`);
    check(pinsHanded === handed && waitingTaps.length === 0 && field("pin").text === "", "challenges paused: no card was asked for, no PIN handed over, and the PIN's field is empty");
    shot("paused-3-challenges");
    // The app opened again: the home screen says so.
    emulator.shell(`am force-stop ${APP}`);
    emulator.shell(`am start -n ${APP}/tw.iamreal.app.MainActivity`);
    await stepOneStopped("challenges paused, the app opened again");
  }

  // Stopped once the card signed: records answers paused, after the confirmation and the proof.
  await setPaused(false);
  bringBack();
  await toPinStep();
  await pinAndTap();
  await waitText(say("confirm.title"), "the confirmation", 120_000);
  await setPaused(true);
  press(say("confirm.button_get"));
  await stepFiveStopped(say("progress.submit"), "records paused");

  // Taken again: the first declaration below goes through.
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
  // The start goes through below; the config the reading asks again, without the mark, is turned away: the card proof goes on.
  away("GET /api/v1/config", 429, "rate_limited");
}

/** The PIN's step: the card signed, its state turned away; 再試一次 asks again, the card not held to the phone again, and on to `next`. `at`: the step written above. */
async function turnedAwayAtCardState(at: string, next: string): Promise<void> {
  console.log("too many people: step 3");
  check((turnAway.get("GET /api/v1/config") ?? []).length === 0, "step 2: the reading's config was turned away, and the card was read all the same");
  await waitText(say("stops.too_many"), "step 3: the card's state turned away", 60_000);
  const s = wholeScreen();
  shows(s, "step 3, the card's state turned away,", [at, say("stops.too_many"), say("progress.retry"), say("common.back")]);
  check(!s.includes(say("stops.report")), "step 3, the card's state turned away: no 回報問題 (too many people is no error)");
  check(!s.includes(say("app_read.tap_card")) && !s.includes(say("app_read.tap_again")), "step 3, the card's state turned away: 再試一次 in place of 感應卡片, and no tap offered");
  check(field("pin").text === "", "step 3, the card's state turned away: the PIN's field is empty");
  shot("busy-3-pin");
  await designShot("card-proof-app-3-busy-phone.png");
  const [tapsBefore, handed, states] = [taps, pinsHanded, asked.get("POST /api/v1/card-state") ?? 0];
  press(say("progress.retry"));
  await waitText(next, "the screen after step 3, after 再試一次", 60_000);
  check(taps === tapsBefore && pinsHanded === handed && waitingTaps.length === 0, "step 3, 再試一次: the card was not held to the phone again, nor handed the PIN");
  check((asked.get("POST /api/v1/card-state") ?? 0) === states + 1, "step 3, 再試一次: the card's state asked once more");
}

/** The confirmation stopped at the submission, turned away: stops.too_many, 再試一次 and 取消; 再試一次 sends the same record again, and the card proof goes on. `at`: the step written above. */
async function turnedAwayAtSubmission(at: string): Promise<void> {
  console.log("too many people: the submission");
  const item = say("progress.submit");
  await waitText(say("stops.too_many"), "the confirmation: the submission turned away", 300_000);
  const s = wholeScreen();
  shows(s, "the confirmation, the submission turned away,", [at, item, say("common.halted"), say("stops.too_many"), say("progress.retry"), say("common.cancel")]);
  check(!s.includes(say("stops.report")), "the confirmation, the submission turned away: no 回報問題");
  const halted = s.indexOf(say("common.halted"));
  check(halted > 0 && s[halted - 1] === item && s[halted + 1] === say("stops.too_many"), `the confirmation, the submission turned away: stopped at "${item}" (${JSON.stringify(s.slice(Math.max(0, halted - 1), halted + 2))})`);
  for (const a of [say("app_read.tap_again"), say("accounts.restart"), say("stops.submit_failed")]) check(!s.includes(a), `the confirmation, the submission turned away: does not offer or say "${a}"`);
  shot("busy-5-the-submission");
  await designShot("card-proof-app-5-busy-phone.png");
  const [tapsBefore, handed] = [taps, pinsHanded];
  press(say("progress.retry"));
  await sleep(1_000);
  check(taps === tapsBefore && pinsHanded === handed && waitingTaps.length === 0, "the confirmation, 再試一次 after the submission: the card was not held to the phone again");
}
