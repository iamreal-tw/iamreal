// iamreal-verify, the fake component, the page's build, the Worker with it, the faces it lists, its mirror.

import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { build } from "vite";
import { FakeComponent } from "../fake-component.ts";
import { serveProvingKeys } from "../proving-key-files.ts";
import { startNativeContainer } from "../../../../worker/test/native-container.ts";
import { startWorkerSite } from "../worker-site.ts";
import { darkPicture, lightPicture } from "../../../../worker/test/face-pictures.ts";
import { out, HALF, repo, web, IDLE_MS } from "./run.ts";
import { issuers, crls, AHEAD } from "./cards.ts";

// 2. The Worker and the page ------------------------------------------------------

// The first half alone has a proof log to re-verify.
export const verifyBin = join(out, "iamreal-verify");
if (HALF === "1") {
  console.log("building iamreal-verify with the iamrealtest tag for the test issuer keys");
  execFileSync("go", ["build", "-tags", "iamrealtest", "-o", verifyBin, "./cmd/iamreal-verify"], { cwd: repo, stdio: "inherit" });
}
// 3. The component, before the page: its address goes into the page's build.
export const component = new FakeComponent();
export const COMPONENT = await component.start();

console.log("building the page (mode test)");
const dist = join(out, "dist");
await build({
  root: web,
  configFile: join(web, "vite.config.ts"),
  mode: "test",
  logLevel: "warn",
  define: {
    __IAMREAL_TEST_ISSUERS__: JSON.stringify(issuers),
    __IAMREAL_TEST_COMPONENT__: JSON.stringify(COMPONENT),
    __IAMREAL_TEST_IDLE_MS__: JSON.stringify(IDLE_MS),
  },
  build: { outDir: dist, emptyOutDir: true },
});

console.log("starting the Worker (test build) with that page");
export const container = await startNativeContainer(out);
export const site = await startWorkerSite({ proofFiles: dist, issuers, own: serveProvingKeys, proofContainerUrl: container.origin }).catch(async (error: unknown) => {
  await container.close();
  throw error;
});
export const { worker } = site;
/**
 * The list of faces the screens of faces show (docs/api/card-proof.md,
 * faces): three maintainer categories, two paid faces, and no default face, so a
 * card that chose none is the one the Worker draws itself.
 */
const FACES = [
  { designer: "official", code: "glass-white", name: "海棠花玻璃・白", credit: "島民證明提供", creditUrl: "", ink: "dark", shade: false, categories: ["glass"], light: true },
  { designer: "ds-7k2q9fm4", code: "glass-night", name: "海棠花玻璃・夜晚", credit: "測試設計師", creditUrl: "", ink: "light", shade: true, categories: ["glass"], light: false },
  { designer: "ds-7k2q9fm4", code: "glass-day", name: "海棠花玻璃・白日", credit: "測試設計師", creditUrl: "", ink: "dark", shade: false, categories: ["glass"], light: true },
  { designer: "official", code: "glass-red", name: "海棠花玻璃・紅", credit: "島民證明提供", creditUrl: "", ink: "dark", shade: false, categories: ["glass", "politics"], light: true },
  { designer: "official", code: "black-bear", name: "台灣黑熊", credit: "島民證明提供", creditUrl: "https://example.com/bear", ink: "light", shade: true, categories: ["animals"], light: false },
  { designer: "official", code: "supporter", name: "支持者卡面", credit: "島民證明提供", creditUrl: "", ink: "light", shade: true, categories: ["animals"], light: false, productId: "support.active", saleEndDate: "2049-12-31" },
  { designer: "official", code: "support-old", name: "往年支持者卡面", credit: "島民證明提供", creditUrl: "", ink: "light", shade: true, categories: ["animals"], light: false, productId: "support.ended", saleEndDate: "2000-12-31" },
] as const;
export const CATEGORIES = [
  ["glass", "海棠花玻璃"],
  ["animals", "台灣的動物"],
  ["politics", "政治"],
] as const;
export const ROW = ["black-bear", "glass-white", "glass-day", "glass-red", "supporter"];
{
  for (const [i, [code, name]] of CATEGORIES.entries()) if ((await worker.faces.setCategory(code, name, i + 1, [])) !== "done") throw new Error(`category ${code}`);
  const [dark, light] = [await darkPicture(), await lightPicture()];
  for (const f of FACES) {
    const { categories, light: isLight, ...fields } = f;
    const listing = await worker.faces.list({ ...fields, licence: "repository", series: null }, categories, isLight ? light : dark);
    if (!listing.listed) throw new Error(`listing ${f.code}: ${JSON.stringify(listing)}`);
  }
  if ((await worker.faces.setRow(ROW)) !== "done") throw new Error("the row");
}
export const faceNamed = (code: string) => FACES.find((f) => f.code === code)!;
/** Has the Worker's schedule run once: its mirror fetches what the fake MOICA serves now. */
export async function mirror(): Promise<void> {
  worker.moica.serve("G2", crls.G2);
  worker.moica.serve("G3", crls.G3);
  const round = await worker.runSchedule();
  if (round.outcome !== "ok") throw new Error(`the Worker's schedule: ${round.outcome}\n${worker.logLines().join("\n")}`);
}
await site.setClockAhead(AHEAD);
await mirror();
{
  const index = new TextDecoder().decode((await worker.files("crl/index.jsonl"))[0]?.bytes ?? new Uint8Array());
  if (index.split("\n").filter(Boolean).length < 2) throw new Error(`the Worker's mirror did not fetch the two CRLs:\n${index}\n${worker.logLines().join("\n")}`);
}
export const PAGE_ORIGIN = site.origin;
// The card proof page is at /proof, its files under /proof/ (vite.config.ts `base`, worker/README.md).
export const PAGE = `${PAGE_ORIGIN}/proof`;
