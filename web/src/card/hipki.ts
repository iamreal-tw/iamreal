// The card through MOICA's component (HiPKI) on the cardholder's computer.
//
// The component serves no CORS headers, so a page cannot call it with
// fetch. It serves a page instead, `/popupForm`, that a page opens as a
// window: the window posts `{"func":"getTbs"}` to its opener when it is
// ready, the opener posts it one request, the window does it with the card
// and posts the reply back, then closes itself. One request per window.
// Written from reading the PSE web example (hipki-popup.ts, hipki-client.ts)
// and the benchmark page of web-isolation-bench; nothing is copied.
//
// What this file trusts, and what it does not:
//
//   - The component's address is a constant (target.ts), never taken from a
//     server's answer or the page's address. Requests are posted to that
//     origin only (postMessage's targetOrigin), so a window that navigated
//     elsewhere receives nothing, PIN included.
//   - Only messages whose origin is the component's are read; any other
//     message (an extension, another window) is ignored.
//   - The reply is read strictly. The certificates go to the flow, which
//     checks them itself; the signature too, with the certificate the
//     component says made it (the flow stops unless it is the one it chose).
//   - The PIN: a signing request is never sent without one; it is put into
//     the request and nowhere else (no field of this object holds it); a
//     reply that is not a success is reported to the flow, which stops and
//     lets the cardholder decide. Nothing here sends a request again.
//
// A browser lets one click open one window. The screen calls open()
// synchronously in its click handler, before anything is awaited; the next
// readCertificates() or sign() uses that window.
//
// How the component reports errors was learnt by reading code, not by
// trying (no wrong PIN was ever sent to a real card to find out): the PSE
// example checks `ret_code` and `last_error`; Chunghwa Telecom's client
// library (ChtICToken.js and index.js in moda-gov-tw/TWDIW-official-app)
// names the codes used below. README.md lists which behaviours were tested.
import { type Card, CardError, type CardSignature, type SignatureDelivery } from "./card.ts";

/** How long the window has to say it is ready. A component that is not running never does. */
export const READY_MS = 8_000;
/** How long a reply may take once the request is sent. Reading took about 3.4 s, signing 1.6 to 3 s (2026-11-11, 2026-11-16). */
export const REPLY_MS = 30_000;

const POPUP_PATH = "/popupForm";
const POPUP_FEATURES = "popup,width=420,height=300";

/**
 * A new name for each window: 128 random bits. With a fixed name, a page
 * that opened this one could reach the component's window by that name and
 * navigate it elsewhere (tried in Chrome 157, 2026-11-16; the page's
 * Cross-Origin-Opener-Policy cuts that page off too, README.md, "頁面需要的標頭").
 * Each window is closed before the next is opened (open(), request()).
 */
function popupName(): string {
  let s = "iamreal-";
  for (const b of crypto.getRandomValues(new Uint8Array(16))) s += b.toString(16).padStart(2, "0");
  return s;
}

// The component's codes (ChtICToken.js, index.js "MajorErrorReason" and
// "MinorErrorReason"). `ret_code` is the major one; with LOGIN_FAILED,
// `last_error` says why.
/** 未插入IC卡 */
const NO_CARD = 0x76000006;
/** 無可用讀卡機 */
const NO_READER = 0x76100003;
/** IC卡登入失敗: the PIN was not accepted; last_error says why. */
const LOGIN_FAILED = 0x76100006;
/** PKCS#11 CKR_PIN_INCORRECT: PIN碼錯誤 */
const CKR_PIN_INCORRECT = 0xa0;
/** PKCS#11 CKR_PIN_LEN_RANGE: PIN碼長度錯誤 */
const CKR_PIN_LEN_RANGE = 0xa2;
/** PKCS#11 CKR_PIN_LOCKED: 已鎖卡 */
const CKR_PIN_LOCKED = 0xa4;

/**
 * The messages the flow has the card sign: the scope string and the
 * declaration code, 31 ASCII characters each, sent as text (the component
 * signs the text's bytes: 2026-11-11). Only characters that need no
 * escaping are sent.
 */
const MESSAGE_CHARS = /^[A-Za-z0-9:_.-]{31}$/;
/**
 * Chunghwa's library writes `+` as `%2B` in the request, which suggests the
 * component decodes the request like a URL; a PIN with `+` or `%` might
 * reach the card changed and use up a try. Such a PIN is not sent.
 */
const PIN_CHARS = /^[\x21-\x7e]+$/;
const PIN_UNSAFE = /[+%]/;

export class HipkiCard implements Card {
  private readonly origin: string;
  private next: Popup | null = null;
  private busy: Promise<void> | null = null;
  /** The reader of the last readCertificates() (readerOfReply), or null. */
  private reader: string | null = null;

  constructor(origin: string) {
    // Throws on anything but an origin.
    if (new URL(origin).origin !== origin) throw new Error("not an origin");
    this.origin = origin;
  }

  /**
   * Opens the component's window for the next readCertificates() or sign().
   * Call it synchronously in the click handler, after release() has settled.
   * Returns false if the browser blocks it or the previous window is in use
   * or still closing. No request is sent in either case.
   */
  open(): boolean {
    if (this.busy || this.next?.opened) return false;
    this.next = new Popup(this.origin);
    return this.next.opened;
  }

  /** Closes an unused window and waits until the previous window is closed. */
  release(): Promise<void> {
    const popup = this.next;
    this.next = null;
    if (popup?.opened) this.waitForClose(popup.close());
    return this.busy ?? Promise.resolve();
  }

  private waitForClose(closed: Promise<void>): void {
    this.busy = closed.then(() => { this.busy = null; });
  }

  private request(body: string, onConnected?: () => void, delivery?: SignatureDelivery): Promise<string> {
    if (this.busy) return Promise.reject(new CardError("popup_blocked"));
    const popup = this.next ?? new Popup(this.origin);
    this.next = null;
    const reply = popup.request(body, onConnected, delivery);
    if (popup.opened) {
      const close = () => popup.close();
      this.waitForClose(reply.then(close, close));
    }
    return reply;
  }

  async readCertificates(onConnected?: () => void): Promise<Uint8Array[]> {
    this.reader = null;
    const reply = await this.request(JSON.stringify({ func: "GetUserCert" }), onConnected);
    const certificates = certificatesOfReply(reply);
    this.reader = readerOfReply(reply);
    return certificates;
  }

  /** The reader of the last readCertificates(), as the component names it (readerOfReply). */
  readerName(): string | null {
    return this.reader;
  }

  sign(message: Uint8Array, pin: string, delivery?: SignatureDelivery): Promise<CardSignature> {
    const tbs = String.fromCharCode(...message);
    // Nothing is sent that the component could read differently from what
    // the flow meant: a message that is not 31 known characters, an empty
    // PIN, a PIN with characters it might decode.
    if (!MESSAGE_CHARS.test(tbs)) {
      this.release();
      return Promise.reject(new CardError("card_error", "message_format"));
    }
    if (!PIN_CHARS.test(pin) || PIN_UNSAFE.test(pin)) {
      this.release();
      return Promise.reject(new CardError("card_error", pin === "" ? "no_pin" : "pin_characters"));
    }
    // The request is built here and handed to the window; no field keeps it.
    return this.request(JSON.stringify({ func: "MakeSignature", tbs, hashAlgorithm: "SHA256", signatureType: "PKCS1", pin }), undefined, delivery).then(signatureOfReply);
  }
}

/** One window of the component: one request, one reply. */
/** Delays between checks, at least 100, 300 and 1,000 ms after close (Popup.close). */
const CLOSE_CHECK_DELAYS_MS: readonly number[] = [100, 200, 700];

function closeWindow(win: Window | null): void {
  try {
    if (win && !win.closed) win.close();
  } catch {
    // A window that cannot be reached is already gone.
  }
}

class Popup {
  private readonly origin: string;
  private readonly win: Window | null;
  private readonly openedAt = performance.now();
  private ready = false;
  private waitingReady: (() => void) | null = null;
  private waitingReply: ((text: string) => void) | null = null;
  private readonly onMessage = (ev: MessageEvent): void => {
    // Only the component's origin; only text, as the component sends.
    if (ev.origin !== this.origin || typeof ev.data !== "string") return;
    if (!this.ready) {
      let m: unknown;
      try {
        m = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (typeof m !== "object" || m === null || (m as { func?: unknown }).func !== "getTbs") return;
      this.ready = true;
      this.waitingReady?.();
      return;
    }
    this.waitingReply?.(ev.data);
  };

  constructor(origin: string) {
    this.origin = origin;
    let win: Window | null = null;
    try {
      win = window.open(origin + POPUP_PATH, popupName(), POPUP_FEATURES);
    } catch {
      win = null;
    }
    this.win = win;
    if (win) window.addEventListener("message", this.onMessage);
  }

  /** False if the browser blocked the window. */
  get opened(): boolean {
    return this.win !== null;
  }

  /**
   * Closes the window, and looks again later: Chrome does not always close a
   * window closed a few milliseconds after it was opened, while its first
   * page is still loading in another process. `closed`
   * turns true, then false again, and the window stays on the screen. Each
   * look closes it again if it is still open.
   */
  close(): Promise<void> {
    window.removeEventListener("message", this.onMessage);
    const win = this.win;
    closeWindow(win);
    // A ready window has finished its first navigation. For an unused
    // window, even an immediate `closed` can be transient during startup.
    return new Promise((resolve) => {
      const checkAgain = (check: number): void => {
        const delay = CLOSE_CHECK_DELAYS_MS[check];
        setTimeout(() => {
          if (this.closed() && (this.ready || check >= CLOSE_CHECK_DELAYS_MS.length - 1)) {
            resolve();
            return;
          }
          closeWindow(win);
          checkAgain(check + 1);
        }, delay ?? 1_000);
      };
      checkAgain(0);
    });
  }

  private closed(): boolean {
    try {
      return this.win === null || this.win.closed;
    } catch {
      return true;
    }
  }

  /**
   * Waits until the window is ready, posts `body` to it, and resolves with
   * its reply. `onReady` is called when the window says it is ready (the
   * component answered), just before `body` is posted. A signing request
   * can be cancelled while it waits for the component to become ready.
   */
  request(body: string, onReady?: () => void, delivery?: SignatureDelivery): Promise<string> {
    // Nothing is sent: the request never leaves this page.
    if (!this.win) return Promise.reject(new CardError("popup_blocked"));
    return new Promise<string>((resolve, reject) => {
      let payload: string | null = body;
      body = "";
      let done = false;
      const finish = (err: unknown, text?: string): void => {
        if (done) return;
        done = true;
        payload = null;
        clearTimeout(readyTimer);
        clearTimeout(replyTimer);
        clearInterval(closedPoll);
        delivery?.signal.removeEventListener("abort", abort);
        this.waitingReady = null;
        this.waitingReply = null;
        if (err !== null) reject(err);
        else resolve(text!);
      };
      const abort = () => finish(new CardError("card_error", "cancelled"));
      let replyTimer: ReturnType<typeof setTimeout> | undefined;
      const send = (): void => {
        if (done) return;
        clearTimeout(readyTimer);
        try {
          onReady?.();
        } catch {
          // For the screen's progress only; the request goes on.
        }
        try {
          delivery?.beforeSend();
        } catch (e) {
          return finish(e);
        }
        if (done) return;
        try {
          this.win!.postMessage(payload, this.origin);
        } catch {
          return finish(new CardError("card_error", "post_failed"));
        }
        payload = null;
        delivery?.signal.removeEventListener("abort", abort);
        replyTimer = setTimeout(() => finish(new CardError("card_error", "timeout")), REPLY_MS);
        delivery?.onSent();
      };
      this.waitingReply = (text) => finish(null, text);
      const readyTimer = setTimeout(
        () => finish(new CardError("component_unreachable")),
        Math.max(0, READY_MS - (performance.now() - this.openedAt)),
      );
      // A window the cardholder closed will never answer. The component's
      // window closes itself right after posting its reply, so a closed
      // window gets a moment for that reply to arrive first.
      const closedPoll = setInterval(() => {
        if (!this.closed()) return;
        clearInterval(closedPoll);
        setTimeout(() => finish(new CardError(this.ready ? "card_error" : "component_unreachable", this.ready ? "popup_closed" : "")), 1_000);
      }, 250);
      delivery?.signal.addEventListener("abort", abort, { once: true });
      if (delivery?.signal.aborted) abort();
      else if (this.ready) send();
      else this.waitingReady = send;
    });
  }
}

// Reading the replies ---------------------------------------------------------

type Reply = Record<string, unknown>;

function parseReply(text: string): Reply {
  let r: unknown;
  try {
    r = JSON.parse(text);
  } catch {
    throw new CardError("card_error", "reply_format");
  }
  if (typeof r !== "object" || r === null || Array.isArray(r)) throw new CardError("card_error", "reply_format");
  return r as Reply;
}

/** A code as an unsigned 32-bit number; the component writes some as negative numbers. null if it is not a number. */
function code32(x: unknown): number | null {
  if (typeof x !== "number" || !Number.isFinite(x)) return null;
  if (x >= 2 ** 63) return null; // a 64-bit value JSON cannot carry exactly (0xFFFFFFFF8000000N)
  return Number(BigInt.asUintN(32, BigInt(Math.trunc(x))));
}

/** The CardError for a reply whose `ret_code` is not 0, or whose `last_error` is not 0. */
export function replyError(r: Reply): CardError {
  const major = code32(r.ret_code);
  const minorRaw = r.last_error;
  const minor = code32(minorRaw);
  if (major === NO_READER) return new CardError("no_reader", hex(major));
  if (major === NO_CARD) return new CardError("no_card", hex(major));
  if (major === LOGIN_FAILED) {
    if (minor === CKR_PIN_LOCKED) return new CardError("card_locked");
    // 0x80000001 and 0x80000002: wrong PIN, one or two tries left
    // (written as -2147483647, -2147483646 or as 0xFFFFFFFF8000000N).
    const left = minor === 0x80000001 ? 1 : minor === 0x80000002 ? 2 : null;
    if (left !== null) return new CardError("pin_incorrect", "", left);
    // A 64-bit value JSON could not carry exactly: which of the two it was is lost.
    const inexact = typeof minorRaw === "number" && minorRaw >= 2 ** 63;
    if (minor === CKR_PIN_INCORRECT || minor === CKR_PIN_LEN_RANGE || inexact) return new CardError("pin_incorrect");
  }
  const parts = [major === null ? "no_code" : hex(major)];
  if (minor !== null && minor !== 0) parts.push(hex(minor));
  return new CardError("card_error", parts.join("_"));
}

const hex = (n: number): string => n.toString(16);

function isSuccess(r: Reply): boolean {
  return r.ret_code === 0 && (r.last_error === undefined || r.last_error === 0);
}

function base64Bytes(s: unknown, what: string): Uint8Array {
  if (typeof s !== "string" || s.length === 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(s) || s.length % 4 !== 0) {
    throw new CardError("card_error", what);
  }
  // Decode into the returned buffer so a signature has no intermediate binary string.
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const padding = s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0;
  const bytes = new Uint8Array(s.length / 4 * 3 - padding);
  let bits = 0;
  let value = 0;
  let output = 0;
  for (let i = 0; i < s.length - padding; i++) {
    value = (value << 6) | alphabet.indexOf(s[i]!);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[output++] = (value >>> bits) & 255;
    }
  }
  return bytes;
}

/** The slots of a GetUserCert reply whose reader has a card: those with a token. */
const slotsWithCard = (slots: unknown[]): Reply[] => slots.filter((s): s is Reply => typeof s === "object" && s !== null && typeof (s as Reply).token === "object" && (s as Reply).token !== null);

/**
 * The certificates of a GetUserCert reply, from every reader that has a
 * card. With two cards in two readers, both cards' certificates are
 * returned and the flow stops (two certificates pass: ambiguous).
 *
 * The reply lists one slot per reader, with a token when the reader has a
 * card: no slot is no reader, slots without a token are readers without a
 * card (read from the PSE example and Chunghwa Telecom's library; a reply
 * of a computer with no reader was not seen).
 */
export function certificatesOfReply(text: string): Uint8Array[] {
  const r = parseReply(text);
  if (!isSuccess(r)) throw replyError(r);
  if (!Array.isArray(r.slots)) throw new CardError("card_error", "reply_format");
  if (r.slots.length === 0) throw new CardError("no_reader");
  const tokens = slotsWithCard(r.slots);
  if (tokens.length === 0) throw new CardError("no_card");
  const out: Uint8Array[] = [];
  for (const s of tokens) {
    const certs = (s.token as Reply).certs;
    if (certs === undefined) continue;
    if (!Array.isArray(certs)) throw new CardError("card_error", "reply_format");
    for (const c of certs) {
      if (typeof c !== "object" || c === null) throw new CardError("card_error", "reply_format");
      out.push(base64Bytes((c as Reply).certb64, "certificate_format"));
    }
  }
  return out;
}

/**
 * The card reader's name in a GetUserCert reply: the `slotDescription` of
 * the one slot with a card, as the component wrote it (the field the
 * reader is named by in the reply; Chunghwa Telecom's library, read in the
 * header, sends it on as `readername`). None if no
 * slot or more than one has a card, if it is not a string, or if the reply is
 * not a success. Whether it may be sent is the counts' to say (counts.ts).
 */
export function readerOfReply(text: string): string | null {
  try {
    const r = parseReply(text);
    if (!isSuccess(r) || !Array.isArray(r.slots)) return null;
    const withCard = slotsWithCard(r.slots);
    const name = withCard.length === 1 ? withCard[0]!.slotDescription : undefined;
    return typeof name === "string" ? name : null;
  } catch {
    return null;
  }
}

/** The signature of a MakeSignature reply, and the certificate the component says made it. */
export function signatureOfReply(text: string): CardSignature {
  const r = parseReply(text);
  if (!isSuccess(r)) throw replyError(r);
  const signature = base64Bytes(r.signature, "signature_format");
  try {
    if (signature.length !== 256) throw new CardError("card_error", "signature_format");
    const certificate = base64Bytes(r.certb64, "no_certificate_in_reply");
    return { signature, certificate };
  } catch (error) {
    signature.fill(0);
    throw error;
  }
}
