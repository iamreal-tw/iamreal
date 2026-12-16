// The server between the app and the back end of the card proof flow (../card-proof.ts): what it hands on, turns away,
// holds back and notes, and the cards it holds to the phone.
import { type ServerResponse, createServer, request as httpRequest } from "node:http";
import { sleep } from "../emulator.ts";
import { backend, toBackend } from "./backend.ts";
import { PLAN, check, noted, waitUntil } from "./run.ts";

// 2. The server between the app and the back end -----------------------------------

/** The taps the app is waiting for, and the cards the test holds out. */
export const waitingTaps: ServerResponse[] = [];
/**
 * What the sections set of this server, and what it counts that they set back: the members of one object, since a file
 * cannot assign to what it imports from another. The `let`s of this file are assigned here only: the other files read them.
 */
export const server = {
  /** The port it listens on. */
  port: 0,
  /** The cards the test held out. */
  taps: 0,
  /** How many configs without the mark were asked for before the start that goes through (turnedAwayAtStart). */
  configsBeforeStart: 0,
  /** Whether the next request for a challenge gets no answer ([challengesAsked]). */
  dropNextChallenge: false,
  /** Whether to close the connection after reading the next submission. */
  dropNextRecord: false,
  /** A withdrawal whose account was redacted after the phone read the card state. */
  redactedWithdrawal: false,
  secondVisiblePlatform: false,
  /** Whether card-state has a redacted current on a platform the app does not know. */
  unknownRedacted: false,
  redactBeforeSubmit: null as string | null,
  currentRedactedSwitchCount: null as number | null,
  redactedDailyLimitOn: null as string | null,
  /** Whether the phone the app is on has NFC (src/fake/…/FakeCard.kt asks once, when the app opens). */
  phoneHasNfc: true,
  /** Whether its NFC is turned on (GET /__test/phone). */
  phoneNfcOn: true,
  /**
   * What the app gets as the config's `min_app` in place of the back end's: a value, or "unanswered" for a config that does not
   * come. Undefined: the back end's own.
   */
  minApp: undefined as { value: unknown } | "unanswered" | undefined,
  /** Whether the next card's state is answered with the first one ([firstCardState]). */
  cardStateFromBefore: false,
  withdrawnRedacted: false,
  /** Whether the server takes as long as an ordinary network to answer ([ANSWERS_IN]). */
  slow: false,
  /** The face picker fixture for #1058, while that screen is under test. */
  faceLinks: false,
  limitedFace: null as { code: string; name: string; credit: string; thumbnail: string; max_ordinal: number } | null,
  ownerDisplayBlocked: false,
  cardDisplayBlocked: false,
  cardDisplayRedacted: false,
  /** The card proof under way, before its submission: what the app is to ask after it. */
  toAsk: undefined as { proof: string; lines: string[] } | undefined,
};
/** How many times a card was handed a PIN (src/fake/…/FakeCard.kt tells). */
export let pinsHanded = 0;
/** The requests for a challenge that came (`POST /api/v1/challenges`), and whether the next one gets no answer: its connection is closed with the request read (issue #404). */
export let challengesAsked = 0;
/**
 * The requests the server here turns away as too many, by `METHOD /path?query`: the next ones that come are answered as the
 * Worker answers one it turns away (docs/api/card-proof.md, "Rules for every endpoint"), not handed on. Each is taken once.
 */
export const turnAway = new Map<string, { status: 429 | 503; code: "rate_limited" | "busy" }[]>();
/** How many requests came, by `METHOD /path?query`. */
export const asked = new Map<string, number>();
export const ownerDisplayBodies: unknown[] = [];
/** The next request `line` that comes is turned away as too many. */
export const away = (line: string, status: 429 | 503, code: "rate_limited" | "busy"): void => void turnAway.set(line, [...(turnAway.get(line) ?? []), { status, code }]);
/**
 * The requests the server here answers with an error of the back end's, with a request ID, by `METHOD /path?query`: the next
 * one that comes gets it, not handed on (#618: a stop with 回報問題 and its request ID). Each is taken once.
 */
export const failNext = new Map<string, { status: number; code: string; requestId: string }>();
/**
 * The card's state as the back end first answered it, before any record: a card that declares nothing. [cardStateFromBefore]: the
 * next one is answered with it, so that an update meets a card with no account (the phone keeps one the card no longer has).
 */
let firstCardState: Buffer | undefined;
/** The answers the test holds back, by the request's line, until it lets them go. */
const heldAnswers = new Map<string, Promise<void>>();
/** Holds the answers to [line] back from now on; what it returns lets them go. */
export function holdAnswer(line: string): () => void {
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
/**
 * From the submission's answer until the app asked for what it shows of the card ([Asking]) and, while [slow], until what 你的島民證明 is
 * made of was answered. The screen wait starts once the card's requests and answers have reached that point.
 */
export let pictures: Promise<void> | undefined;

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
export const CARD_PAGE = "POST /api/v1/card-page";
export const CARD_IMAGE = "POST /api/v1/card-image";
export const SUBMISSION = "POST /api/v1/records";
export const ASKED_WITHIN = 15_000;
/** Of each card proof that ended in 你的島民證明, the last one last. */
export const askings: Asking[] = [];
/** The submission is answered now. */
function submissionAnswered(): void {
  if (server.toAsk === undefined) return;
  let end!: () => void;
  const over = new Promise<void>((r) => (end = r));
  const asking: Asking = { proof: server.toAsk.proof, image: server.toAsk.lines.includes(CARD_IMAGE), left: new Set(server.toAsk.lines), submitted: Date.now(), held: new Set(), over, end };
  server.toAsk = undefined;
  askings.push(asking);
  const late = setTimeout(() => {
    asking.waitedFor = [...asking.held];
    noted(`not asked in ${ASKED_WITHIN} ms: ${[...asking.left].join(", ")}; held back: ${asking.waitedFor.join(", ") || "nothing"}`);
    end();
  }, ASKED_WITHIN);
  pictures = over.then(() => clearTimeout(late)).then(() => (server.slow ? picturesAnswered() : undefined));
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
export const FIRST_MS = 1_000;
/** What this part's card proofs asked of the card: each of them, and how long after its submission's answer. */
export async function askingsChecked(): Promise<void> {
  console.log(`#880 Android: asked for the card after the submission's answer, in ms: ${askings.map((a) => `${a.proof} ${a.ms ?? "never"}`).join(", ") || "no card proof"}`);
  const ended = PLAN.proofs.filter((p) => p.asks !== undefined);
  const names = (of: { name: string }[]): string => of.map((p) => p.name).join(", ");
  await check(askings.map((a) => a.proof).join(", ") === names(ended), `${ended.length} card proofs ended with a card to show (${askings.map((a) => a.proof).join(", ")})`);
  const withImage = askings.filter((a) => a.image).map((a) => a.proof).join(", ");
  const images = ended.filter((p) => p.asks === "page and image");
  await check(withImage === names(images), `${images.length} of them asked for the card's image (${withImage})`);
}
let requestNumber = 0;
/** When each answer was sent, by `METHOD /path?query`: the last one. */
export const sentAt = new Map<string, number>();
/** When each was asked, and how long the back end here took to answer, without the wait of [ANSWERS_IN]: the last one. */
export const askedAt = new Map<string, number>();
export const tookMs = new Map<string, number>();
/** The status of the back end's last answer, by `METHOD /path?query`. */
export const answered = new Map<string, number>();
/** What the app's requests called themselves (User-Agent), each once. */
export const userAgents = new Set<string>();
/** The counts the app sent (`POST /api/v1/counts`), read, in the order they came. */
export const countsSent: Record<string, unknown>[] = [];
/** The keys of the body of each choice of a face (`POST /api/v1/card-face`), sorted, in the order they came. */
export const faceChoices: string[][] = [];
export const refusedLimitedChoices: unknown[] = [];
/** How many card proofs sent their step `done`. */
export const countsOfDone = (): number => countsSent.filter((c) => c.event === "step" && c.step === "done").length;
/** The `device_id` of each submission (`POST /api/v1/records`), or null for one without it. */
export const submittedDeviceIds: (string | null)[] = [];
/** Holds a card to the phone: answers the tap the app is waiting with. */
export const hold = async (held: string): Promise<void> => {
  for (let i = 0; i < 100 && waitingTaps.length === 0; i++) await sleep(100);
  const res = waitingTaps.shift();
  if (res === undefined) throw new Error("the app is not waiting for a card");
  server.taps++;
  res.writeHead(200, { "Content-Type": "application/json" }).end(held);
};

let submissionRedaction: ReturnType<typeof toBackend> | undefined;

/** Checks the redaction from the test flow, where failure diagnostics can use adb in sequence. */
export async function checkSubmissionRedaction(): Promise<void> {
  const pending = submissionRedaction;
  submissionRedaction = undefined;
  if (pending === undefined) return;
  const result = await pending.catch(() => undefined);
  await check(result?.status === 204, "the visible account was redacted before submission");
}

export const front = createServer(async (req, res) => {
  const number = ++requestNumber;
  noted(`#${number} ${req.method} ${req.url}`);
  res.on("close", () => noted(`#${number} ${res.writableFinished ? `answered ${res.statusCode}` : "closed without its answer"}`));
  try {
    const path = (req.url ?? "/").split("?")[0]!;
    if (path === "/__test/issuers") return void res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(backend.issuers));
    if (path === "/__test/phone") return void res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ nfc: server.phoneHasNfc, nfc_on: server.phoneNfcOn }));
    if (path === "/api/v1/config" && server.minApp === "unanswered") return void req.socket.destroy();
    if (path === "/api/v1/challenges" && req.method === "POST") {
      challengesAsked++;
      if (server.dropNextChallenge) {
        // As a connection the phone kept and something on the way has closed: the request goes out, and not a byte comes back.
        server.dropNextChallenge = false;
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
    if (server.faceLinks && line === "GET /designers/ds-7k2q9fm4") {
      return void res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end("<h1>@alice</h1>");
    }
    if (line === SUBMISSION && server.redactBeforeSubmit !== null) {
      const shortId = server.redactBeforeSubmit;
      server.redactBeforeSubmit = null;
      submissionRedaction = toBackend("PUT", "/__app-test/redact-threads", shortId, AbortSignal.timeout(60_000));
      await submissionRedaction;
    }
    if (line === "POST /api/v1/records" && server.dropNextRecord) {
      server.dropNextRecord = false;
      for await (const _ of req) void _;
      return void req.socket.destroy();
    }
    const failed = failNext.get(line);
    if (failed !== undefined) {
      failNext.delete(line);
      for await (const _ of req) void _;
      return void res.writeHead(failed.status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Request-Id": failed.requestId }).end(JSON.stringify({ error: failed.code }));
    }
    const turned = turnAway.get(line)?.shift();
    if (turned !== undefined) {
      for await (const _ of req) void _;
      await heldAnswers.get(line);
      return void res.writeHead(turned.status, { "Content-Type": "application/json", "Cache-Control": "no-store", "Retry-After": "60" }).end(JSON.stringify({ error: turned.code }));
    }
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    if (path === "/api/v1/limited-faces" && server.limitedFace !== null) {
      if (line !== "GET /api/v1/limited-faces" || chunks.some((chunk) => chunk.length > 0) || req.headers.cookie || req.headers.authorization) {
        throw new Error("the limited catalog request did not match the public GET");
      }
      return void res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ faces: [server.limitedFace] }));
    }
    if (line === "POST /api/v1/account-display") {
      ownerDisplayBodies.push(JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown);
      const selection = server.ownerDisplayBlocked ? "none" : null;
      return void res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ selection }));
    }
    if (req.method === "POST" && path === "/api/v1/card-face") {
      try {
        const choice = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
        faceChoices.push(Object.keys(choice).sort());
        if (server.limitedFace !== null && choice.face === server.limitedFace.code) {
          refusedLimitedChoices.push(choice.face);
          return void res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "not_eligible" }));
        }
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
    if (server.redactedWithdrawal && line === SUBMISSION && answer.status === 201) {
      const record = JSON.parse(body.toString("utf8"));
      if (record.kinds.length !== 1 || record.kinds[0].kind !== "withdraw") throw new Error("expected a withdrawal");
      record.kinds = [{ platform: "threads", kind: "withdraw", commitment: "ab".repeat(32), account_cards: null }];
      body = Buffer.from(JSON.stringify(record));
    }
    if (server.cardDisplayRedacted && line === "POST /api/v1/card-page" && answer.status === 200) {
      const page = JSON.parse(body.toString("utf8")) as { cards: Record<string, unknown>[] };
      body = Buffer.from(JSON.stringify({ ...page, cards: page.cards.map(card => ({ ...card, account: null, display_stop: "redacted", redacted_seq: 1, switches_left: 5, face: null, card_image_version: null })) }));
    }
    if (server.cardDisplayBlocked && line === "POST /api/v1/card-page" && answer.status === 200) {
      const page = JSON.parse(body.toString("utf8")) as { cards: Record<string, unknown>[] };
      body = Buffer.from(JSON.stringify({ ...page, cards: page.cards.map((card) => ({ ...card, account: null, face: null, card_image_version: null, display_stop: "account_owner" })) }));
    }
    if (server.faceLinks && line === "GET /api/v1/faces" && answer.status === 200) {
      const list = JSON.parse(body.toString("utf8")) as { categories: { code: string; name: string; faces: string[] }[] };
      // The face is in two categories. Its warning follows the face, even in the other category.
      list.categories = [
        { code: "official", name: "島民證明", faces: ["test-light"] },
        { code: "first", name: "第一類", faces: ["test-dark"] },
        { code: "politics", name: "政治", faces: ["test-dark"] },
      ];
      body = Buffer.from(JSON.stringify(list));
    }
    if (server.secondVisiblePlatform && path === "/api/v1/config" && answer.status === 200) {
      const config = JSON.parse(body.toString("utf8"));
      config.platforms.unshift({ platform: "elsewhere", display_name: "Elsewhere", username_format: "[a-z0-9._]{1,30}" });
      body = Buffer.from(JSON.stringify(config));
    }
    const given = server.minApp;
    if (path === "/api/v1/config" && typeof given === "object" && answer.status === 200) body = Buffer.from(JSON.stringify({ ...(JSON.parse(body.toString("utf8")) as object), min_app: given.value }));
    if (path === "/api/v1/card-state" && answer.status === 200) {
      firstCardState ??= body;
      if (server.cardStateFromBefore) body = firstCardState;
      server.cardStateFromBefore = false;
      if (server.currentRedactedSwitchCount !== null) {
        const state = JSON.parse(body.toString("utf8"));
        const hidden = { commitment: "ab".repeat(32) };
        state.last_card_proof ??= "2026-11-06";
        state.proofs_on_last_date ||= 1;
        if (server.redactedDailyLimitOn) {
          state.last_card_proof = server.redactedDailyLimitOn;
          state.proofs_on_last_date = state.daily_limit;
        }
        state.platforms.threads = { current: hidden, last_declared: hidden, switch_count: server.currentRedactedSwitchCount };
        body = Buffer.from(JSON.stringify(state));
      }
      if (server.secondVisiblePlatform) {
        const state = JSON.parse(body.toString("utf8"));
        state.platforms.elsewhere = { current: "alice.e", last_declared: "alice.e", switch_count: 0 };
        body = Buffer.from(JSON.stringify(state));
      }
      if (server.unknownRedacted) {
        const state = JSON.parse(body.toString("utf8"));
        const hidden = { commitment: "cd".repeat(32) };
        state.platforms.elsewhere = { current: hidden, last_declared: hidden, switch_count: 0 };
        body = Buffer.from(JSON.stringify(state));
      }
      if (server.withdrawnRedacted) {
        const state = JSON.parse(body.toString("utf8"));
        state.platforms.threads = { current: null, last_declared: { commitment: "ab".repeat(32) }, switch_count: 0 };
        body = Buffer.from(JSON.stringify(state));
        server.withdrawnRedacted = false;
      }
    }
    answered.set(line, answer.status);
    tookMs.set(line, Date.now() - askedAt.get(line)!);
    if (server.slow) await sleep(ANSWERS_IN.find(([what]) => what.test(path))?.[1] ?? 0);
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

/** The card's image and the thumbnails of the first category: the requests of what 選一張卡面 shows first. */
export let pictureLines: string[] = [];

/** Waits until each of [pictureLines] was answered, for 20 seconds at most. */
async function picturesAnswered(): Promise<void> {
  const submitted = sentAt.get(SUBMISSION)!;
  const list = JSON.parse(await (await fetch(`${backend.origin}/api/v1/faces`)).text()) as { faces: { code: string; thumbnail: string }[]; categories: { faces: string[] }[] };
  pictureLines = [CARD_IMAGE, ...list.categories[0]!.faces.map((code) => `GET ${list.faces.find((f) => f.code === code)!.thumbnail}`)];
  const came = (line: string): boolean => (line.startsWith("GET") ? sentAt.has(line) : (sentAt.get(line) ?? 0) > submitted);
  await waitUntil(() => pictureLines.every(came), 20_000);
}
