// The back end and the cards of the card proof flow (../card-proof.ts), as web/test/app-backend.ts wrote them, and its clock.
import { createPrivateKey } from "node:crypto";
import { readFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { join } from "node:path";
import { emulator, repo } from "./run.ts";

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
export const backendFile = join(repo, "web", "test-output", "app", "backend.json");
export let backend: Backend;
try {
  backend = JSON.parse(readFileSync(backendFile, "utf8")) as Backend;
} catch {
  throw new Error(`${backendFile} is not there: card-proof.ts is run by web/test/app-backend.ts (see the top of that file)`);
}
export const PIN = backend.pin;
/** The card's key as Java reads it (PKCS #8). */
const asPkcs8 = (pkcs1: string): string => createPrivateKey({ key: Buffer.from(pkcs1, "base64"), format: "der", type: "pkcs1" }).export({ format: "der", type: "pkcs8" }).toString("base64");
export const key = asPkcs8(backend.private_key);
/** The card as the fake build takes it (src/fake/…/FakeCard.kt). `pauseMs`: how long it takes over each thing, so that the panel can be read. */
export const card = async (pauseMs = 0): Promise<string> => JSON.stringify({ certificates: backend.certificates, key, pin: PIN, pause_ms: pauseMs });
/**
 * A card that is not the one read: where the app looks for the signing certificate, it has another one
 * (the same two certificates, in the other order). Same key, same PIN: only the comparison keeps the PIN from it.
 */
export const otherCard = JSON.stringify({ certificates: [...backend.certificates].reverse(), key, pin: PIN, pause_ms: 0 });
/** Another card altogether, with an island proof of its own or none; and the same one, expired. */
export const secondCard = JSON.stringify({ certificates: backend.second.certificates, key: asPkcs8(backend.second.private_key), pin: PIN, pause_ms: 0 });
export const expiredCard = JSON.stringify({ certificates: backend.second.expired, key: asPkcs8(backend.second.private_key), pin: PIN, pause_ms: 0 });
/** The card that was read, but the secure channel cannot be made with it: it stops before any PIN goes (card/GpkiCard.kt makes the channel while it reads). */
export const cardWithoutChannel = JSON.stringify({ certificates: backend.certificates, key, pin: PIN, pause_ms: 0, no_channel: true });

/** The card that was read, leaving the phone at `where` (src/fake/…/FakeCard.kt): while it is read, while the PIN is on its way, or after it took the PIN. */
export const leaving = (where: "reading" | "pin" | "signing"): string => JSON.stringify({ certificates: backend.certificates, key, pin: PIN, pause_ms: 0, leaves: where });
/** In place of a card: the phone's NFC is turned off, or the phone has none. */
export const nfc = (what: "off" | "none"): string => JSON.stringify({ nfc: what });
/** A PIN the card does not take, as long as the card's. */
export const WRONG_PIN = /^0+$/.test(PIN) ? "1".repeat(PIN.length) : "0".repeat(PIN.length);

/** The date in Taiwan `days` after the day the back end's clock starts on. */
const dayAfter = (days: number): string => new Date(Date.parse(backend.now) + 8 * 3600_000 + days * 86_400_000).toISOString().slice(0, 10);
export const today = dayAfter(0);
export const tomorrow = dayAfter(1);
/**
 * A request of the test's own to the back end (app-backend.ts), on a connection of its own. Not fetch: the test holds its
 * event loop in adb for seconds at a time, and fetch then takes a pooled connection the back end has already closed
 * ("other side closed", Node 25).
 */
export function toBackend(method: string, path: string, body?: string): Promise<{ status: number; text: string }> {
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
export async function setClocks(time: Date): Promise<void> {
  const res = await toBackend("PUT", "/__app-test/clock", time.toISOString());
  if (res.status !== 204) throw new Error(`setting the back end's clock: HTTP ${res.status}`);
  emulator.shell(`date @${Math.floor(time.getTime() / 1000)}`);
}
