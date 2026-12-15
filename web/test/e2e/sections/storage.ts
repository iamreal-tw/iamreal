// What the browser's storage holds (both halves).

import { DEVICE_ID_KEY } from "../../../src/counts.ts";
import { STORAGE_KEY_PREFIX } from "../../../src/storage.ts";
import { run, check } from "../tools/run.ts";
import { page } from "../tools/browser.ts";
import { open } from "../tools/screen.ts";
import { g3Number } from "../tools/days.ts";
import { tryStep } from "../tools/try-step.ts";

// 6. Storage, connections, policy ---------------------------------------------

run.half = "both";
await tryStep("storage", async () => {
  // On the card proof page, whatever page the half ended on: a visitor's page (the card's) keeps a visit ID in sessionStorage,
  // which the card proof page takes away as it opens (endVisit, ADR-0039).
  await open();
  const st = await page.eval<any>(`(async () => ({
    local: Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).map((k) => [k, localStorage.getItem(k)])),
    session: sessionStorage.length,
    idb: (await indexedDB.databases()).map((d) => d.name),
    caches: await caches.keys(),
    cookies: document.cookie,
  }))()`);
  check(
    /^[0-9a-f]{32}\.\d{4}-\d{2}-\d{2}$/.test(String(st.local[DEVICE_ID_KEY])) && JSON.stringify({ ...st.local, [DEVICE_ID_KEY]: undefined }) === JSON.stringify({ [STORAGE_KEY_PREFIX + "G3"]: String(g3Number) }),
    `localStorage holds only the CRL number (${g3Number}) and the card proof device ID with its date: ${JSON.stringify(st.local)}`,
  );
  check(st.session === 0 && st.idb.length === 0 && st.caches.length === 0 && st.cookies === "", `nothing else stored: ${JSON.stringify(st)}`);
});
