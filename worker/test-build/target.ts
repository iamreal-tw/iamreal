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
declare const __IAMREAL_TEST_CRL_CATCH_UP_MS__: number;

export const ISSUERS: readonly IssuerKey[] = __IAMREAL_TEST_ISSUERS__;

/** The fake MOICA's two CRLs (test/harness.ts). */
export const CRL_SOURCES: readonly CrlSource[] = [
  { issuer: "G2", url: __IAMREAL_TEST_MOICA__ + TEST_CRL_PATHS.G2 },
  { issuer: "G3", url: __IAMREAL_TEST_MOICA__ + TEST_CRL_PATHS.G3 },
];

/** How long the mirror waits for the fake MOICA: short, so that a test of the limit does not take minutes. */
export const CRL_TIMEOUT_MS: number = __IAMREAL_TEST_CRL_TIMEOUT_MS__;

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

/** The face each card chose, as the test set it (`PUT /__test/faces/chosen`), by scoped ID. */
const testChosenFaces = new Map<string, string>();

/** In place of the deployed Worker's none: the face the test set for the card. */
export function chosenFace(scopedId: string): Promise<string | null> {
  return Promise.resolve(testChosenFaces.get(scopedId) ?? null);
}

/** From now on the card of `scopedId` chose the face `code`, or with null none. */
export function setTestChosenFace(scopedId: string, code: string | null): void {
  if (code === null) testChosenFaces.delete(scopedId);
  else testChosenFaces.set(scopedId, code);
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
