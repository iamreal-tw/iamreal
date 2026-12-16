import assert from "node:assert/strict";
import { join } from "node:path";
import { unstable_readConfig } from "wrangler";
import { WORKER_DIR } from "./build.ts";
import { after, before, test } from "node:test";
import { FACES_KEY, type FaceFields, wrongField } from "../src/face-list.ts";
import { OFFICIAL, generatedDesigner, isDesigner } from "../src/generated-id.ts";
import { darkPicture } from "./face-pictures.ts";
import { type TestWorker, startWorker } from "./harness.ts";

test("both environments replace only the face object at v10", () => {
  for (const env of ["test", "production"]) {
    const config = unstable_readConfig({ config: join(WORKER_DIR, "wrangler.jsonc"), env }, { hideWarnings: true });
    assert.deepEqual(config.migrations.filter(m => m.tag === "v10"),
      [{ tag: "v10", deleted_classes: ["Faces"], new_sqlite_classes: ["FaceCatalog"] }]);
    const { bindings } = config.durable_objects;
    assert.ok(!bindings.some(b => b.name === "FACES" || b.class_name === "Faces"), `${env} must remove the old Faces binding at v10`);
    assert.deepEqual(bindings.filter(b => b.class_name === "FaceCatalog"),
      [{ name: "FACE_CATALOG", class_name: "FaceCatalog" }]);
  }
});

let worker: TestWorker;
let dark: Uint8Array;
before(async () => {
  worker = await startWorker();
  dark = await darkPicture();
  // Faces here share one picture, as codes could before #1688: these tests are about designers.
  await worker.faces.sharePictures(true);
  assert.equal(await worker.faces.setCategory("animals", "動物", 1, []), "done");
});
after(() => worker.close());

const ALICE = "ds-7k2q9fm4";
const BOB = "ds-0000zzzz";
const fields = (code: string, more: Partial<Record<keyof FaceFields, unknown>> = {}): Record<string, unknown> => ({ code, name: "測試的卡面", credit: "島民證明", creditUrl: "", ink: "light", shade: "standard", licence: "repository", designer: OFFICIAL, ...more });
const listFile = async (): Promise<string> => new TextDecoder().decode((await worker.files(FACES_KEY))[0]?.bytes ?? new Uint8Array());
const why = async (listing: Promise<{ listed: boolean; why?: string }>): Promise<string | undefined> => (await listing).why;

test("a designer is `official` or a designer's public number, picked at random, with nothing of an account in them", () => {
  for (const designer of [OFFICIAL, ALICE, BOB, generatedDesigner()]) assert.ok(isDesigner(designer), designer);
  for (const not of ["", "Official", "ds-7k2q9fm", "ds-7k2q9fm44", "ds-7K2Q9FM4", "s-7k2q9fm4", "alice@example.com", "7k2q9fm4", null, undefined, 1]) assert.ok(!isDesigner(not), String(not));
  // The bytes decide every character: what is made is in the form, and two made in a row differ.
  assert.equal(generatedDesigner(() => new Uint8Array(16).fill(0)), "ds-aaaaaaaa");
  assert.notEqual(generatedDesigner(), generatedDesigner());
  assert.match(generatedDesigner(), /^ds-[a-z0-9]{8}$/);
});

test("a face is not listed without a designer, with one that is not in the form", async () => {
  const { designer: _, ...withNone } = fields("no-designer");
  assert.equal(wrongField(withNone), "designer");
  for (const designer of [null, "", "alice@example.com", "a-short", 7]) assert.equal(await why(worker.faces.list(fields("bad-dsgnr", { designer }), ["animals"], dark)), "designer", String(designer));
  assert.deepEqual((await worker.faces.now()).faces, []);
  assert.equal(await listFile(), "");
});

test("the catalog replaces all rows, retains stopped faces and can become empty", async () => {
  for (const code of ["zebra", "bear"]) assert.ok((await worker.faces.list(fields(code), ["animals"], dark)).listed);
  const initial = await worker.faces.patrolWorks();
  const before = await listFile();
  const rows = before.trimEnd().split("\n").map(line => JSON.parse(line));
  assert.deepEqual(rows.map(f => f.code), ["bear", "zebra"]);
  assert.deepEqual(rows[0], { code: "bear", name: "測試的卡面", designer: OFFICIAL, ink: "light", shade: "standard", licence: "repository", credit: "島民證明", credit_url: "", sha256: rows[0].sha256 });
  await worker.faces.changeOffering("bear", "stop");
  assert.equal(await listFile(), before);
  assert.deepEqual(await worker.faces.patrolWorks(), initial);
  for (const code of ["zebra", "bear"]) assert.equal(await worker.faces.ban(code), "done");
  assert.equal((await worker.files(FACES_KEY)).length, 1);
  assert.equal(await listFile(), "");
  for (const code of ["bear", "zebra"]) assert.equal(await worker.faces.unban(code), "done");
  assert.equal(await listFile(), before);
  assert.deepEqual((await worker.faces.patrolWorks()).map(f => f.version), ["3", "3"]);
  assert.deepEqual((await worker.faces.now()).stopped, ["bear"]);
});
