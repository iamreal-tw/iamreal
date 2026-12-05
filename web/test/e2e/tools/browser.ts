// The browser and the page; the windows, the previews and the shares the page opens.

import { presentationOf } from "../../../src/platforms.ts";
import { Browser } from "../cdp.ts";
import { out, THREADS } from "./run.ts";

// 4. The screens -------------------------------------------------------------

// No host name resolves but the test's own: a tab the page opens on another site (the preview) connects nowhere.
export const browser = await Browser.launch({ dir: out, args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"] });
export const page = await browser.newPage();
await page.send("Page.enable");
export const threadsUrl = presentationOf(THREADS)!.profileUrl!;

// The windows the page opens (the component's). Each has a name of its own
// (src/card/hipki.ts), so none is reused by name: the last one must be
// closed before the next one opens. A script the test adds to every load of
// the page wraps window.open and reports, through a DevTools binding, each
// window's name and how many earlier windows were still open at that moment.
// Every call is recorded too, with its arguments: the preview's (noopener)
// gives the page no window, so it is not counted among the component's.
export const windows = { opened: 0, names: new Set<string>(), badNames: [] as string[], openedWhileAnother: 0 };
export const windowCalls: { url: string; name: string; features: string; opened: boolean }[] = [];
await page.send("Runtime.enable");
await page.send("Runtime.addBinding", { name: "__iamrealWindowOpened" });
await page.send("Page.addScriptToEvaluateOnNewDocument", {
  source: `(() => {
    const open = window.open.bind(window);
    const opened = [];
    window.open = function (url, name, features) {
      const othersOpen = opened.filter((w) => !w.closed).length;
      const w = open(url, name, features);
      // The tab 分享到 Threads opens is the cardholder's to close: not one of the component's windows.
      if (w && url !== "about:blank") opened.push(w);
      window.__iamrealWindowOpened(JSON.stringify({ url: String(url), name: String(name), features: String(features), opened: !!w, othersOpen }));
      return w;
    };
  })()`,
});
browser.on((m, p, s) => {
  if (m !== "Runtime.bindingCalled" || s !== page.sessionId || p.name !== "__iamrealWindowOpened") return;
  const r = JSON.parse(p.payload) as { url: string; name: string; features: string; opened: boolean; othersOpen: number };
  windowCalls.push({ url: r.url, name: r.name, features: r.features, opened: r.opened });
  if (!r.opened || r.url === "about:blank") return;
  windows.opened++;
  if (windows.names.has(r.name) || !/^iamreal-[0-9a-f]{32}$/.test(r.name)) windows.badNames.push(r.name);
  windows.names.add(r.name);
  if (r.othersOpen > 0) {
    windows.openedWhileAnother++;
    console.log(`   (a window opened while ${r.othersOpen} other(s) still open)`);
  }
});
// Tabs this page opened that cannot reach it (noopener): the preview's. The
// component's windows can (they post their reply to this page).
export const previews: { targetId: string; canAccessOpener?: boolean }[] = [];
export const PROFILE_ORIGIN = new URL(threadsUrl("x")).origin;
browser.on((m, p) => {
  if (m === "Target.targetCreated" && p.targetInfo.type === "page" && p.targetInfo.openerId === page.targetId && p.targetInfo.canAccessOpener === false) {
    previews.push({ targetId: p.targetInfo.targetId, canAccessOpener: p.targetInfo.canAccessOpener });
  }
});
/** The pages the tabs 分享到 Threads opened went to, once the server had the face on the screen: the address, and the Referer sent with it. */
export const sharedTo: { url: string; referer: string; sessionId: string }[] = [];
browser.on((m, p, s) => {
  if (m === "Network.requestWillBeSent" && s && p.request.url.startsWith("https://www.threads.com/intent/")) sharedTo.push({ url: p.request.url, referer: p.request.headers.Referer ?? p.request.headers.referer ?? "", sessionId: s });
});
