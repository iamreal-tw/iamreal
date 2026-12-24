// Writes src/store-badges.ts again: the two stores' official download badges
// of design/store-badges/, which the app domain sends (src/app-domain.ts) for
// its page for a phone without the app, and the site (src/visitor.ts) for the
// page of a card face. Of design/, worker/ may import only design/ui/
// and design/face-contract.json (CLAUDE.md), so this script writes it a copy,
// byte for byte: neither store allows its badge to be changed.
//
// Run it by hand after a badge changes; test/app-domain.test.ts checks that
// the copy is the one those files give:
//
//   node --experimental-strip-types scripts/store-badges.ts
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const WORKER = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Where the badges are kept as the stores give them. */
export const STORE_BADGE_SOURCE_DIR = join(WORKER, "..", "design", "store-badges");
/** The Worker's copy of them. */
export const STORE_BADGES_FILE = join(WORKER, "src", "store-badges.ts");

/** The text of src/store-badges.ts. */
export function storeBadgesModule(): string {
  const svg = (name: string): string => JSON.stringify(readFileSync(join(STORE_BADGE_SOURCE_DIR, name), "utf8"));
  return `// Written by scripts/store-badges.ts from design/store-badges/: change those files and run the script, not this one.

export const APP_STORE_BADGE_PATH = "/store-badges/app-store.svg";
export const GOOGLE_PLAY_BADGE_PATH = "/store-badges/google-play.svg";

/** Each store's official badge, an SVG, by its path on the app domain and on the site. */
export const STORE_BADGES: ReadonlyMap<string, string> = new Map([
  [APP_STORE_BADGE_PATH, ${svg("app-store.svg")}],
  [GOOGLE_PLAY_BADGE_PATH, ${svg("google-play.svg")}],
]);
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(STORE_BADGES_FILE, storeBadgesModule());
  console.log(`Wrote ${STORE_BADGES_FILE}.`);
}
