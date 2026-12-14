// Steps 1 to 3: the list of the reading, the card read, the PIN, and that nothing of them stays on the page.

import { PIN, check } from "./run.ts";
import { C } from "./copy.ts";
import type { TestCard } from "./cards.ts";
import { component } from "./server.ts";
import { page } from "./browser.ts";
import { withoutReport } from "./screen.ts";

interface Item {
  item: string;
  state: string;
  st: string;
  why: string;
  label: string;
}
export const items = (list: "read" | "progress") =>
  page.eval<Item[]>(
    `[...document.querySelectorAll('[data-list="${list}"] [data-item]')].map((li) => ({ item: li.dataset.item, state: li.dataset.state, st: li.querySelector(".st").innerText, label: li.querySelector(".label").innerText, why: li.querySelector("[data-why]")?.innerText ?? "" }))`,
  );
export const READ_KEYS = ["component", "reader", "certificate", "check", "download", "crl"];
/** Step 2's list is on the screen: not before 讀取卡片 is pressed; after, through a stop and another try (#738). */
export const readListShown = () => page.eval<boolean>(`(() => { const l = document.querySelector('[data-list="read"]'); return !!l && l.checkVisibility(); })()`);

/** Records each state of step 2's list as it changes, in the page. */
export async function watchList(): Promise<void> {
  await page.eval(`(() => {
    window.__lists = [];
    if (window.__listObserver) window.__listObserver.disconnect();
    window.__listObserver = new MutationObserver(() => {
      const l = document.querySelector('[data-list="read"]');
      if (!l) return;
      const s = [...l.querySelectorAll('[data-item]')].map((li) => li.dataset.state || "-").join(",");
      if (window.__lists.at(-1) !== s) window.__lists.push(s);
    });
    window.__listObserver.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-state"] });
  })()`);
}

/**
 * Step 2: presses 讀取卡片 (or 再讀一次卡片), and resolves when every item is
 * done (下一步 appears), or with the reason under the item where it stopped,
 * or the message of a blocked window.
 */
export async function readCard(label = C.read.read_card): Promise<{ done: boolean; item: string; why: string; message: string }> {
  await watchList();
  await page.clickButton(label);
  const r = await page.waitFor<{ done: boolean; item: string; why: string; message: string }>(
    `(() => {
      const m = document.querySelector('[data-message]')?.innerText;
      if (m) return { done: false, item: "", why: "", message: m };
      const halt = document.querySelector('[data-list="read"] [data-state="halt"]');
      if (halt) return { done: false, item: halt.dataset.item, why: halt.querySelector('[data-why]')?.innerText ?? "", message: "" };
      const next = [...document.querySelectorAll('main button')].find((b) => b.textContent === ${JSON.stringify(C.common.next)});
      if (next && !next.disabled && document.querySelector('[data-step="read"]')) return { done: true, item: "", why: "", message: "" };
      return null;
    })()`,
    "step 2's list to end",
    30_000,
  );
  return { ...r, why: withoutReport(r.why), message: withoutReport(r.message) };
}

/** The states step 2's list went through, each "state,state,…" ("-" for none). */
export const listsSeen = () => page.eval<string[]>(`window.__lists ?? []`);

/** Reading the card is sequential. The last two checks can run independently. */
export function listInOrder(seen: string[]): boolean {
  return seen.every((s) => {
    const [component, reader, certificate, check, download, crl] = s.split(",");
    const st = [component, reader, certificate, check];
    let i = 0;
    while (i < st.length && st[i] === "done") i++;
    if (i === st.length) return true;
    if (i < st.length && st[i] === "now") i++;
    while (i < st.length && st[i] === "-") i++;
    return i === st.length && download === "-" && crl === "-";
  });
}

export async function confirmPin(pin: string): Promise<void> {
  await page.type("#pin", pin);
  await page.clickButton(C.pin.confirm_card);
}

/**
 * In the page, an expression for every string React keeps for the screens (src/ui/react.tsx): the props, the state
 * and the queued updates of each component in its tree, in both of React's copies of it (each fiber and its
 * alternate), and what its root was drawn with. Not the DOM nodes it holds, which are looked at on their own.
 */
const REACT_STRINGS = `(() => {
  const app = document.getElementById("app");
  const key = app && Object.keys(app).find((k) => k.startsWith("__reactContainer$"));
  if (!key) return [];
  const out = [];
  const seen = new Set();
  const LINKS = new Set(["return", "child", "sibling", "alternate", "stateNode", "_owner", "deletions"]);
  const collect = (v, depth) => {
    if (typeof v === "string") return void out.push(v);
    if (v === null || typeof v !== "object" || depth > 12 || seen.has(v) || v instanceof Node) return;
    seen.add(v);
    for (const k of Object.keys(v)) if (!LINKS.has(k)) collect(v[k], depth + 1);
  };
  const fibers = [];
  const walked = new Set();
  // Each fiber and its other copy, and the fibers a parent still holds after they were taken off the screen (deletions).
  const walk = (f) => {
    for (; f && !walked.has(f); f = f.sibling) {
      walked.add(f);
      fibers.push(f);
      if (f.alternate) walk(f.alternate);
      for (const d of f.deletions ?? []) walk(d);
      walk(f.child);
    }
  };
  const fiberRoot = app[key].stateNode;
  walk(fiberRoot.current);
  for (const f of fibers) {
    for (const k of ["memoizedProps", "pendingProps", "memoizedState", "updateQueue"]) collect(f[k], 0);
    // A field React still holds, on the page or not: its value, and what React notes it holds.
    if (f.stateNode instanceof HTMLInputElement) out.push(f.stateNode.value, f.stateNode._valueTracker?.getValue() ?? "");
  }
  return out;
})()`;

/** Every string React keeps for the screens (REACT_STRINGS). */
export const reactKept = () => page.eval<string[]>(REACT_STRINGS);

/**
 * Which of `values` the page keeps anywhere: a field (and what React notes a field holds, its value tracker), the HTML,
 * the URL, storage, a global, React's tree.
 */
export async function foundOnPage(values: string[]): Promise<string[]> {
  return page.eval<string[]>(`(() => {
    const values = ${JSON.stringify(values)};
    const inputs = [...document.querySelectorAll('input')];
    const fields = inputs.map((f) => f.value).join("\\n");
    const trackers = inputs.map((f) => f._valueTracker?.getValue() ?? "").join("\\n");
    let kept = [document.documentElement.outerHTML, document.body.innerText, location.href, fields, trackers, ...${REACT_STRINGS}];
    for (const s of [localStorage, sessionStorage]) for (let i = 0; i < s.length; i++) kept.push(s.key(i) + s.getItem(s.key(i)));
    for (const k of Object.keys(window)) { try { kept.push(String(window[k])); } catch {} }
    return values.filter((v) => kept.some((t) => t.includes(v)));
  })()`);
}

/**
 * Step 3's field is empty, and so is what React notes it holds (its value tracker, which React gives every field it
 * draws): after 確認卡片, the PIN is in neither.
 */
export async function pinFieldEmpty(): Promise<boolean> {
  return page.eval<boolean>(`(() => { const f = document.querySelector('#pin'); return !!f && f.value === "" && f._valueTracker !== undefined && f._valueTracker.getValue() === ""; })()`);
}

/** Nothing of the PIN anywhere the page keeps things. */
export async function pinGone(): Promise<boolean> {
  return (await page.eval<boolean>(`(() => { const f = document.querySelector('#pin'); return !f || f.value === ""; })()`)) && (await foundOnPage([PIN])).length === 0;
}

const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");

/**
 * After a card proof was left (cancel, the wait ran out, back to the
 * beginning, step 3's back): its PIN, the name, the certificates and the
 * card's signatures are nowhere on the page.
 */
export async function lastCardProofGone(label: string, card: TestCard): Promise<void> {
  const spec = card.spec();
  const values: Record<string, string> = { PIN: PIN, name: "測試用戶" };
  for (const [i, c] of spec.certificates.entries()) values[`certificate ${i}`] = b64(c);
  for (const [i, s] of component.signatures.slice(-2).entries()) values[`signature ${i}`] = s;
  const found = await foundOnPage(Object.values(values));
  const names = Object.entries(values).filter(([, v]) => found.includes(v)).map(([k]) => k);
  check(names.length === 0 && (await pinGone()), `${label}: the PIN, the name, the certificates and the signatures are nowhere on the page${names.length ? ` (found: ${names.join(", ")})` : ""}`);
}
