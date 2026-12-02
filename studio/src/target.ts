// What the studio trusts that the test build replaces: the clock, and the
// way to the keys of Cloudflare Access. This file
// is the deployed build's: the rest of src/ imports it as `#target`
// (package.json, "imports"). The test build puts test-build/target.ts in its
// place (test/build.ts); test/config.test.ts checks that the deployed build
// holds nothing of that one.

/** The time. */
export function now(): Date {
  return new Date();
}

/**
 * Asks the Access team domain for the keys its JWTs are signed with
 * (src/review/access.ts): `url` is `<team_domain>/cdn-cgi/access/certs`. The
 * one request the studio makes of any host. The test build answers with
 * keys a test made instead (test-build/target.ts).
 */
export function accessCerts(url: string): Promise<Response> {
  return fetch(url, { headers: { Accept: "application/json" } });
}
