// src/target.ts of the test build (test/build.ts): the test's issuer keys,
// the fake MOICA's address and a short wait for it, which the caller passes
// as `--define`, and a clock the test sets (test-build/index.ts). Never in
// the deployed build (test/bundle.test.ts).
import type { IssuerKey } from "../src/issuers.ts";
import type { CrlSource } from "../src/mirror.ts";
import { TEST_CRL_PATHS } from "./crl-paths.ts";

declare const __IAMREAL_TEST_ISSUERS__: IssuerKey[];
declare const __IAMREAL_TEST_MOICA__: string;
declare const __IAMREAL_TEST_CRL_TIMEOUT_MS__: number;
declare const __IAMREAL_TEST_CRL_TREE_TIMEOUT_MS__: number;
declare const __IAMREAL_TEST_CRL_CATCH_UP_MS__: number;

export const ISSUERS: readonly IssuerKey[] = __IAMREAL_TEST_ISSUERS__;

/** The fake MOICA's two CRLs (test/harness.ts). */
export const CRL_SOURCES: readonly CrlSource[] = [
  { issuer: "G2", url: __IAMREAL_TEST_MOICA__ + TEST_CRL_PATHS.G2 },
  { issuer: "G3", url: __IAMREAL_TEST_MOICA__ + TEST_CRL_PATHS.G3 },
];

/** How long the mirror waits for the fake MOICA: short, so that a test of the limit does not take minutes. */
export const CRL_TIMEOUT_MS: number = __IAMREAL_TEST_CRL_TIMEOUT_MS__;
export const CRL_TREE_TIMEOUT_MS: number = __IAMREAL_TEST_CRL_TREE_TIMEOUT_MS__;

/** For how long a round goes on starting files left without a line: the test's choice. */
export const CRL_CATCH_UP_MS: number = __IAMREAL_TEST_CRL_CATCH_UP_MS__;

let testClock: number | undefined;

/** The time the test set, or the real time if it set none. */
export function now(): Date {
  return new Date(testClock ?? Date.now());
}

/** From now on `now()` is this many milliseconds after the epoch. */
export function setTestClock(ms: number): void {
  testClock = ms;
}

/** The certs the test set (`PUT /__test/access-certs`): the team domain's keys, as the test's own. None until then. */
let testAccessCerts: unknown = { keys: [] };
/** Every address the admin asked for the keys at, since the test last looked (`GET /__test/access-certs`). */
const accessCertsAsked: string[] = [];

/** In place of the team domain: the certs the test set, as JSON. */
export function accessCerts(url: string): Promise<Response> {
  accessCertsAsked.push(url);
  return Promise.resolve(new Response(JSON.stringify(testAccessCerts), { headers: { "Content-Type": "application/json" } }));
}

/** From now on the team domain's certs are these. */
export function setTestAccessCerts(certs: unknown): void {
  testAccessCerts = certs;
}

/** The addresses the keys were asked for at since this was last called. */
export function takeAccessCertsAsked(): string[] {
  return accessCertsAsked.splice(0);
}

declare const __IAMREAL_TEST_APPLE__: { origin: string; pin: string };
export const APPLE_ROOT_SHA256 = __IAMREAL_TEST_APPLE__.pin;
export function appleFetch(url: string, init: RequestInit): Promise<Response> {
  if (!__IAMREAL_TEST_APPLE__.origin) throw new Error("No fake Apple server");
  const { hostname, pathname, search } = new URL(url);
  return storeFetch(__IAMREAL_TEST_APPLE__.origin + "/" + hostname + pathname + search, init);
}

declare const __IAMREAL_TEST_PLAY__: string;
export async function playFetch(url: string, init: RequestInit): Promise<Response> {
  if (!__IAMREAL_TEST_PLAY__) throw new Error("No fake Play server");
  const { pathname, search } = new URL(url);
  return storeFetch(__IAMREAL_TEST_PLAY__ + pathname + search, init);
}

async function storeFetch(url: string, init: RequestInit) {
  const response = await fetch(url, init);
  // The local runtime replaces loopback 401s with 500s. Only the test
  // transport restores the fake server's challenge.
  return response.headers.has("X-Test-Store-Unauthorized") ? new Response(response.body, { status: 401 }) : response;
}

export function clearPurchasesFor(env: Env): string | null {
  return (env as Env & { clearPurchasesFor?: string }).clearPurchasesFor ?? null;
}
