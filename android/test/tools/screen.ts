// The screen of the card proof flow (../card-proof.ts): reading it, waiting for it, finding and pressing what is on it.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Node, sleep } from "../emulator.ts";
import { APP, check, clock, emulator, out } from "./run.ts";
import { pictures } from "./server.ts";

// The screen -----------------------------------------------------------------------

/** Saves what the screen shows, as test-output/screens/<nn>-<name>.png. */
let shots = 0;
export function shot(name: string): void {
  mkdirSync(join(out, "screens"), { recursive: true });
  writeFileSync(join(out, "screens", `${String(++shots).padStart(2, "0")}-${name}.png`), emulator.screenshot());
}

/** What is on the screen now. Read again if the emulator lost the app's window by then, once it is drawn again (Emulator.redrawIfLost): what was read may be a part of the screen. */
export function visible(): Node[] {
  for (let i = 0; i < 5; i++) {
    const nodes = emulator.dump();
    if (!emulator.redrawIfLost(APP)) return nodes;
    console.log("note   the emulator was too busy to draw, and the system gave up the app's window: laid out again, and the app drew it");
  }
  throw new Error("the system gave up the app's window each of the five times the screen was read");
}
export const textsOf = (nodes: Node[]): string[] => nodes.map((n) => n.text).filter((t) => t !== "");

/** Waits until the screen shows `text`, or stops with what it shows. */
export async function waitText(text: string, what: string, ms = 60_000): Promise<Node> {
  const until = clock() + ms;
  let last: Node[] = [];
  while (clock() < until) {
    await pictures;
    last = visible();
    const found = last.find((n) => n.text === text);
    if (found) return found;
    await sleep(300);
  }
  throw new Error(`${what}: the screen never showed "${text}". It shows: ${JSON.stringify(textsOf(last))}`);
}

/** Every text of the step on the screen, from its top to its bottom. The screen is left at the bottom. */
export function wholeScreen(): string[] {
  const seen = new Set<string>();
  for (let i = 0; i < 12; i++) {
    const before = seen.size;
    for (const t of textsOf(visible())) seen.add(t);
    if (i > 0 && seen.size === before) break;
    emulator.scrollDown();
  }
  return [...seen];
}

/** Scrolls the step back to its top. */
export function toTop(): void {
  let before = "";
  let unmoved = 0;
  for (let i = 0; i < 14; i++) {
    const now = JSON.stringify(visible().map((n) => [n.text, n.top]));
    // Twice, as in `find`: a swipe is now and then lost on a busy emulator.
    unmoved = now === before ? unmoved + 1 : 0;
    if (unmoved === 2) break;
    before = now;
    emulator.scrollUp();
  }
}

/** Finds a node, scrolling for it: down to the end of the step, then back up to its top. */
export function find(match: (n: Node) => boolean, what: string): Node {
  let last: Node[] = [];
  for (const scroll of [() => emulator.scrollDown(), () => emulator.scrollUp()]) {
    let before = "";
    let unmoved = 0;
    for (let i = 0; i < 14; i++) {
      last = visible();
      const node = last.find(match);
      // Not one that only peeks over an edge of the screen.
      if (node && node.bottom < emulator.size().height - 80 && node.top > 80) return node;
      const now = JSON.stringify(last.map((n) => [n.text, n.top]));
      // The end of the step: the screen did not move, twice. Once is not enough: a swipe made while a demonstration is being
      // drawn (steps 2 and 6) is now and then lost on a busy emulator.
      unmoved = now === before ? unmoved + 1 : 0;
      if (unmoved === 2) break;
      before = now;
      scroll();
    }
  }
  shot("not-found");
  throw new Error(`${what} is not on the screen. It shows: ${JSON.stringify(textsOf(last))}`);
}

/** Presses the button with this label: the middle of its text. */
export function press(label: string): void {
  emulator.tap(find((n) => n.text === label, `the button ${label}`));
}

/** Presses a button of the bar at the top of the screen (設定, 返回): it does not scroll, and is always within the top of the screen. */
export async function pressBar(label: string): Promise<void> {
  emulator.tap(await waitText(label, `the button ${label} at the top`, 10_000));
}

/** The field a test finds by its name (the app's test tag). */
export const field = (id: string): Node => find((n) => n.id === id, `the field ${id}`);

/** Puts the keyboard on the screen away, if it is up: it covers the lower part of the step, where a swipe would scroll. */
export function hideKeyboard(): void {
  if (/mInputShown=true/.test(emulator.shell("dumpsys input_method"))) emulator.shell("input keyevent KEYCODE_BACK");
}

/** Checks that each sentence is on the screen, word for word. */
export function shows(screen: string[], where: string, sentences: string[]): void {
  for (const s of sentences) check(screen.includes(s), `${where} says "${s.length > 60 ? `${s.slice(0, 60)}…` : s}"`);
}

/** Waits until the screen has a node that `match`es, or stops with what it shows. */
export async function waitNode(match: (n: Node) => boolean, what: string, ms = 20_000): Promise<Node> {
  const until = clock() + ms;
  let last: Node[] = [];
  while (clock() < until) {
    await pictures;
    last = visible();
    const found = last.find(match);
    if (found) return found;
    await sleep(300);
  }
  throw new Error(`${what} never came. The screen shows: ${JSON.stringify(textsOf(last))}`);
}
