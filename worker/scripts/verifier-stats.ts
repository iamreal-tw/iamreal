// Read only completed verifier days from a maintainer's private R2 bucket.
import { fileURLToPath } from "node:url";
import { parseDay } from "iamreal-protocol/date.ts";
import { emptyVerifierDay, VERIFIER_STATS_PREFIX, type VerifierDay } from "../src/verifier-stats-data.ts";
import { keysIn, r2Store, type Store } from "./connection-log.ts";
import { SITES } from "./maintainer-page.ts";

const COLUMNS = Object.keys(emptyVerifierDay()) as (keyof ReturnType<typeof emptyVerifierDay>)[];

export async function verifierCsv(store: Store, from: string, to: string): Promise<string> {
  if (parseDay(from) === null || parseDay(to) === null || from > to) {
    throw new Error("Expected an inclusive date range FROM TO as YYYY-MM-DD (Taiwan dates)");
  }
  const lines = [["date", ...COLUMNS].join(",")];
  for (const key of (await store.keys(VERIFIER_STATS_PREFIX)).sort()) {
    if (!key.startsWith(VERIFIER_STATS_PREFIX)) continue;
    const date = /^([0-9]{4}-[0-9]{2}-[0-9]{2})\.json$/.exec(key.slice(VERIFIER_STATS_PREFIX.length))?.[1];
    if (date === undefined || date < from || date > to || parseDay(date) === null) continue;
    const text = await store.text(key);
    if (text === null) throw new Error(`Missing verifier totals for ${date}`);
    const row = JSON.parse(text) as Partial<VerifierDay> & { date?: string };
    const values = COLUMNS.map((column) => row?.[column]);
    if (row?.date !== date || values.some((value) => typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)) {
      throw new Error(`Invalid verifier totals for ${date}`);
    }
    lines.push([date, ...values].join(","));
  }
  return `${lines.join("\n")}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const [, , bucket, from, to, ...extra] = process.argv;
    if (!bucket || !/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(bucket) || !from || !to || extra.length !== 0) {
      throw new Error("Usage: node --experimental-strip-types scripts/verifier-stats.ts BUCKET FROM TO");
    }
    const site = Object.values(SITES).find((s) => s.bucket === bucket);
    if (site === undefined) throw new Error(`BUCKET is ${Object.values(SITES).map((s) => s.bucket).join(" or ")}`);
    process.stdout.write(await verifierCsv(r2Store(keysIn(site.keyFile), bucket), from, to));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Could not read verifier totals");
    process.exitCode = 1;
  }
}
