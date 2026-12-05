// A CRL older than the one this browser used.
// Loaded by ../ui.ts, in its order: what the steps before left (the card's records, the day) is what these start from.

import { STORAGE_KEY_PREFIX } from "../../../src/storage.ts";
import { run } from "../tools/run.ts";
import { C } from "../tools/copy.ts";
import { main } from "../tools/cards.ts";
import { page } from "../tools/browser.ts";
import { g3Number } from "../tools/days.ts";
import { tryStep } from "../tools/try-step.ts";
import { stopsBeforePin } from "../tools/proof.ts";

run.half = "2";
// Last, because it leaves a higher CRL number behind.
await tryStep("before the PIN: a CRL older than the one this browser used", () =>
  stopsBeforePin("a CRL older than the one this browser used", main.spec(), C.stops.crl_rollback, "crl", {
    setup: async () => {
      await page.eval(`localStorage.setItem(${JSON.stringify(STORAGE_KEY_PREFIX + "G3")}, "${g3Number + 1}")`);
      return async () => undefined;
    },
  }),
);
