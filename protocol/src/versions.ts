// The browser's and the operating system's versions of a count or a
// feedback (spec/counts.md, "A version number"; ADR-0032, ADR-0041), from a
// `User-Agent`: the one way both the card proof page (web/src/counts.ts) and
// the feedback page (worker/site/feedback.js, written from this file by
// worker/scripts/site-files.ts) read them. Only the versions are sent; the
// text itself is not.
//
// This file is also a part of a script that is no module: what it imports
// is written into that script beside it (`VERSION`, and families.ts).
import type { Browser } from "./counts.ts";
import { VERSION } from "./counts.ts";
import { browserOf, familiesOf } from "./families.ts";

/** Browsers of Chromium's, whose `User-Agent` holds frozen system versions. */
const CHROMIUM: ReadonlySet<Browser> = new Set(["chrome", "edge", "samsung"]);

/**
 * The browser's and the system's versions, from a `User-Agent`, as far as
 * it holds them (ADR-0032; the `User-Agent` only, and nothing else the
 * browser could be asked):
 *
 * - The browser: its major version, and nothing after it. A browser the
 *   table does not name has none.
 * - The system: only where the `User-Agent` holds the true one: Windows'
 *   NT number (10.0 is Windows 10 or 11), iOS but 18.6, and Android in a
 *   browser that is not Chromium's. Where it holds a frozen value, none is
 *   sent: none is better than a false one.
 *   - Chromium's reduced `User-Agent` writes literal values for macOS
 *     (10_15_7), ChromeOS and Android ("Android 10; K"), "they will not
 *     update even if a user is on an updated operating system"
 *     (https://www.chromium.org/updates/ua-reduction/).
 *   - Firefox caps macOS at 10.15 (https://bugzilla.mozilla.org/show_bug.cgi?id=1679929),
 *     and so does Safari, which "first started freezing the Mac OS string"
 *     in 2017: so no browser's macOS version is sent.
 *   - Safari on iOS 26 "no longer lists the current version of the
 *     operating system", and writes 18_6
 *     (https://webkit.org/blog/17333/webkit-features-in-safari-26-0/): a real
 *     18.6 is not told apart from it.
 *
 * A value not in the form of a version (VERSION) is left out, not shortened.
 */
export function versionsOf(userAgent: string): { browser_version?: string; os_version?: string } {
  const { browser, major } = browserOf(userAgent);
  const { os } = familiesOf(userAgent);
  const out: { browser_version?: string; os_version?: string } = {};
  if (browser !== "other" && major !== undefined && VERSION.test(major)) out.browser_version = major;
  const ios = os === "ios" ? /\bOS (\d+(?:_\d+){0,2}) like Mac OS X/.exec(userAgent)?.[1]?.replaceAll("_", ".") : undefined;
  const system =
    os === "windows"
      ? /\bWindows NT (\d+\.\d+)/.exec(userAgent)?.[1]
      : ios !== undefined
        ? ios === "18.6"
          ? undefined
          : ios
        : os === "android" && !CHROMIUM.has(browser)
          ? /\bAndroid (\d+(?:\.\d+){0,2})/.exec(userAgent)?.[1]
          : undefined;
  if (system !== undefined && VERSION.test(system)) out.os_version = system;
  return out;
}
