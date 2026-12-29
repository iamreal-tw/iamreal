// What the browser tests say of a page whose process died, and of a Chrome that is gone (#2126): at once and by name,
// where they used to wait out every limit and blame the steps that followed.
import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { Browser, Page } from "./e2e/cdp.ts";

mock.method(console, "error", () => {});

/** A Chrome with two pages, which answers every command but those in `silent`. */
function chrome(...silent: string[]) {
  const browser = new Browser();
  const ws = {
    readyState: WebSocket.OPEN as number,
    onmessage: undefined as ((event: { data: string }) => void) | undefined,
    onclose: undefined as (() => void) | undefined,
    send(text: string) {
      const { id, method, params } = JSON.parse(text);
      if (!silent.includes(method)) queueMicrotask(() => ws.onmessage!({ data: JSON.stringify({ id, result: { result: { value: params?.expression === "false" ? 0 : 1 } } }) }));
    },
  };
  browser.listen(ws as unknown as WebSocket);
  const emit = (method: string, params: object, sessionId?: string) => ws.onmessage!({ data: JSON.stringify({ method, params, sessionId }) });
  for (const name of ["tab", "other"]) {
    emit("Target.attachedToTarget", { sessionId: name, targetInfo: { type: "page", url: "http://localhost/proof?x=1", targetId: `${name}-target` } });
  }
  const crash = (name: string) => emit("Target.targetCrashed", { targetId: `${name}-target`, status: "crashed", errorCode: 132 });
  return { browser, ws, crash, page: new Page(browser, "tab", "tab-target") };
}

test("a crash of the page ends the command and the navigation that wait for it", { timeout: 5000 }, async () => {
  const { page, crash, browser } = chrome("Runtime.evaluate");
  const command = assert.rejects(page.eval("1"), /the page's process crashed \(crashed, 132\).*Runtime\.evaluate/);
  crash("tab");
  await command;

  // The navigation was answered; the load it leads to never comes.
  const loading = chrome();
  const navigation = assert.rejects(loading.page.goto("http://localhost/"), /the page's process crashed.*Page\.loadEventFired/);
  setTimeout(() => loading.crash("tab"), 20);
  await navigation;

  // While the page is asked why it did not answer.
  const asked = chrome("Runtime.evaluate");
  const silent = assert.rejects(asked.page.eval("1", 10), /the page's process crashed/);
  setTimeout(() => asked.crash("tab"), 100);
  await silent;
  assert.deepEqual(browser.crashes, ["page /proof: crashed, 132"]);
});

test("a page that crashed gets no command until it goes somewhere", { timeout: 5000 }, async () => {
  const { page, crash } = chrome();
  const waiting = assert.rejects(page.waitFor("false", "never"), /the page's process crashed/);
  // Between two looks of waitFor, where no command waits.
  setTimeout(() => crash("tab"), 50);
  await waiting;
  await assert.rejects(page.eval("1"), /the page's process crashed/);
  await page.send("Page.navigate");
  assert.equal(await page.eval("1"), 1);
});

test("a crash of another page is kept, and does not end this page's commands", async () => {
  const { page, crash, browser } = chrome();
  const value = page.eval("1");
  crash("other");
  assert.equal(await value, 1);
  assert.equal(browser.crashes.length, 1);
});

test("a page that does not answer is told from a Chrome that does not", { timeout: 10_000 }, async () => {
  await assert.rejects(chrome("Runtime.evaluate").page.eval("1", 10), /the page does not answer, Chrome does/);
  await assert.rejects(chrome("Runtime.evaluate", "Browser.getVersion").page.eval("1", 10), /neither the page nor Chrome answers/);
});

test("no command waits for a Chrome that is gone", { timeout: 5000 }, async () => {
  const { page, ws } = chrome("Runtime.evaluate");
  const command = assert.rejects(page.eval("1"), /Chrome is gone.*Runtime\.evaluate/);
  ws.readyState = WebSocket.CLOSED;
  ws.onclose!();
  await command;
  await assert.rejects(page.eval("1"), /Chrome is gone.*Runtime\.evaluate/);
});
