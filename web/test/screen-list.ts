// Read the screenshot inventory without loading the commands that capture each platform.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const SCREENS_DIR = fileURLToPath(new URL("../../design/screens", import.meta.url));

export const WEB_GROUPS = ["pages", "card-proof", "studio", "maintainer"] as const;
export const GROUPS = [...WEB_GROUPS, "ios", "android"] as const;
export type Group = (typeof GROUPS)[number];

/** A screen in the inventory: its file, and the group that takes it, or null for a picture no group takes. */
export interface Listed {
  readonly file: string;
  readonly group: Group | null;
}

/** Which group takes a file, by the table's 版本 column and the file's name. */
function groupOf(file: string, version: string): Group | null {
  if (version === "定稿版" || version === "實作版（程式畫的）") return null;
  if (version === "實作版（iOS）") return "ios";
  if (version === "實作版（Android）") return "android";
  if (version !== "實作版") throw new Error(`design/screens: ${file} has a version not known here: ${version}`);
  if (file.startsWith("card-proof-web-")) return "card-proof";
  if (file.startsWith("studio-")) return "studio";
  if (file.startsWith("maintainer-")) return "maintainer";
  return "pages";
}

function table(name: "README.md" | "studio.md", text = readFileSync(join(SCREENS_DIR, name), "utf8")): Listed[] {
  const seen = new Set<string>();
  const rows: Listed[] = [];
  for (const line of text.split("\n")) {
    if (!line.trimStart().startsWith("|")) continue;
    const cells = line.split("|").map((c) => c.trim());
    const first = cells[1] ?? "";
    const files = [...first.matchAll(/`([a-z0-9-]+\.png)`/g)].map((m) => m[1]!);
    if (files.length !== (first.match(/\.png/g) ?? []).length || (!files.length && cells.at(-2) === "實作版")) {
      throw new Error(`${name}: invalid screenshot row: ${line}`);
    }
    for (const file of files) {
      const group = groupOf(file, cells.at(-2)!);
      if (name === "studio.md" ? group !== "studio" : file.startsWith("studio-")) throw new Error(`${name}: misplaced ${file}`);
      if (seen.has(file)) throw new Error(`${name}: duplicate ${file}`);
      seen.add(file);
      rows.push({ file, group });
    }
  }
  if (!rows.length) throw new Error(`${name}: empty screenshot inventory`);
  return rows;
}

/** The complete inventory, including screens outside the web groups. */
export function listed(readme?: string, studio?: string): Listed[] {
  return [...table("README.md", readme), ...table("studio.md", studio)];
}

export function expectedScreens(group: Group): string[] {
  return table(group === "studio" ? "studio.md" : "README.md")
    .filter(({ group: listedGroup }) => listedGroup === group).map(({ file }) => file);
}

/** Check the actual output while the browser test that took the screens is still running. */
export function checkScreens(group: Group, dir: string): void {
  const missing = expectedScreens(group).filter((file) => !existsSync(join(dir, file)));
  if (missing.length > 0) throw new Error(`${group} did not take ${missing.join(", ")}`);
}
