// The emulator, as the test drives it: `adb` to one emulator, named by its
// serial, and the screen read with `uiautomator dump`, the way
// web/test/e2e/cdp.ts reads a page. Nothing here is linked into the app,
// and nothing is ever sent to a device that is not an emulator.
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { crc32, deflate } from "node:zlib";

const runFile = promisify(execFile);
const compress = promisify(deflate);

export interface Node {
  text: string;
  id: string;
  /** What a screen reader reads for the node (content-desc), when the app gives it one. */
  description: string;
  clickable: boolean;
  enabled: boolean;
  /** Whether it has the input focus. */
  focused: boolean;
  /** Whether a screen reader says it is selected: Compose tells it as `selected` of a tab, and as `checked` of anything else. */
  selected: boolean;
  /** The middle of the node on the screen, in pixels. */
  x: number;
  y: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** The screen's pixels: each one's red, green and blue. */
export interface Pixels {
  width: number;
  height: number;
  at(x: number, y: number): [number, number, number];
}

const unescape = (s: string): string => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

export class Emulator {
  readonly serial: string;
  readonly #adb: string;
  #height = 0;
  #width = 0;
  /** The last line of the log by which the system gave up the surface of the app's window ([redrawIfLost]). */
  #lastLostLine = "";
  /** How often the system gave up the app's window, and it was laid out again ([redrawIfLost]). */
  lostWindows = 0;
  /** How long having it drawn again took in all, in milliseconds. */
  redrawMs = 0;

  constructor(adb: string, serial: string) {
    // Only an emulator: a phone on a cable is never given a command.
    if (!/^emulator-\d+$/.test(serial)) throw new Error(`${serial} is not an emulator`);
    this.#adb = adb;
    this.serial = serial;
  }

  /**
   * The emulator ANDROID_SERIAL (adb's own variable) or IAMREAL_EMULATOR names, which must be one that is running;
   * named by neither, the one emulator that is running. Two tests at once each name their own.
   */
  static find(adb: string): Emulator {
    const { ANDROID_SERIAL: serial, IAMREAL_EMULATOR: emulator } = process.env;
    if (serial !== undefined && emulator !== undefined && serial !== emulator) throw new Error(`ANDROID_SERIAL is ${serial} and IAMREAL_EMULATOR is ${emulator}: name one emulator`);
    const named = serial ?? emulator;
    const running = execFileSync(adb, ["devices"], { encoding: "utf8" }).split("\n").map((l) => l.split("\t")).filter(([serial, state]) => /^emulator-\d+$/.test(serial ?? "") && state === "device").map(([serial]) => serial!);
    if (named !== undefined) {
      if (!running.includes(named)) throw new Error(`${named} is not an emulator that is running (adb devices: ${running.join(", ") || "none"})`);
      return new Emulator(adb, named);
    }
    if (running.length !== 1) throw new Error(`${running.length} emulators are running: start one (android/README.md), or name one with ANDROID_SERIAL`);
    return new Emulator(adb, running[0]!);
  }

  // The test server runs in this process. Let it handle requests while adb waits on the emulator.
  async adb(...args: string[]): Promise<string> {
    const { stdout } = await runFile(this.#adb, ["-s", this.serial, ...args], { encoding: "utf8", maxBuffer: 64 << 20 });
    return stdout;
  }

  shell(command: string): Promise<string> {
    return this.adb("shell", command);
  }

  /** The size of the screen in pixels. */
  async size(): Promise<{ width: number; height: number }> {
    if (this.#height === 0) {
      const m = /(\d+)x(\d+)\s*$/.exec((await this.shell("wm size")).trim());
      if (!m) throw new Error("no screen size");
      this.#width = Number(m[1]);
      this.#height = Number(m[2]);
    }
    return { width: this.#width, height: this.#height };
  }

  /**
   * Has the window of `app` drawn again if the system gave its surface up, and says whether it did (#898).
   *
   * The emulator draws on the computer it runs on. When that is too busy, a frame of the app's waits for a buffer until it times out
   * ("dequeueBuffer failed, error = -110"), and Android 10 takes the surface for dead at the next frame ("reserveNext failed";
   * CanvasContext::prepareTree, libs/hwui/renderthread/CanvasContext.cpp) and draws nothing more of that window until it is laid out
   * anew (ViewRootImpl.draw). The app runs on, but Compose lays out what is new as it draws: `uiautomator dump` then has neither what
   * was there nor what came in its place, however long it is waited for. Only those two lines of the log, one after the other and of the
   * app's own process, are acted on: a screen that stays empty without them is the app's, and fails the test.
   *
   * The screen one pixel lower and back lays the window out. The app takes the change itself (configChanges in AndroidManifest.xml):
   * its activity is neither made again nor paused, so a tap it waits for goes on. Afterwards the app must have drawn ([#drawn]), or
   * this throws.
   */
  async redrawIfLost(app: string): Promise<boolean> {
    let line = await this.#readLostLine(app);
    // Not in front: looked at again once it is. By then it may have a surface again; it is laid out, and counted, all the same.
    if (line === "" || line === this.#lastLostLine || !(await this.#drawState(app)).resumed) return false;
    const from = Date.now();
    // Again if the new surface is lost as well, while the computer is still as busy.
    for (let i = 0; i < 5 && line !== this.#lastLostLine; i++) {
      this.#lastLostLine = line;
      this.lostWindows++;
      const before = await this.#layOut(app);
      for (let n = 0; n < 20 && line === this.#lastLostLine; n++) {
        const drawn = await this.#drawn(app, before);
        // Read after the frames: a surface lost while they were counted is not one the app is drawn on.
        line = await this.#readLostLine(app);
        if (drawn && line === this.#lastLostLine) {
          this.redrawMs += Date.now() - from;
          return true;
        }
        await this.shell("sleep 0.5");
      }
    }
    throw new Error(`the system gave up the window of ${app}, and it was not drawn again after it was laid out anew: ${line}`);
  }

  /**
   * The words of the first screen `app` drew since it was started, as the test's build writes them to the log
   * (app/src/fake/, FirstScreen.kt): however long reading the screen takes here. Empty if there are none after `ms`.
   */
  async firstScreen(app: string, ms = 60_000): Promise<string[]> {
    for (const until = Date.now() + ms; Date.now() < until; await sleep(100)) {
      const line = (await this.shell(`p=$(pidof ${app}) && logcat -d -v raw --pid=$p -s iamreal.first:I | grep '^\\['; true`)).trim();
      if (line !== "") return JSON.parse(line.split("\n")[0]!) as string[];
    }
    return [];
  }

  /** The last line of the log by which the system gave up the surface of `app` after a frame had waited too long for a buffer, "" if there is none. Not one that timed out itself (-110): the system keeps that surface. */
  async #readLostLine(app: string): Promise<string> {
    const log = (await this.shell(`p=$(pidof ${app}) && logcat -d -v threadtime --pid=$p -s OpenGLRenderer:W | grep -E 'dequeueBuffer failed|reserveNext failed'; true`)).split("\n").map((l) => l.trim());
    return log.findLast((l, i) => /reserveNext failed, error = (?!-110 )/.test(l) && /dequeueBuffer failed, error = -110;/.test(log[i - 1] ?? "")) ?? "";
  }

  /** Lays every window out anew: the screen one pixel lower for a second, then as it was. Returns how many frames `app` had before it was as it was. */
  async #layOut(app: string): Promise<number> {
    const sizes = await this.shell("wm size");
    const set = /Override size: (\d+)x(\d+)/.exec(sizes);
    const now = set ?? /Physical size: (\d+)x(\d+)/.exec(sizes);
    if (!now) throw new Error("no screen size");
    await this.shell(`wm size ${now[1]}x${Number(now[2]) - 1}; sleep 1`);
    const frames = await this.#frames(app);
    await this.shell(`wm size ${set ? `${set[1]}x${set[2]}` : "reset"}; sleep 1`);
    return frames;
  }

  /** Whether the app is in front, and whether it has something to draw that no frame is coming for: what a window without a surface is left with. */
  async #drawState(app: string): Promise<{ resumed: boolean; stuck: boolean }> {
    const dump = await this.shell(`dumpsys activity ${app}`);
    // The view's flags end in I (invalidated) and D (dirty): View.toString.
    const invalidated = /AndroidComposeView\{\S+ \S+ \S*I\S? /.test(dump);
    return { resumed: /mResumed=true/.test(dump), stuck: invalidated && /mTraversalScheduled=false/.test(dump) };
  }

  /** How many frames of `app` the system has drawn. */
  async #frames(app: string): Promise<number> {
    return Number(/Total frames rendered: (\d+)/.exec(await this.shell(`dumpsys gfxinfo ${app}`))?.[1] ?? "0");
  }

  /** Whether what is on the screen is the app as it is now: it was drawn since it had `before` frames, and nothing is left to draw. */
  async #drawn(app: string, before: number): Promise<boolean> {
    return await this.#frames(app) > before && !(await this.#drawState(app)).stuck;
  }

  /** Every node on the screen that has a text, a name or a description (the system's choice of files names its files so). */
  async dump(): Promise<Node[]> {
    let xml = "";
    for (let i = 0; i < 10 && !xml.includes("<hierarchy"); i++) {
      // A window that is only coming up has nothing to read for a moment.
      if (i > 0) await sleep(1_000);
      try {
        xml = await this.adb("exec-out", "uiautomator", "dump", "/dev/tty");
      } catch {
        xml = "";
      }
    }
    if (!xml.includes("<hierarchy")) throw new Error("the screen could not be read");
    const nodes: Node[] = [];
    for (const m of xml.matchAll(/<node ([^>]*?)\/?>/g)) {
      const attr = (name: string): string => unescape(new RegExp(`(?:^| )${name}="([^"]*)"`).exec(m[1]!)?.[1] ?? "");
      const b = /\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/.exec(attr("bounds"));
      if (!b) continue;
      const [left, top, right, bottom] = b.slice(1).map(Number) as [number, number, number, number];
      const text = attr("text");
      const id = attr("resource-id");
      const description = attr("content-desc");
      if (text === "" && id === "" && description === "") continue;
      nodes.push({ text, id, description, clickable: attr("clickable") === "true", enabled: attr("enabled") === "true", focused: attr("focused") === "true", selected: attr("selected") === "true" || attr("checked") === "true", x: (left + right) >> 1, y: (top + bottom) >> 1, top, bottom, left, right });
    }
    return nodes;
  }

  /** The screen as a PNG. */
  screenshot(): Promise<Buffer> {
    return this.#capture("-p");
  }

  async #capture(...args: string[]): Promise<Buffer> {
    const { stdout } = await runFile(this.#adb, ["-s", this.serial, "exec-out", "screencap", ...args], { encoding: "buffer", maxBuffer: 64 << 20 });
    return stdout;
  }

  /**
   * The screen as a PNG of 24-bit colour with no alpha, which is what Google Play takes for a screenshot (`screencap -p` writes RGBA).
   * Made from screencap's raw pixels: its header (width, height and pixel format, then on Android 11 and later the colour space)
   * and the pixels, four bytes each, of which the fourth is dropped. Each row is written unfiltered.
   */
  async screenshotRgb(): Promise<Buffer> {
    const { raw, width, height, header } = await this.#screencap();
    const rows = Buffer.alloc(height * (1 + width * 3));
    for (let y = 0; y < height; y++) {
      let to = y * (1 + width * 3) + 1;
      for (let from = header + y * width * 4, end = from + width * 4; from < end; from += 4) {
        rows[to++] = raw[from]!;
        rows[to++] = raw[from + 1]!;
        rows[to++] = raw[from + 2]!;
      }
    }
    const chunk = (type: string, data: Buffer): Buffer => {
      const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
      const length = Buffer.alloc(4);
      length.writeUInt32BE(data.length);
      const crc = Buffer.alloc(4);
      crc.writeUInt32BE(crc32(body));
      return Buffer.concat([length, body, crc]);
    };
    // Width, height, 8 bits a sample, colour type 2 (RGB), the one compression, the one filter method, no interlace.
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr.set([8, 2, 0, 0, 0], 8);
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", await compress(rows)), chunk("IEND", Buffer.alloc(0))]);
  }

  /** The screen's pixels, as they are now. */
  async pixels(): Promise<Pixels> {
    const { raw, width, height, header } = await this.#screencap();
    return {
      width,
      height,
      at(x: number, y: number): [number, number, number] {
        const from = header + (y * width + x) * 4;
        return [raw[from]!, raw[from + 1]!, raw[from + 2]!];
      },
    };
  }

  /** screencap's raw pixels: its header (width, height and pixel format, then on Android 11 and later the colour space), then four bytes a pixel. */
  async #screencap(): Promise<{ raw: Buffer; width: number; height: number; header: number }> {
    const raw = await this.#capture();
    const [width, height, format] = [raw.readUInt32LE(0), raw.readUInt32LE(4), raw.readUInt32LE(8)];
    // RGBA_8888 or RGBX_8888, Android's PixelFormat 1 and 2.
    if (format !== 1 && format !== 2) throw new Error(`screencap's pixels are of format ${format}, not RGBA_8888 or RGBX_8888`);
    const header = raw.length - width * height * 4;
    if (header !== 12 && header !== 16) throw new Error(`screencap gave ${raw.length} bytes for ${width}x${height}`);
    return { raw, width, height, header };
  }

  /** A long press: held for most of a second. */
  async longPress(node: { x: number; y: number }): Promise<void> {
    await this.shell(`input swipe ${node.x} ${node.y} ${node.x} ${node.y} 800`);
  }

  async tap(node: { x: number; y: number }): Promise<void> {
    await this.shell(`input tap ${node.x} ${node.y}`);
  }

  /** Starts the accessibility listener before tapping and returns the captured events, one per line. */
  tapListening(node: { x: number; y: number }): Promise<string> {
    const events = "/data/local/tmp/iamreal-events.txt";
    return this.shell(`(timeout 8 uiautomator events > ${events} 2>/dev/null & sleep 4; input tap ${node.x} ${node.y}; wait); cat ${events}; rm ${events}`);
  }

  /** Moves what is on the screen up by about a third of it. */
  async scrollDown(): Promise<void> {
    const { width, height } = await this.size();
    await this.shell(`input swipe ${width >> 1} ${Math.round(height * 0.7)} ${width >> 1} ${Math.round(height * 0.3)} 300`);
  }

  /** Moves what is on the screen down by about a third of it. */
  async scrollUp(): Promise<void> {
    const { width, height } = await this.size();
    await this.shell(`input swipe ${width >> 1} ${Math.round(height * 0.3)} ${width >> 1} ${Math.round(height * 0.7)} 300`);
  }

  /** Moves what is on the screen up by `pixels`, and no further: slow enough that it does not go on by itself. */
  async scrollBy(pixels: number): Promise<void> {
    const { width, height } = await this.size();
    const from = Math.round(height * 0.8);
    await this.shell(`input swipe ${width >> 1} ${from} ${width >> 1} ${from - Math.round(pixels)} 2000`);
  }

  /** Types into the field that has the focus. Letters, digits, `.` and `_` only. */
  async type(text: string): Promise<void> {
    if (!/^[A-Za-z0-9._@]+$/.test(text)) throw new Error("not typed: only letters, digits, ., _ and @");
    await this.shell(`input text ${text}`);
  }

  /** Deletes `n` characters before the end of the field that has the focus. */
  async erase(n: number): Promise<void> {
    if (n > 0) await this.shell(`input keyevent 123 ${Array(n).fill("67").join(" ")}`);
  }
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
