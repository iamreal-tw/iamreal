// Read the screenshot inventory without loading the commands that capture each platform.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const SCREENS_DIR = fileURLToPath(new URL("../../design/screens", import.meta.url));

export const WEB_GROUPS = ["pages", "card-proof", "studio", "maintainer"] as const;
export const STUDIO_DESKTOP_WIDTHS = [1024, 1440, 1920] as const;
export const GROUPS = [...WEB_GROUPS, "ios", "android"] as const;
export type Group = (typeof GROUPS)[number];

/** A screen of the README's table: its file, and the group that takes it, or null for a picture no group takes. */
export interface Listed {
  readonly file: string;
  readonly group: Group | null;
}

/** Which group takes a file, by the table's 版本 column and the file's name. */
function groupOf(file: string, version: string): Group | null {
  if (version === "定稿版" || version === "實作版（程式畫的）") return null;
  if (version === "實作版（iOS）") return "ios";
  if (version === "實作版（Android）") return "android";
  if (version !== "實作版") throw new Error(`design/screens/README.md: ${file} has a version not known here: ${version}`);
  if (file.startsWith("card-proof-web-")) return "card-proof";
  if (file.startsWith("studio-")) return "studio";
  if (file.startsWith("maintainer-")) return "maintainer";
  return "pages";
}

/** Every screen of the README's tables: a row starts with its files and ends with its version. */
export function listed(readme = readFileSync(join(SCREENS_DIR, "README.md"), "utf8")): Listed[] {
  return readme.split("\n").flatMap((line) => {
    const cells = line.split("|").map((c) => c.trim());
    const files = [...(cells[1] ?? "").matchAll(/`([a-z0-9-]+\.png)`/g)].map((m) => m[1]!);
    return files.map((file) => ({ file, group: groupOf(file, cells.at(-2)!) }));
  });
}

export function expectedScreens(group: Group): string[] {
  return listed().filter(({ group: listedGroup }) => listedGroup === group).map(({ file }) => file);
}

/** Check the actual output while the browser test that took the screens is still running. */
export function checkScreens(group: Group, dir: string): void {
  const missing = expectedScreens(group).filter((file) => !existsSync(join(dir, file)));
  if (missing.length > 0) throw new Error(`${group} did not take ${missing.join(", ")}`);
}
