// Takes the screens indexed by design/screens/README.md:
//
//   pnpm screens                  every one of them
//   pnpm screens web              the website's: pages, card-proof, studio and maintainer
//   pnpm screens pages ios        only those groups (GROUPS in screen-list.ts)
//
//   --out <dir>    where to write them; without it design/screens/, where
//                  git ignores them (design/screens/.gitignore)
//   --last-run     card-proof, studio and ios: the screens the tests that
//                  take them left in test-output/, without running the tests
//                  again (CI, right after running them)
//
// The tables are the inventory: a group is done when it wrote every file
// the table has for it, and the command fails otherwise. What a group runs:
//
//   pages        a production proof log of made-up card proofs in the test
//                Worker (worker/test/harness.ts), each page opened in headless
//                Chrome; nothing is asked of Threads or any other site
//   card-proof   pnpm test:ui (circuit artifacts and local tools, web/docs/run-and-test.md)
//   studio       test/worker-studio.ts
//   maintainer   worker/test/maintainer-page-browser.ts
//   ios          ios/Tests/ScreensTests.swift in a simulator (a Mac, and ios/build-core.sh simulator first;
//                IAMREAL_IOS_DESTINATION for another simulator than iPhone 17)
//   android      android/test/flow.ts on an emulator (a Mac, android/README.md)
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { TestWorker } from "../../worker/test/harness.ts";
import type { Page } from "./e2e/cdp.ts";
import { GROUPS, SCREENS_DIR, WEB_GROUPS, checkScreens, expectedScreens, type Group } from "./screen-list.ts";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const repo = join(web, "..");

/** The file of design/screens/ a screen of pnpm test:ui (test/e2e/tools/screenshots.ts, `screenshot`) is. */
export const CARD_PROOF: Readonly<Record<string, string>> = {
  "card-proof-web-1-before-desktop.png": "single-1-before",
  "card-proof-web-1-busy-desktop.png": "busy-1-before",
  "card-proof-web-2-read-desktop.png": "single-2-read",
  "card-proof-web-2-download-desktop.png": "single-2-download",
  "card-proof-web-2-read-revoked-desktop.png": "stop-2-revoked",
  "card-proof-web-3-pin-desktop.png": "single-3-pin",
  "card-proof-web-3-busy-desktop.png": "busy-3-pin",
  "card-proof-web-4-accounts-first-desktop.png": "single-4-accounts",
  "card-proof-web-4-accounts-existing-desktop.png": "single-4-accounts-existing",
  "card-proof-web-4-accounts-switch-desktop.png": "single-4-accounts-switch",
  "card-proof-web-5-confirm-new-desktop.png": "single-5-confirm",
  "card-proof-web-5-confirm-refresh-desktop.png": "single-5-confirm-refresh",
  "card-proof-web-5-confirm-switch-desktop.png": "single-5-confirm-switch",
  "card-proof-web-5-confirm-withdraw-desktop.png": "single-5-confirm-withdraw",
  "card-proof-web-5-progress-desktop.png": "single-switch-5-progress",
  "card-proof-web-5-submit-desktop.png": "single-switch-5-submit",
  "card-proof-web-5-busy-desktop.png": "busy-5-challenge",
  "card-proof-web-6-your-card-desktop.png": "single-6-your-card",
  "card-proof-web-6-your-card-picked-desktop.png": "single-refresh-6-your-card",
  "card-proof-web-6-faces-desktop.png": "first-6-faces",
  "card-proof-web-6-withdrawn-mismatch-desktop.png": "withdraw-mismatch-6-withdrawn",
  "card-proof-web-7-hang-desktop.png": "single-7-hang",
};

/** A page of the website: the file's name without its width, the path, and what is done before it is opened or taken. */
interface Shot {
  readonly name: string;
  readonly path: string;
  readonly widths?: readonly WidthKind[];
  readonly seriesWidths?: boolean;
  readonly faceState?: "listed" | "unlisted";
  /** The demonstration of /hang: as the page opens, at its last frame, or not there because its player is not loaded. */
  readonly demo?: "first-frame" | "last-frame" | "no-player";
}
/** The short ID of the example of design/copy/, and the one the README gives for a page that is not found. */
const ALICE = "7K2Q9FM4XD";
const MISSING = "7K2Q9FM4XE";
const PROOF = `/p/${ALICE}`;
const FACE = "/faces/black-bear";
const RELATED_FACE = { code: "sika-deer", name: "台灣梅花鹿" };
const PHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

/** What the proof logs are made with: the Worker, and the tools of its tests, loaded only when the pages are taken. */
interface Tools {
  readonly worker: TestWorker;
  /** A production proof log with these card proofs (date, card, accounts), read on `today`. */
  readonly log: (today: string, cardProofs: readonly (readonly [date: string, card: string, ...accounts: string[]])[]) => Promise<void>;
  /** A card whose scoped ID starts so; a new one each time. */
  readonly card: (start?: string) => string;
  readonly facePicture: () => Promise<Uint8Array>;
  readonly lightFacePicture: () => Promise<Uint8Array>;
  /** Lists the faces the home page and /why name, with the tests' own pictures. */
  readonly exampleFaces: () => Promise<void>;
}

const TODAY = "2026-11-18";
/** The 128 cards of the example: `@alice` last, her card proof 12 days before TODAY. Returns her card. */
async function example({ log, card }: Tools): Promise<string> {
  const alice = card(ALICE);
  const others = Array.from({ length: 127 }, (_, i) => ["2026-11-01", card(), `threads:a${String(i).padStart(3, "0")}`] as const);
  await log(TODAY, [...others, ["2026-11-06", alice, "threads:alice"]]);
  return alice;
}

/** The pages, by the proof log they are taken with. */
const WORLDS: readonly { readonly make: (tools: Tools) => Promise<unknown>; readonly shots: readonly Shot[] }[] = [
  {
    make: example,
    shots: [
      { name: "proof", path: PROOF },
      { name: "account", path: "/threads/@alice" },
      { name: "hang-proof-start", path: `/hang/${ALICE}`, demo: "first-frame" },
      { name: "hang-proof", path: `/hang/${ALICE}`, demo: "last-frame" },
      { name: "hang-proof-still", path: `/hang/${ALICE}`, demo: "no-player" },
      { name: "hang-start", path: "/hang", demo: "first-frame" },
      { name: "hang", path: "/hang", demo: "last-frame" },
      { name: "hang-still", path: "/hang", demo: "no-player" },
      { name: "proof-log", path: "/proof-log" },
      { name: "verify", path: "/verify" },
      { name: "check", path: "/check" },
      { name: "faq", path: "/faq" },
      { name: "faq-question", path: "/faq#threads-knows" },
      { name: "faq-shutdown", path: "/faq#shutdown" },
      { name: "privacy", path: "/privacy" },
      { name: "prepare", path: "/prepare" },
      { name: "developers", path: "/developers" },
      { name: "how", path: "/how" },
    ],
  },
  {
    make: async (tools) => {
      const { worker, facePicture, lightFacePicture } = tools;
      const alice = await example(tools);
      const category = await worker.faces.setCategory("animals", "動物", 1, []);
      if (category !== "done") throw new Error(`the face's category was not made: ${JSON.stringify(category)}`);
      const series = await worker.faces.makeSeries("official", "動物");
      if (!series.made) throw new Error(`the series was not made: ${JSON.stringify(series)}`);
      const face = { code: "black-bear", name: "台灣黑熊", credit: "島民證明提供", creditUrl: "https://example.com/bear", ink: "light", shade: true, licence: "repository", designer: "official", series: series.series.code };
      const listing = await worker.faces.list(face, ["animals"], await facePicture());
      if (!listing.listed) throw new Error(`the face was not listed: ${JSON.stringify(listing)}`);
      const related = await worker.faces.list({ ...face, ...RELATED_FACE, creditUrl: "", ink: "dark", shade: "none" }, ["animals"], await lightFacePicture());
      if (!related.listed) throw new Error(`the related face was not listed: ${JSON.stringify(related)}`);
      await worker.faces.choose(alice, face.code);
    },
    shots: [{ name: "proof-face", path: PROOF }, { name: "face-listed", path: FACE, faceState: "listed" }],
  },
  {
    make: async ({ worker }) => {
      const unlisted = await worker.faces.unlist("black-bear");
      if (unlisted !== "done") throw new Error(`the face was not unlisted: ${JSON.stringify(unlisted)}`);
    },
    shots: [{ name: "face-unlisted", path: FACE, faceState: "unlisted", widths: ["phone"] }],
  },
  {
    make: ({ log, card }) => {
      const alice = card(ALICE);
      return log("2026-11-29", [["2026-03-02", alice, "threads:bob"], ["2026-08-01", alice, "threads:alice"]]);
    },
    shots: [{ name: "proof-over", path: PROOF }],
  },
  {
    make: ({ log, card }) => {
      const alice = card(ALICE);
      return log(TODAY, [["2026-11-01", alice, "threads:alice"], ["2026-11-15", alice]]);
    },
    shots: [{ name: "proof-withdrawn", path: PROOF }],
  },
  {
    make: ({ log, card }) => {
      const withdrawn = card(`${ALICE}3B`);
      return log(TODAY, [["2026-11-01", withdrawn, "threads:bob"], ["2026-11-06", card(`${ALICE}3A`), "threads:alice"], ["2026-11-15", withdrawn]]);
    },
    shots: [{ name: "proof-many", path: PROOF }],
  },
  {
    make: ({ log, card }) => log(TODAY, [["2026-11-06", card(), "threads:bob"]]),
    shots: [
      { name: "proof-missing", path: `/p/${MISSING}` },
      { name: "account-none", path: "/threads/@alice" },
    ],
  },
  {
    // After the others: the default face is on every card that has chosen none.
    make: async (tools) => {
      await example(tools);
      await tools.exampleFaces();
    },
    shots: [
      { name: "home", path: "/" },
      { name: "why", path: "/why" },
    ],
  },
  {
    make: async ({ worker, facePicture, lightFacePicture }) => {
      for (const [i, name] of ["夏夜", "晨光", "午後"].entries()) {
        const result = await worker.faces.listForStudio({
          id: String(i + 1).repeat(32), name, code: "series-" + i, threads: "alice", designer: "ds-7k2q9fm4",
          series: i === 2 ? null : { name: "春日" }, categories: ["animals"], ink: i === 1 ? "dark" : "light",
          shade: i === 2 ? "deep" : "none", picture: await (i === 1 ? lightFacePicture() : facePicture()),
        });
        if (result.came !== "listed") throw new Error("could not list the example series: " + JSON.stringify(result));
      }
    },
    shots: [
      { name: "series-designer", path: "/designers/ds-7k2q9fm4", seriesWidths: true },
      { name: "series-related", path: "/faces/series-0", seriesWidths: true },
    ],
  },
  { make: ({ worker }) => worker.overloadProofLog(true), shots: [{ name: "busy", path: PROOF }] },
];

const WIDTHS = [["desktop", 1280], ["phone", 390]] as const;
type WidthKind = (typeof WIDTHS)[number][0];

function shotsAtWidths(shot: Shot): { file: string; width: number; kind: WidthKind }[] {
  if (shot.seriesWidths) return [1024, 1440, 1920].map(width => ({ file: `${shot.name}-${width}.png`, width, kind: "desktop" }));
  return WIDTHS.filter(([kind]) => shot.widths?.includes(kind) ?? true)
    .map(([kind, width]) => ({ file: `${shot.name}-${kind}.png`, width, kind }));
}

/** The files the page group takes, at the widths requested for each page. */
export const PAGE_FILES: readonly string[] = WORLDS.flatMap((w) => w.shots.flatMap((shot) => shotsAtWidths(shot).map((s) => s.file)));

/** Opens the page at `url` and returns it whole, `width` wide, as a PNG. */
async function take(page: Page, url: string, width: number, shot: Shot, kind: WidthKind): Promise<Buffer> {
  const { demo, faceState } = shot;
  await page.send("Network.setBlockedURLs", { urls: demo === "no-player" ? ["*/demo.js*"] : [] });
  await page.send("Network.setUserAgentOverride", { userAgent: faceState !== undefined && kind === "phone" ? PHONE_UA : "" });
  await page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
  // From a blank page: an address that differs from the last only in its `#` would not be loaded again.
  await page.goto("about:blank");
  await page.goto(url);
  // The embedded profile of Threads: an empty frame. The browser resolves no name but this computer's, so nothing was asked of Threads.
  await page.eval(`document.querySelectorAll("iframe").forEach((f) => { f.src = "about:blank"; })`);
  if (demo === "first-frame" || demo === "last-frame") await page.waitFor(`document.querySelector("[data-demo]").dataset.playing`, "the player to show the demonstration", 10_000);
  if (demo === "last-frame") {
    await page.click("[data-demo-start]");
    await page.waitFor(`document.querySelector("[data-demo]").dataset.playing === "true"`, "the demonstration to start", 10_000);
    await page.click("[data-demo-button]");
    await page.waitFor(`document.querySelector("[data-demo]").dataset.playing === "false"`, "the demonstration to stop at its last frame", 10_000);
    await page.eval(`document.activeElement?.blur()`);
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
    await page.eval(`window.scrollTo(0, 0)`);
  }
  // Pictures below the window are loaded only when they come near it.
  await page.eval(`document.fonts.ready.then(() => Promise.all([...document.images].map((i) => { i.loading = "eager"; return i.decode(); }))).then(() => true)`);
  if (shot.seriesWidths) {
    const selector = shot.name === "series-designer" ? ".designer-works h2" : ".face-related a[href='/faces/series-1'] span";
    const expected = shot.name === "series-designer" ? "春日" : "晨光";
    if (await page.text(selector) !== expected) throw new Error("unexpected series grouping on " + shot.name);
  }
  if (faceState !== undefined) {
    await page.waitFor(`(() => {
      const name = document.querySelector('.face-related a[href="/faces/${RELATED_FACE.code}"] span');
      const action = document.querySelector(${JSON.stringify(faceState === "unlisted" ? ".face-status" : kind === "phone" ? ".face-stores" : ".face-use a")});
      return name?.checkVisibility() && name.innerText === ${JSON.stringify(RELATED_FACE.name)} && action?.checkVisibility();
    })()`, "the related face name and the action or status to be visible", 5_000);
  }
  const pngStart256 = performance.timeOrigin + performance.now();
  await new Promise((r) => setTimeout(r, 400));
  const { cssContentSize } = await page.send("Page.getLayoutMetrics");
  const { data } = await page.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: Math.ceil(cssContentSize.height), scale: 1 } });
  console.log("SCREEN_MS", "wait-capture", shot.name, pngStart256, performance.timeOrigin + performance.now());
  return Buffer.from(data, "base64");
}

async function pages(out: string): Promise<void> {
  const { startWorker } = await import("../../worker/test/harness.ts");
  const { cardStarting, pagesWorld, r } = await import("../../worker/test/pages.ts");
  const { darkPicture, lightPicture, listExampleFaces } = await import("../../worker/test/face-pictures.ts");
  const { Browser } = await import("./e2e/cdp.ts");
  const dir = mkdtempSync(join(tmpdir(), "iamreal-screens-"));
  const worker = await startWorker();
  let browser: InstanceType<typeof Browser> | undefined;
  try {
    await worker.setVerifier("stand-in");
    browser = await Browser.launch({ dir, args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost", "--hide-scrollbars"] });
    const page = await browser.newPage();
    // The same address is another page with the next proof log.
    await page.send("Network.setCacheDisabled", { cacheDisabled: true });
    const tools: Tools = {
      worker,
      log: (today, cardProofs) => pagesWorld(worker, today, cardProofs.map((c) => r(...c)), { kind: "production" }),
      card: (start = "") => cardStarting(start),
      facePicture: darkPicture,
      lightFacePicture: lightPicture,
      exampleFaces: () => listExampleFaces(worker),
    };
    for (const world of WORLDS) {
      await world.make(tools);
      for (const shot of world.shots) {
        for (const { file, width, kind } of shotsAtWidths(shot)) {
          const pngStart288 = performance.timeOrigin + performance.now();
          writeFileSync(join(out, file), await take(page, new URL(shot.path, worker.url).href, width, shot, kind));
          console.log("SCREEN_MS", "take", file, pngStart288, performance.timeOrigin + performance.now());
        }
      }
    }
  } finally {
    await browser?.close();
    await worker.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Runs a command in `cwd`, its output on this one's; throws if it fails. */
function run(cwd: string, command: string, args: readonly string[], env: Readonly<Record<string, string>> = {}): void {
  const { status, error } = spawnSync(command, args, { cwd, stdio: "inherit", env: { ...process.env, ...env } });
  if (error !== undefined) throw error;
  if (status !== 0) throw new Error(`${command} ${args.join(" ")}: exit ${status}`);
}
const node = (cwd: string, args: readonly string[], env?: Readonly<Record<string, string>>): void => run(cwd, process.execPath, ["--experimental-strip-types", ...args], env);

/** Copies the group's files from where a test left them. `from` gives a file's name there. */
function copy(group: Group, dir: string, out: string, from: (file: string) => string = (file) => file): void {
  for (const file of expectedScreens(group)) copyFileSync(join(dir, from(file)), join(out, file));
}

const TAKE: Readonly<Record<Group, (out: string, lastRun: boolean) => void | Promise<void>>> = {
  pages,
  "card-proof": (out, lastRun) => {
    if (!lastRun) node(web, ["test/e2e/ui.ts"]);
    copy("card-proof", join(web, "test-output", "ui"), out, (file) => {
      const taken = CARD_PROOF[file];
      if (taken === undefined) throw new Error(`${file} is in design/screens/README.md and not in CARD_PROOF`);
      // Each half of the test leaves its own (test/e2e/ui.ts): a screen is in one of them.
      const of = ["1", "2"].map((half) => join(half, "screens", `${taken}.png`)).filter((f) => existsSync(join(web, "test-output", "ui", f)));
      if (of.length !== 1) throw new Error(`${taken}.png is in ${of.length} of the two halves of pnpm test:ui, not in one`);
      return of[0]!;
    });
  },
  studio: (out, lastRun) => {
    if (!lastRun) node(web, ["test/worker-studio.ts"]);
    copy("studio", join(web, "test-output", "worker-studio", "screens"), out);
  },
  maintainer: (out) => node(join(repo, "worker"), ["test/maintainer-page-browser.ts", join(out, "maintainer-page-desktop.png")]),
  ios: (out, lastRun) => {
    const destination = process.env.IAMREAL_IOS_DESTINATION ?? "platform=iOS Simulator,name=iPhone 17";
    const taken = join(web, "test-output", "app", "screens-ios");
    // What an earlier run left is not what this one takes.
    if (!lastRun) rmSync(taken, { recursive: true, force: true });
    if (!lastRun) run(join(repo, "ios"), "xcodebuild", ["-project", "IamrealApp.xcodeproj", "-scheme", "IamrealApp", "-destination", destination, "-derivedDataPath", "build", "-only-testing:IamrealAppTests/ScreensTests", "test"]);
    copy("ios", taken, out);
  },
  android: (out) => {
    const dir = mkdtempSync(join(tmpdir(), "iamreal-screens-android-"));
    try {
      node(web, ["../android/test/flow.ts"], { IAMREAL_DESIGN_SCREENS: dir });
      copy("android", dir, out);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
};

/** What the command's arguments ask for. Throws, saying how to call it, for anything else. */
export function readArgs(args: readonly string[]): { readonly groups: readonly Group[]; readonly out: string; readonly lastRun: boolean } {
  const groups = new Set<Group>();
  let out = SCREENS_DIR;
  let lastRun = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--last-run") lastRun = true;
    else if (arg === "--out" && args[i + 1] !== undefined) out = resolve(args[++i]!);
    else if (arg === "web") for (const g of WEB_GROUPS) groups.add(g);
    else if ((GROUPS as readonly string[]).includes(arg)) groups.add(arg as Group);
    else throw new Error(`pnpm screens [web|${GROUPS.join("|")}]… [--out <dir>] [--last-run]: not ${JSON.stringify(arg)}`);
  }
  return { groups: groups.size === 0 ? GROUPS : GROUPS.filter((g) => groups.has(g)), out, lastRun };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { groups, out, lastRun } = readArgs(process.argv.slice(2));
  mkdirSync(out, { recursive: true });
  for (const group of groups) {
    const files = expectedScreens(group);
    // What an earlier run left is not what this one took.
    for (const file of files) rmSync(join(out, file), { force: true });
    const pngStart372 = performance.timeOrigin + performance.now();
    await TAKE[group](out, lastRun);
    console.log("SCREEN_MS", "group", group, pngStart372, performance.timeOrigin + performance.now());
    const pngStart373 = performance.timeOrigin + performance.now();
    checkScreens(group, out);
    console.log("SCREEN_MS", "check", group, pngStart373, performance.timeOrigin + performance.now());
    console.log(`${group}: ${files.length} screens in ${out}`);
  }
  process.exit(0);
}
