// The connections, the windows and the Content-Security-Policy of the whole run.
// Loaded by ../ui.ts, in its order: what the steps before left (the card's records, the day) is what these start from.

import { check, HALF } from "../tools/run.ts";
import { COMPONENT, PAGE_ORIGIN, worker, component } from "../tools/server.ts";
import { browser, previews, sharedTo, PROFILE_ORIGIN, windowCalls, threadsUrl, windows } from "../tools/browser.ts";
import { unusedWindows } from "./after-the-pin.ts";

{
  const componentOrigin = new URL(COMPONENT).origin;
  // The component's windows: the tabs that loaded its /popupForm. Chrome's own
  // targets (its UI, its built-in extensions' service workers) are not the page's.
  // The preview's tabs are on the platform's site by design (and resolved nothing).
  const popups = new Set(browser.requests.filter((r) => r.url.startsWith(COMPONENT + "/popupForm")).map((r) => r.sessionId));
  const previewSessions = new Set([...browser.sessions.entries()].filter(([, s]) => previews.some((p) => p.targetId === s.targetId)).map(([id]) => id));
  // Nor is the card's page, a visitor's page the tab goes to when a card proof is done, with Threads' own page in its frame.
  const ofCardPage = (r: { documentUrl: string }): boolean => r.documentUrl.startsWith(`${PAGE_ORIGIN}/p/`) || /^https:\/\/www\.threads\.com\/@[a-z0-9._]+\/embed\/$/.test(r.documentUrl);
  // Nor are the tabs 分享到 Threads opened: each asked for Threads' page to post from, and nothing else.
  const shareSessions = new Set(sharedTo.map((r) => r.sessionId));
  const shareRequests = browser.requests.filter((r) => shareSessions.has(r.sessionId) && !/^(about|data):/.test(r.url)); // data: the pictures of Chrome's own page of a site not found
  check(shareRequests.length === sharedTo.length && sharedTo.length === (HALF === "1" ? 2 : 0), `the tabs opened to share asked for Threads' page to post from, once each ${JSON.stringify(shareRequests.map((r) => r.url.slice(0, 60)))}`);
  const ours = browser.requests.filter((r) => ["page", "worker", "iframe"].includes(r.targetType) && !previewSessions.has(r.sessionId) && !shareSessions.has(r.sessionId) && !ofCardPage(r));
  const outside = ours.filter((r) => {
    // Not a connection: about:, and the pictures in Chrome's own page of a frame that did not load (Threads' on the card's page).
    if (r.url.startsWith("about:") || (r.url.startsWith("data:") && r.targetType === "iframe")) return false;
    const origin = new URL(r.url).origin;
    return popups.has(r.sessionId) ? origin !== componentOrigin : origin !== PAGE_ORIGIN;
  });
  const types = [...new Set(ours.map((r) => r.targetType))];
  check(outside.length === 0, `the page and its workers (${types.join(", ")}) connected only to ${PAGE_ORIGIN}; the component's window only to ${componentOrigin}: ${JSON.stringify(outside.slice(0, 5))}`);
  // On its own origin, the page asked for the page itself and its files under /proof/, the API
  // and the CRL mirror, nothing else (the page moved from / to /proof). /favicon.ico is the
  // site's icon, which the page links to (index.html): a file of the site, not of the page's build.
  const own = ours
    .filter((r) => !popups.has(r.sessionId) && !r.url.startsWith("about:") && new URL(r.url).origin === PAGE_ORIGIN)
    .map((r) => new URL(r.url).pathname)
    .filter((p) => p !== "/favicon.ico");
  // The faces' thumbnails too, at the paths the list of faces gives (your island proof).
  const thumbnails = new Set(((await (await worker.fetch("/api/v1/faces")).json()) as { faces: { thumbnail: string }[] }).faces.map((f) => f.thumbnail));
  // And the card's page, asked for again before it is opened (renewPage).
  const elsewhere = own.filter((p) => p !== "/proof" && !/^\/p\/[0-9A-Z]{10}$/.test(p) && !p.startsWith("/proof/") && !p.startsWith("/api/") && !p.startsWith("/crl/") && !thumbnails.has(p));
  check(
    own.includes("/proof") && own.some((p) => p.startsWith("/proof/assets/")) && own.some((p) => p.startsWith("/proof/circuits/")) && own.some((p) => p.startsWith("/proof/crs/")) && own.some((p) => p.startsWith("/proof/bb/")) && elsewhere.length === 0,
    `the page's own requests: /proof and its files under /proof/, the API, the CRLs, the faces' thumbnails and the card's page only ${JSON.stringify([...new Set(elsewhere)].slice(0, 5))}`,
  );
  const previewRequests = browser.requests.filter((r) => previewSessions.has(r.sessionId));
  check(
    previews.length === (HALF === "1" ? 1 : 0) && previewRequests.every((r) => new URL(r.url).origin === PROFILE_ORIGIN),
    `${previews.length === 1 ? "one preview tab" : "no preview tab"}, which asked for nothing but the platform's page: ${JSON.stringify(previewRequests.map((r) => r.url).slice(0, 3))}`,
  );
  check(
    windowCalls.every((c) => c.url === COMPONENT + "/popupForm" || c.url === "about:blank" || (c.url === threadsUrl("alice") && c.features === "noopener,noreferrer")),
    `every window.open of the page: the component's window, the preview, or the tab to share from (${windowCalls.length} calls)`,
  );
  const workers = browser.requests.filter((r) => r.targetType === "worker").length;
  check(workers > 0, `the requests of the workers were seen too (${workers})`);
  const csp = browser.logs.filter((l) => /Content Security Policy/i.test(l.text));
  check(csp.length === 0, `no Content-Security-Policy violation ${JSON.stringify(csp.slice(0, 3))}`);
  // In the second half, six windows had no request: the silent component's, and the five opened for the second
  // signature that the challenge of another day, midnight while the challenge was on its way
  // (#1031), card proofs stopped on step 5, and the challenge turned away as too many people
  // (rate limited, then the proof log overloaded; #32) stopped (each closed unused). The blocked clicks opened none. A PIN the bridge does not send: its
  // window is closed unused (and may not have loaded).
  check(
    popups.size === component.requests.length + (HALF === "2" ? 6 : 0) + unusedWindows && unusedWindows <= 3,
    `one component window per request (${popups.size} windows, ${component.requests.length} requests, ${unusedWindows} closed unused for a PIN not sent)`,
  );
  check(component.requests.every((r) => r.func !== "MakeSignature" || (r.pin ?? "") !== ""), "no signing request without a PIN");
  check(component.requests.every((r) => ["GetUserCert", "MakeSignature"].includes(r.func)), "only GetUserCert and MakeSignature were asked of the component");
  check(
    windows.opened > 0 && windows.opened >= popups.size && windows.openedWhileAnother === 0,
    `each window opened only after the page closed the last one (${windows.opened} windows opened, ${windows.openedWhileAnother} while another was open)`,
  );
  check(windows.badNames.length === 0, `each window a name of its own, iamreal- and 128 random bits (${windows.names.size} names; not so: ${JSON.stringify(windows.badNames.slice(0, 3))})`);
}
