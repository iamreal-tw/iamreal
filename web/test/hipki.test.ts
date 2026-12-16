// Reading the replies of MOICA's component (src/card/hipki.ts). The shapes
// and codes come from reading the PSE web example and Chunghwa Telecom's
// client library, not from a real card's errors (web/README.md); the window
// round trip runs in the headless browser test against a fake component
// (test/e2e/ui.ts).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { CardError } from "../src/card/card.ts";
import { HipkiCard, certificatesOfReply, readerOfReply, replyError, signatureOfReply } from "../src/card/hipki.ts";

const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");
const certA = Uint8Array.of(0x30, 0x03, 0x02, 0x01, 0x01);
const certB = Uint8Array.of(0x30, 0x03, 0x02, 0x01, 0x02);

function cardError(f: () => unknown): { code: string; detail: string } {
  try {
    f();
  } catch (e) {
    assert.ok(e instanceof CardError, String(e));
    return { code: e.code, detail: e.detail };
  }
  assert.fail("no CardError");
}

describe("GetUserCert", () => {
  test("the certificates of the reader with a card", () => {
    const reply = {
      ret_code: 0,
      last_error: 0,
      version: "2.3.3",
      slots: [
        { slotDescription: "empty reader" },
        { slotDescription: "reader", token: { serialNumber: "X", certs: [{ certb64: b64(certA), label: "sign" }, { certb64: b64(certB) }] } },
      ],
    };
    assert.deepEqual(certificatesOfReply(JSON.stringify(reply)), [certA, certB]);
  });

  test("readers without a card: no card; no reader at all: no reader", () => {
    assert.deepEqual(cardError(() => certificatesOfReply(JSON.stringify({ ret_code: 0, slots: [{ slotDescription: "r" }] }))), { code: "no_card", detail: "" });
    assert.deepEqual(cardError(() => certificatesOfReply(JSON.stringify({ ret_code: 0x76000006 }))), { code: "no_card", detail: "76000006" });
    assert.deepEqual(cardError(() => certificatesOfReply(JSON.stringify({ ret_code: 0, slots: [] }))), { code: "no_reader", detail: "" });
    assert.deepEqual(cardError(() => certificatesOfReply(JSON.stringify({ ret_code: 0x76100003 }))), { code: "no_reader", detail: "76100003" });
  });

  test("the card reader's name: the slotDescription of the one slot with a card, as the component wrote it; none otherwise", () => {
    const token = { serialNumber: "X", certs: [{ certb64: b64(certA) }] };
    const of = (slots: unknown[]) => readerOfReply(JSON.stringify({ ret_code: 0, slots }));
    assert.equal(of([{ slotDescription: "ACS ACR39U ICC Reader 0", token }]), "ACS ACR39U ICC Reader 0");
    // Another reader without a card: the one with the card.
    assert.equal(of([{ slotDescription: "Empty Reader 0" }, { slotDescription: "Card Reader 1", token }]), "Card Reader 1");
    // As written: its form is the counts' to check (counts.ts), not rewritten here.
    assert.equal(of([{ slotDescription: "Microsoft Usbccid Smartcard Reader (WUDF) 0", token }]), "Microsoft Usbccid Smartcard Reader (WUDF) 0");
    // Two cards, no name, a name that is not a string, a reply that is not a success: none.
    assert.equal(of([{ slotDescription: "A", token }, { slotDescription: "B", token }]), null);
    assert.equal(of([{ token }]), null);
    assert.equal(of([{ slotDescription: 7, token }]), null);
    assert.equal(readerOfReply(JSON.stringify({ ret_code: 0x76100003 })), null);
    assert.equal(readerOfReply("not json"), null);
  });

  test("a card without certificates: none (the flow says it)", () => {
    assert.deepEqual(certificatesOfReply(JSON.stringify({ ret_code: 0, slots: [{ token: { certs: [] } }] })), []);
  });

  test("anything not read strictly is a card error with a code", () => {
    assert.deepEqual(cardError(() => certificatesOfReply("not json")), { code: "card_error", detail: "reply_format" });
    assert.deepEqual(cardError(() => certificatesOfReply("[]")), { code: "card_error", detail: "reply_format" });
    assert.deepEqual(cardError(() => certificatesOfReply(JSON.stringify({ ret_code: 0 }))), { code: "card_error", detail: "reply_format" });
    assert.deepEqual(cardError(() => certificatesOfReply(JSON.stringify({ ret_code: 0, slots: [{ token: { certs: [{ certb64: "!!" }] } }] }))), {
      code: "card_error",
      detail: "certificate_format",
    });
    // 禁止存取的網域 (0x7600000F): the component refused this site.
    assert.deepEqual(cardError(() => certificatesOfReply(JSON.stringify({ ret_code: 0x7600000f, message: "x" }))), { code: "card_error", detail: "7600000f" });
    // A success code with a minor error is not a success.
    assert.deepEqual(cardError(() => certificatesOfReply(JSON.stringify({ ret_code: 0, last_error: 6, slots: [] }))), { code: "card_error", detail: "0_6" });
  });
});

describe("MakeSignature", () => {
  const sig = new Uint8Array(256).fill(7);

  test("takes the PIN only when the component is ready to receive it", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const origin = "http://127.0.0.1:12345";
    const global = globalThis as { window?: unknown };
    const before = global.window;
    const events: string[] = [];
    let receive!: (message: { origin: string; data: string }) => void;
    let blocked = true;
    let closed = false;
    global.window = {
      open: () => blocked ? null : {
        get closed() { return closed; },
        close: () => { closed = true; },
        postMessage: (body: string, target: string) => {
          assert.equal(target, origin);
          assert.deepEqual(JSON.parse(body), { func: "MakeSignature", tbs: "A".repeat(31), hashAlgorithm: "SHA256", signatureType: "PKCS1", pin: "123456" });
          events.push("posted");
        },
      },
      addEventListener: (_: string, listener: typeof receive) => { receive = listener; },
      removeEventListener: () => undefined,
    };
    try {
      const card = new HipkiCard(origin);
      const code = new TextEncoder().encode("A".repeat(31));
      const signal = new AbortController().signal;
      const takePin = () => { events.push("taken"); return "123456"; };
      await assert.rejects(card.sign(code, takePin, signal), { code: "popup_blocked" });
      assert.equal(events.length, 0);
      blocked = false;
      const reply = card.sign(code, takePin, signal).then(result => { events.push("reply"); return result; });
      assert.equal(events.length, 0);
      receive({ origin, data: '{"func":"getTbs"}' });
      assert.deepEqual(events, ["taken", "posted"]);
      receive({ origin, data: JSON.stringify({ ret_code: 0, signature: b64(sig), certb64: b64(certA) }) });
      await reply;
      assert.deepEqual(events, ["taken", "posted", "reply"]);
      for (const delay of [100, 200, 700]) t.mock.timers.tick(delay);
      await card.release();
    } finally {
      global.window = before;
    }
  });

  test("the signature and the certificate that made it", () => {
    const r = signatureOfReply(JSON.stringify({ func: "sign", ret_code: 0, last_error: 0, signature: b64(sig), certb64: b64(certA), cardSN: "X" }));
    assert.deepEqual(r, { signature: sig, certificate: certA });
  });

  test("a reply without the certificate, or a signature of the wrong length, is a card error", () => {
    assert.deepEqual(cardError(() => signatureOfReply(JSON.stringify({ ret_code: 0, signature: b64(sig) }))), { code: "card_error", detail: "no_certificate_in_reply" });
    assert.deepEqual(cardError(() => signatureOfReply(JSON.stringify({ ret_code: 0, signature: b64(sig.subarray(1)), certb64: b64(certA) }))), {
      code: "card_error",
      detail: "signature_format",
    });
  });

  test("the PIN was not accepted: wrong, or locked", () => {
    const login = (last_error: unknown) => cardError(() => signatureOfReply(JSON.stringify({ ret_code: 0x76100006, last_error })));
    assert.equal(login(0xa0).code, "pin_incorrect");
    assert.equal(login(0xa2).code, "pin_incorrect");
    // One or two tries left, written three ways.
    for (const x of [0x80000001, 0x80000002, -2147483647, -2147483646]) assert.equal(login(x).code, "pin_incorrect", String(x));
    // How many are left goes with it; 0xA0 and 0xA2 do not say.
    const left = (last_error: unknown) => {
      try {
        signatureOfReply(JSON.stringify({ ret_code: 0x76100006, last_error }));
      } catch (e) {
        if (e instanceof CardError) return e.triesLeft;
      }
      return undefined;
    };
    assert.deepEqual([0x80000001, 0x80000002, -2147483647, -2147483646, 0xa0, 0xa2].map(left), [1, 2, 1, 2, null, null]);
    // The same as a 64-bit number, which JSON does not carry exactly: wrong, and how many are left is not known.
    assert.equal(cardError(() => signatureOfReply('{"ret_code":1980760070,"last_error":18446744071562067969}')).code, "pin_incorrect");
    assert.equal(login(0xa4).code, "card_locked");
    // Login failed without a reason: not guessed; a card error with the code.
    assert.deepEqual(login(0), { code: "card_error", detail: "76100006" });
    // The component's codes written as negative numbers.
    assert.deepEqual(replyError({ ret_code: 0x76100006 - 2 ** 32, last_error: 0xa4 }).code, "card_locked");
  });

  test("other codes: a card error with the code", () => {
    assert.deepEqual(cardError(() => signatureOfReply(JSON.stringify({ ret_code: 0x76000998 }))), { code: "card_error", detail: "76000998" });
    assert.deepEqual(cardError(() => signatureOfReply(JSON.stringify({ ret_code: "x" }))), { code: "card_error", detail: "no_code" });
  });
});

// Another site that opened this page could find the component's window by
// its fixed name. Each window now gets a name of its own. A stand-in
// `window` records what window.open was given.
describe("the component's window", () => {
  interface Opened {
    url: string;
    name: string;
    closed: boolean;
    closedBeforeNextOpen: boolean | null;
  }
  function fakeWindow(): { opened: Opened[]; restore: () => void } {
    const opened: Opened[] = [];
    const g = globalThis as { window?: unknown };
    const before = g.window;
    g.window = {
      open: (url: string, name: string) => {
        for (const o of opened) if (o.closedBeforeNextOpen === null) o.closedBeforeNextOpen = o.closed;
        const o: Opened = { url, name, closed: false, closedBeforeNextOpen: null };
        opened.push(o);
        return {
          get closed() {
            return o.closed;
          },
          close: () => (o.closed = true),
          postMessage: () => undefined,
        };
      },
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    };
    return { opened, restore: () => (g.window = before) };
  }

  test("a name of its own each time, not one another page could guess; the last one closed before the next opens", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const w = fakeWindow();
    try {
      const card = new HipkiCard("http://localhost:61161");
      for (let i = 0; i < 3; i++) {
        assert.equal(card.open(), true);
        const released = card.release();
        for (const delay of [100, 200, 700]) t.mock.timers.tick(delay);
        await released;
      }
      assert.equal(w.opened.length, 3);
      const names = w.opened.map((o) => o.name);
      assert.equal(new Set(names).size, 3, `three names: ${names.join(", ")}`);
      for (const n of names) {
        assert.notEqual(n, "iamreal-hipki");
        assert.match(n, /^iamreal-[0-9a-f]{32}$/, n);
      }
      assert.ok(w.opened.every((o) => o.url === "http://localhost:61161/popupForm"));
      assert.deepEqual(
        w.opened.map((o) => o.closedBeforeNextOpen),
        [true, true, null],
        "each window was closed before the next was opened",
      );
      assert.ok(w.opened.every((o) => o.closed));
    } finally {
      w.restore();
    }
  });

  // Chrome sometimes leaves open a window closed a few
  // milliseconds after it was opened (its first page still loading in
  // another process): `closed` turns true, then false again. The bridge looks
  // again and closes it again.
  test("a retry cannot open a window while a discarded window is still closing", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const g = globalThis as { window?: unknown };
    const before = g.window;
    let opened = 0;
    let closed = false;
    g.window = {
      open: () => {
        opened++;
        return {
          get closed() {
            return closed;
          },
          close: () => (closed = true),
        };
      },
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    };
    try {
      const card = new HipkiCard("http://127.0.0.1:12345");
      assert.equal(card.open(), true);
      const released = card.release();
      assert.equal(closed, true);
      t.mock.timers.tick(100);
      t.mock.timers.tick(50);
      closed = false; // Chrome brings back the window while its first page loads.
      t.mock.timers.tick(50);
      assert.equal(card.open(), false);
      assert.equal(opened, 1);
      t.mock.timers.tick(100);
      assert.equal(closed, true, "the bridge closed the old window again");
      assert.equal(card.open(), false, "the final close check has not run yet");
      t.mock.timers.tick(700);
      await released;
      assert.equal(closed, true);
      assert.equal(card.open(), true);
      assert.equal(opened, 2);
      const retryReleased = card.release();
      for (const delay of [100, 200, 700]) t.mock.timers.tick(delay);
      await retryReleased;
    } finally {
      g.window = before;
    }
  });

  test("a window that did not close the first time is closed again", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const g = globalThis as { window?: unknown };
    const before = g.window;
    let closes = 0;
    let closed = false;
    g.window = {
      open: () => ({
        get closed() {
          return closed;
        },
        // The first close does not take: the window is open again right after.
        close: () => {
          closes++;
          closed = closes > 1;
        },
        postMessage: () => undefined,
      }),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    };
    try {
      const card = new HipkiCard("http://localhost:61161");
      assert.equal(card.open(), true);
      const released = card.release();
      assert.equal(closes, 1);
      assert.equal(closed, false, "still open after the first close");
      t.mock.timers.tick(100);
      assert.equal(closed, true, "closed when looked at again");
      assert.equal(closes, 2);
      t.mock.timers.tick(200);
      t.mock.timers.tick(700);
      await released;
      assert.equal(closes, 2, "a window that is closed is not closed again");
    } finally {
      g.window = before;
    }
  });
});
