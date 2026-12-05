// The clocks checked, the report written, everything closed.
// Loaded by ../ui.ts, in its order: what the steps before left (the card's records, the day) is what these start from.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { RUN_HOURS, taiwanDate } from "../clock.ts";
import { check, out, results, failures, HALF } from "../tools/run.ts";
import { MACHINE_START, testNow, firstDay } from "../tools/cards.ts";
import { component, worker, site } from "../tools/server.ts";
import { browser } from "../tools/browser.ts";
import { shown } from "../tools/try-step.ts";

// The clocks that run (the page's, the Worker's) kept the date the test counted from: the run took less than RUN_HOURS from noon in Taiwan (clock.ts).
check(Date.now() - MACHINE_START < RUN_HOURS * 3_600_000 && taiwanDate(testNow()) === firstDay, `the run took ${Math.round((Date.now() - MACHINE_START) / 60_000)} minutes, less than ${RUN_HOURS} hours: the test's clock is still on ${firstDay} (${taiwanDate(testNow())})`);

writeFileSync(join(out, "ui-report.json"), JSON.stringify({ results, shown, component: component.requests.map((r) => ({ func: r.func, tbs: r.tbs })) }, null, 2));
await browser.close();
await component.stop();
writeFileSync(join(out, "worker.log"), worker.logLines().join("\n"));
await site.close();
console.log(failures ? `\nhalf ${HALF}: ${failures} check(s) failed` : `\nhalf ${HALF}: all checks passed`);
process.exit(failures ? 1 : 0);
