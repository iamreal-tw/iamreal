// src/target.ts of the test build (test/build.ts): a clock the test sets,
// and keys of Cloudflare Access the test made (test-build/index.ts). Never in the deployed build (test/config.test.ts).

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
/** Every address the review pages asked for the keys at, since the test last looked (`GET /__test/access-certs`). */
const accessCertsAsked: string[] = [];

/** In place of the request to the team domain: the certs the test set. No host is asked for anything. */
export function accessCerts(url: string): Promise<Response> {
  accessCertsAsked.push(url);
  return Promise.resolve(new Response(JSON.stringify(testAccessCerts), { headers: { "Content-Type": "application/json" } }));
}

/** From now on the team domain's certs are `certs`. */
export function setTestAccessCerts(certs: unknown): void {
  testAccessCerts = certs;
}

/** The addresses asked for the keys at since this was last called. */
export function takeAccessCertsAsked(): string[] {
  return accessCertsAsked.splice(0);
}
