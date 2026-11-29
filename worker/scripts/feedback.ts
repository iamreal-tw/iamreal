// The maintainer's look at the feedback (ADR-0041; README.md, "回饋"): run
// on the maintainer's computer, with the token and the key file of the
// connection log's query (scripts/connection-log.ts; README.md, "查連線紀錄"),
// which reads the same bucket. It takes the UTC days of a range and prints
// every feedback of those days, one JSON line each, oldest first: the key,
// then what the object holds (src/feedback.ts, `feedbackFile`).
//
//   node --experimental-strip-types scripts/feedback.ts --from 2026-11-29 --to 2026-11-29
//
// Until the maintainers' admin pages exist (ADR-0041, 管理後台), this is how
// a feedback is read. What it prints is someone's text and email: keep it
// off anything public, as the connection log's lines.
import { fileURLToPath } from "node:url";
import { type Store, daysOf, keysIn, r2Store } from "./connection-log.ts";

/** The prefix of src/feedback.ts (FEEDBACK_PREFIX), written again: that file needs the Workers runtime's types. test/feedback-query.test.ts reads it there. */
export const FEEDBACK_PREFIX = "feedback/";

/** Every feedback of the days from `from` to `to` (UTC, YYYY-MM-DD), oldest first, each with its key. Only the objects directly under a day's prefix: anything under them (a screenshot, later) is not a feedback. */
export async function feedbackOf(store: Store, from: string, to: string): Promise<{ key: string; feedback: unknown }[]> {
  const found: { key: string; feedback: unknown }[] = [];
  for (const day of daysOf(from, to)) {
    const prefix = `${FEEDBACK_PREFIX}${day}/`;
    for (const key of (await store.keys(prefix)).filter((k) => !k.slice(prefix.length).includes("/")).sort()) {
      const text = await store.text(key);
      if (text === null) continue; // removed by the lifecycle rule since it was listed
      let feedback: unknown;
      try {
        feedback = JSON.parse(text);
      } catch {
        throw new Error(`${key} is not a feedback`);
      }
      found.push({ key, feedback });
    }
  }
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    const value = (name: string): string => {
      const i = args.indexOf(name);
      if (i < 0 || args[i + 1] === undefined) throw new Error("--from and --to are needed: the UTC dates of the range");
      return args[i + 1]!;
    };
    const found = await feedbackOf(r2Store(keysIn()), value("--from"), value("--to"));
    for (const f of found) console.log(JSON.stringify(f));
    console.error(`${found.length} feedback`);
  } catch (e) {
    console.error(e instanceof Error ? e.message : "the query failed");
    process.exit(1);
  }
}
