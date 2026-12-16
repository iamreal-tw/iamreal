// The admin's style sheets and scripts (#1860), each at an address that names
// its version: `?v=` and a hash of its bytes. A page asks for the version the
// Worker that wrote it has, the browser keeps that one (headers.ts,
// ADMIN_ASSET_CACHE), and a switch between pages asks for none of them again.
// Another version, or none, is 400: a deploy changes the address of what it
// changes. The content security policy matches a script's path, not its query.
import accountAssets from "./account-assets.ts";
import arrangementAssets from "./arrangement-assets.ts";
import faceAssets from "./face-assets.ts";
import feedbackAssets from "./feedback-assets.ts";
import { ADMIN_CSS } from "./style.ts";
import { ADMIN_UTILITIES } from "./utilities.ts";

const CSS = "text/css; charset=utf-8";
const JS = "text/javascript; charset=utf-8";

const ASSETS = {
  "/admin/admin.css": { type: CSS, body: ADMIN_CSS + ADMIN_UTILITIES },
  "/admin/accounts/app.js": { type: JS, body: accountAssets.script },
  "/admin/accounts/app.css": { type: CSS, body: accountAssets.css },
  "/admin/feedback/app.js": { type: JS, body: feedbackAssets.script },
  "/admin/feedback/app.css": { type: CSS, body: feedbackAssets.css },
  "/admin/faces/app.js": { type: JS, body: faceAssets.script },
  "/admin/faces/app.css": { type: CSS, body: faceAssets.css },
  "/admin/face-settings/app.js": { type: JS, body: arrangementAssets.script },
  "/admin/face-settings/app.css": { type: CSS, body: arrangementAssets.css },
} as const satisfies Record<string, { readonly type: string; readonly body: string }>;

/** The path of one of the admin's style sheets or scripts. */
export type AssetPath = keyof typeof ASSETS;

/** Every one of them, by path. */
export const ASSET_PATHS = Object.keys(ASSETS) as readonly AssetPath[];

/**
 * cyrb53, a 53-bit hash of a string's UTF-16 code units: no secret, only a
 * name for a version, and written in the page synchronously.
 */
function hash53(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}

/** Each version, worked out when first asked for. */
const versions = new Map<AssetPath, string>();
const versionOf = (path: AssetPath): string => {
  let version = versions.get(path);
  if (version === undefined) versions.set(path, (version = hash53(ASSETS[path].body)));
  return version;
};

/** The address a page writes for `path`: with the version this Worker serves. */
export const assetAddress = (path: AssetPath): string => `${path}?v=${versionOf(path)}`;

/** What `path` answers to the query `search`: its type and bytes, or null unless `search` names its version and nothing else. */
export function assetFor(path: AssetPath, search: string): { readonly type: string; readonly body: string } | null {
  return search === `?v=${versionOf(path)}` ? ASSETS[path] : null;
}
