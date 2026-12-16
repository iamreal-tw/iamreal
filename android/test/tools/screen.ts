// The screen of the card proof flow (../card-proof.ts): reading it, waiting for it, finding and pressing what is on it.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Node, sleep } from "../emulator.ts";
import { APP, check, clock, emulator, out } from "./run.ts";
import { pictures } from "./server.ts";

// The screen -----------------------------------------------------------------------

/** Saves what the screen shows, as test-output/screens/<nn>-<name>.png. */
let shots = 0;
export async function shot(name: string): Promise<void> {
  mkdirSync(join(out, "screens"), { recursive: true });
  writeFileSync(join(out, "screens", `${String(++shots).padStart(2, "0")}-${name}.png`), await emulator.screenshot());
}

/** What is on the screen now. Read again if the emulator lost the app's window by then, once it is drawn again (Emulator.redrawIfLost): what was read may be a part of the screen. */
export async function visible(): Promise<Node[]> {
  for (let i = 0; i < 5; i++) {
    const nodes = await emulator.dump();
    if (!await emulator.redrawIfLost(APP)) return nodes;
    console.log("note   the emulator was too busy to draw, and the system gave up the app's window: laid out again, and the app drew it");
  }
  throw new Error("the system gave up the app's window each of the five times the screen was read");
}
export const textsOf = (nodes: Node[]): string[] => nodes.map((n) => n.text).filter((t) => t !== "");

/** Waits until the screen shows `text`, or stops with what it shows. */
export async function waitText(text: string, what: string, ms = 60_000): Promise<Node> {
  const nodes = await waitScreen(text, what, ms);
  return nodes.find((n) => n.text === text)!;
}

/** Returns the same screen that satisfied `match`. */
export async function waitScreen(match: string | ((nodes: Node[]) => boolean), what: string, ms = 60_000): Promise<Node[]> {
  const until = clock() + ms;
  let last: Node[] = [];
  while (clock() < until) {
    await pictures;
    last = await visible();
    if (typeof match === "string" ? last.some((n) => n.text === match) : match(last)) return last;
    await sleep(300);
  }
  const expected = typeof match === "string" ? ` never showed "${match}"` : " did not match";
  throw new Error(`${what}: the screen${expected}. It shows: ${JSON.stringify(textsOf(last))}`);
}

/** Every text of the step on the screen, from its top to its bottom. The screen is left at the bottom. */
export async function wholeScreen(): Promise<string[]> {
  const seen = new Set<string>();
  for (let i = 0; i < 12; i++) {
    const before = seen.size;
    for (const t of textsOf(await visible())) seen.add(t);
    if (i > 0 && seen.size === before) break;
    await emulator.scrollDown();
  }
  return [...seen];
}

/** Scrolls the step back to its top. */
export async function toTop(): Promise<void> {
  let before = "";
  let unmoved = 0;
  for (let i = 0; i < 14; i++) {
    const now = JSON.stringify((await visible()).map((n) => [n.text, n.top]));
    // Twice, as in `find`: a swipe is now and then lost on a busy emulator.
    unmoved = now === before ? unmoved + 1 : 0;
    if (unmoved === 2) break;
    before = now;
    await emulator.scrollUp();
  }
}

/** Looks in the current snapshot first if supplied, then scrolls down to the end and back up to the top. */
export async function find(match: (n: Node) => boolean, what: string, snapshot?: Node[]): Promise<Node> {
  let last: Node[] = [];
  for (const scroll of [() => emulator.scrollDown(), () => emulator.scrollUp()]) {
    let before = "";
    let unmoved = 0;
    for (let i = 0; i < 14; i++) {
      last = snapshot ?? await visible();
      snapshot = undefined;
      const node = last.find(match);
      // Not one that only peeks over an edge of the screen.
      if (node && node.bottom < (await emulator.size()).height - 80 && node.top > 80) return node;
      const now = JSON.stringify(last.map((n) => [n.text, n.top]));
      // The end of the step: the screen did not move, twice. Once is not enough: a swipe made while a demonstration is being
      // drawn (steps 2 and 6) is now and then lost on a busy emulator.
      unmoved = now === before ? unmoved + 1 : 0;
      if (unmoved === 2) break;
      before = now;
      await scroll();
    }
  }
  await shot("not-found");
  throw new Error(`${what} is not on the screen. It shows: ${JSON.stringify(textsOf(last))}`);
}

/** Presses the button with this label: the middle of its text. */
export async function press(label: string, snapshot?: Node[]): Promise<void> {
  await emulator.tap(await find((n) => n.text === label, `the button ${label}`, snapshot));
}

/** Presses a button of the bar at the top of the screen (設定, 返回): it does not scroll, and is always within the top of the screen. */
export async function pressBar(label: string): Promise<void> {
  await emulator.tap(await waitText(label, `the button ${label} at the top`, 10_000));
}

/** The field a test finds by its name (the app's test tag). */
export const field = (id: string): Promise<Node> => find((n) => n.id === id, `the field ${id}`);

/** Puts the keyboard on the screen away, if it is up: it covers the lower part of the step, where a swipe would scroll. */
export async function hideKeyboard(): Promise<void> {
  if (/mInputShown=true/.test(await emulator.shell("dumpsys input_method"))) await emulator.shell("input keyevent KEYCODE_BACK");
}

/** Checks that each sentence is on the screen, word for word. */
export async function shows(screen: string[], where: string, sentences: string[]): Promise<void> {
  for (const s of sentences) await check(screen.includes(s), `${where} says "${s.length > 60 ? `${s.slice(0, 60)}…` : s}"`);
}

/** Waits until the screen has a node that `match`es, or stops with what it shows. */
export async function waitNode(match: (n: Node) => boolean, what: string, ms = 20_000): Promise<Node> {
  const nodes = await waitScreen((nodes) => nodes.some(match), what, ms);
  return nodes.find(match)!;
}
