// The one rewrite of the old credit of the official faces (src/credit-rename.ts,
// #1778): the public file's lines and the object's rows change together, the
// file first, and only the credit of each line changes.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { type FaceFile, NEW_CREDIT, OLD_CREDIT, renameInFile, renamedCredits } from "../src/credit-rename.ts";
import { FACES_CACHE, FACES_KEY, FACES_TYPE, facesOfLines } from "../src/face-list.ts";
import { darkPicture } from "./face-pictures.ts";
import { type TestWorker, startWorker } from "./harness.ts";

let worker: TestWorker;
let dark: Uint8Array;
before(async () => {
  worker = await startWorker();
  dark = await darkPicture();
  await worker.faces.sharePictures(true);
  assert.equal(await worker.faces.setCategory("animals", "動物", 1, []), "done");
});
after(() => worker.close());

const fields = (code: string, credit: string) => ({ code, name: "測試的卡面", credit, creditUrl: "", ink: "light", shade: true, licence: "repository", designer: "official", series: null });
const listFile = async (): Promise<{ text: string; cacheControl?: string; contentType?: string }> => {
  const file = (await worker.files(FACES_KEY))[0]!;
  return { text: new TextDecoder().decode(file.bytes), cacheControl: file.cacheControl, contentType: file.contentType };
};
const withoutCredit = (text: string): unknown[] => text.split("\n").filter(Boolean).map((line) => ({ ...JSON.parse(line), credit: undefined }));

test("only the credit of a list line with the old credit changes", () => {
  const list = { time: "2026-12-02T03:04:05Z", action: "list", code: "bear", name: OLD_CREDIT, credit: OLD_CREDIT, credit_url: "", ink: "light", shade: "standard", sha256: "0".repeat(64), licence: "repository", designer: "official", series: null };
  const other = { ...list, code: "lily", credit: "某某" };
  const text = [list, { time: "2026-12-03T00:00:00Z", action: "unlist", code: "bear" }, other].map((l) => JSON.stringify(l)).join("\n") + "\n";
  const renamed = renamedCredits(text)!;
  assert.equal(renamed, text.replace(`"credit":"${OLD_CREDIT}"`, `"credit":"${NEW_CREDIT}"`));
  assert.equal(JSON.parse(renamed.split("\n")[0]!).name, OLD_CREDIT, "a name that happens to be the old credit stays");
  assert.equal(renamedCredits(renamed), null);
});

/** A bucket holding the one file, whose `put` does what `how` says. */
function bucket(text: string, how: "writes" | "raced" | "lands, no answer" | "fails") {
  const file = { text, etag: "e1", puts: 0 };
  const store: FaceFile = {
    get: async () => ({ etag: file.etag, text: async () => file.text }),
    put: async (_key, value, options) => {
      file.puts++;
      if (how === "raced" || options.onlyIf.etagMatches !== file.etag) return null;
      if (how === "fails") throw new Error("the test makes this write fail");
      [file.text, file.etag] = [value, "e2"];
      if (how === "lands, no answer") throw new Error("the write is done but its answer is lost");
      return {};
    },
  };
  return { store, file };
}
const OLD_LINE = `{"time":"2026-12-02T03:04:05Z","action":"list","code":"bear","name":"熊","credit":"${OLD_CREDIT}","credit_url":""}\n`;
const NEW_LINE = OLD_LINE.replace(OLD_CREDIT, NEW_CREDIT);

test("the file is written only over the one that was read, and a write whose answer is lost is read again", async () => {
  const pass = () => {};
  for (const [how, has, text] of [["writes", true, NEW_LINE], ["lands, no answer", true, NEW_LINE], ["raced", false, OLD_LINE], ["fails", false, OLD_LINE]] as const) {
    const { store, file } = bucket(OLD_LINE, how);
    assert.equal(await renameInFile(store, pass), has, how);
    assert.equal(file.text, text, how);
  }
  // A file that has the new credit already is not written again; the rows may follow it.
  const done = bucket(NEW_LINE, "writes");
  assert.equal(await renameInFile(done.store, pass), true);
  assert.equal(done.file.puts, 0);
  // A check that fails writes nothing, whichever the file is.
  for (const text of [OLD_LINE, NEW_LINE]) {
    const { store, file } = bucket(text, "writes");
    await assert.rejects(renameInFile(store, () => { throw new Error("a row differs"); }), /a row differs/);
    assert.deepEqual([file.text, file.puts], [text, 0]);
  }
});

test("on start, the object rewrites the file and then its rows; a face listed again afterwards keeps the file readable", async () => {
  for (const [code, credit] of [["bear", OLD_CREDIT], ["lily", OLD_CREDIT], ["kept", "某某"]] as const) {
    const listing = await worker.faces.list(fields(code, credit), ["animals"], dark);
    assert.equal(listing.listed, true, JSON.stringify(listing));
  }
  assert.equal(await worker.faces.takedown("lily"), "done");
  const before = await listFile();

  await worker.restart();
  // The object starts at its first call, as on the first request after a deploy.
  const now = await worker.faces.now();

  const after = await listFile();
  assert.deepEqual(withoutCredit(after.text), withoutCredit(before.text), "nothing but the credit changes, line by line");
  assert.equal(after.text.includes(OLD_CREDIT), false);
  assert.equal(after.text.split(`"credit":"${NEW_CREDIT}"`).length - 1, 2);
  assert.deepEqual([after.cacheControl, after.contentType], [FACES_CACHE, FACES_TYPE]);
  assert.deepEqual(Object.fromEntries(now.faces.map((f) => [f.code, f.credit])), { bear: NEW_CREDIT, kept: "某某", lily: NEW_CREDIT });
  assert.deepEqual(facesOfLines(after.text), now.faces);

  // Listed again from its row, the face's line has the credit of its first line.
  assert.equal(await worker.faces.unban("lily"), "done");
  const again = await listFile();
  assert.equal(again.text.split("\n").filter(Boolean).length, after.text.split("\n").filter(Boolean).length + 1);
  assert.deepEqual(facesOfLines(again.text), (await worker.faces.now()).faces);

  // Started again, there is nothing left to rewrite.
  await worker.restart();
  await worker.faces.now();
  assert.equal((await listFile()).text, again.text);
});
