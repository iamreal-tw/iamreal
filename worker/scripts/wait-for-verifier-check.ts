// `node --experimental-strip-types scripts/wait-for-verifier-check.ts test|production VERSION`:
// after a deploy, waits until the deployed version has checked the verifier
// in the Worker (src/verifier-check.ts), and fails if it did not pass within
// `LIMIT_MS`. It reads one file of the public data and needs no token.
import { pathToFileURL } from "node:url";
import { VERIFIER_CHECK_KEY, type VerifierCheck } from "../src/verifier-check-file.ts";

const DATA = { test: "https://test-data.iamreal.tw", production: "https://data.iamreal.tw" } as const;
/** The schedule runs every minute, a check that did not pass runs again in the next one, and an object may run the version before for five minutes. */
const LIMIT_MS = 8 * 60_000;
const BETWEEN_MS = 10_000;

/** What the file says about `version`: "passed", or what to tell the maintainer. */
export function readCheck(file: unknown, version: string): string {
  const check = file as Partial<VerifierCheck> | null;
  if (typeof check !== "object" || check === null || typeof check.version !== "string") return "there is no check";
  if (check.version !== version) return `the last check is another version's, ${check.version}`;
  return check.passed === true ? "passed" : `the verifier did not pass: ${JSON.stringify(check.proofs)}`;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [site, version, ...extra] = process.argv.slice(2);
  if ((site !== "test" && site !== "production") || !version || !/^[0-9a-f-]{36}$/.test(version) || extra.length > 0) throw new Error("usage: wait-for-verifier-check.ts test|production VERSION");
  const url = `${DATA[site]}/${VERIFIER_CHECK_KEY}`;
  const until = Date.now() + LIMIT_MS;
  for (;;) {
    const said = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000) })
      .then(async (res) => res.status === 200 ? readCheck(await res.json(), version) : `HTTP ${res.status}`)
      .catch((e: unknown) => e instanceof Error ? e.name : "unknown");
    if (said === "passed") {
      console.log(`${url}: version ${version} verified the valid proof of each issuer and rejected the changed one.`);
      break;
    }
    if (Date.now() + BETWEEN_MS > until) throw new Error(`${url}: ${said}`);
    await new Promise((resolve) => setTimeout(resolve, BETWEEN_MS));
  }
}
