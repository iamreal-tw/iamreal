// The public list records each face's designer and series (#919). A face
// can change series within one designer's work (#1489). Older listings
// without a designer have no series.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { FACES_CACHE, FACES_KEY, FACES_TYPE, type Face, type FaceFields, facesOfLines, generatedSeriesCode, isSeriesCode, listLine, seriesOfLines, wrongField } from "../src/face-list.ts";
import { OFFICIAL, generatedDesigner, isDesigner } from "../src/generated-id.ts";
import { darkPicture } from "./face-pictures.ts";
import { type TestWorker, startWorker } from "./harness.ts";

let worker: TestWorker;
let dark: Uint8Array;
before(async () => {
  worker = await startWorker();
  dark = await darkPicture();
  // Faces here share one picture, as codes could before #1688: these tests are about designers and series.
  await worker.faces.sharePictures(true);
  assert.equal(await worker.faces.setCategory("animals", "動物", 1, []), "done");
});
after(() => worker.close());

const ALICE = "ds-7k2q9fm4";
const BOB = "ds-0000zzzz";
const fields = (code: string, more: Partial<Record<keyof FaceFields, unknown>> = {}): Record<string, unknown> => ({ code, name: "測試的卡面", credit: "島民證明提供", creditUrl: "", ink: "light", shade: "standard", licence: "repository", designer: OFFICIAL, series: null, ...more });
const listFile = async (): Promise<string> => new TextDecoder().decode((await worker.files(FACES_KEY))[0]?.bytes ?? new Uint8Array());
const made = async (designer: string, name: string): Promise<string> => {
  const series = await worker.faces.makeSeries(designer, name);
  assert.ok(series.made, JSON.stringify(series));
  assert.ok(isSeriesCode(series.series.code));
  assert.deepEqual(series.series, { code: series.series.code, designer, name });
  return series.series.code;
};
const why = async (listing: Promise<{ listed: boolean; why?: string }>): Promise<string | undefined> => (await listing).why;

test("a designer is `official` or a designer's public number, a series' code is the server's; both are picked at random, with nothing of an account in them", () => {
  for (const designer of [OFFICIAL, ALICE, BOB, generatedDesigner()]) assert.ok(isDesigner(designer), designer);
  for (const not of ["", "Official", "ds-7k2q9fm", "ds-7k2q9fm44", "ds-7K2Q9FM4", "s-7k2q9fm4", "alice@example.com", "7k2q9fm4", null, undefined, 1]) assert.ok(!isDesigner(not), String(not));
  for (const not of ["", "official", "ds-7k2q9fm4", "s-7k2q9fm", "s-7K2Q9FM4", null]) assert.ok(!isSeriesCode(not), String(not));
  // The bytes decide every character: what is made is in the form, and two made in a row differ.
  assert.equal(generatedDesigner(() => new Uint8Array(16).fill(0)), "ds-aaaaaaaa");
  assert.equal(generatedSeriesCode(() => new Uint8Array(16).fill(35)), "s-99999999");
  assert.notEqual(generatedDesigner(), generatedDesigner());
  assert.match(generatedDesigner(), /^ds-[a-z0-9]{8}$/);
  assert.match(generatedSeriesCode(), /^s-[a-z0-9]{8}$/);
});

test("a face is not listed without a designer, with one that is not in the form, or with a series that is not one", async () => {
  const { designer: _, ...withNone } = fields("no-designer");
  assert.equal(wrongField(withNone), "designer");
  for (const designer of [null, "", "alice@example.com", "a-short", 7]) assert.equal(await why(worker.faces.list(fields("bad-dsgnr", { designer }), ["animals"], dark)), "designer", String(designer));
  for (const series of ["", "海棠花玻璃", "s-short", ALICE, 7]) assert.equal(await why(worker.faces.list(fields("bad-series", { series }), ["animals"], dark)), "series", String(series));
  // A series' code in the form that no series has.
  assert.equal(await why(worker.faces.list(fields("no-series", { series: "s-nonesuch" }), ["animals"], dark)), "series");
  const { series: __, ...withNoWord } = fields("no-word");
  assert.equal(wrongField(withNoWord), "series", "no series is said with null, not by leaving it out");
  assert.deepEqual((await worker.faces.now()).faces, []);
  assert.equal(await listFile(), "");
});

test("a series is made with a name under a code the server makes, for one designer; a face goes into a series of its own designer only", async () => {
  await worker.setClock(new Date("2026-12-03T01:00:00Z"));
  const glass = await made(OFFICIAL, "海棠花玻璃");
  const hers = await made(ALICE, "夜晚");
  assert.notEqual(glass, hers);
  assert.deepEqual(await worker.faces.makeSeries("alice@example.com", "x"), { made: false, why: "designer" });
  for (const name of ["", " 前面有空白", "一\n二", "字".repeat(41)]) assert.deepEqual(await worker.faces.makeSeries(ALICE, name), { made: false, why: "name" }, JSON.stringify(name));

  await worker.setClock(new Date("2026-12-03T02:00:00Z"));
  assert.ok((await worker.faces.list(fields("glass-day", { series: glass }), ["animals"], dark)).listed);
  assert.ok((await worker.faces.list(fields("glass-night", { series: glass }), ["animals"], dark)).listed);
  assert.ok((await worker.faces.list(fields("solo"), ["animals"], dark)).listed);
  assert.ok((await worker.faces.list(fields("her-night", { designer: ALICE, series: hers, credit: "阿麗" }), ["animals"], dark)).listed);
  assert.ok((await worker.faces.list(fields("her-two", { designer: ALICE, credit: "Alice 改過的署名" }), ["animals"], dark)).listed);
  assert.ok((await worker.faces.list(fields("his", { designer: BOB, credit: "阿麗" }), ["animals"], dark)).listed);
  // Another designer's series, the official one included, is refused, and nothing is listed.
  assert.equal(await why(worker.faces.list(fields("hers-in-off", { designer: ALICE, series: glass }), ["animals"], dark)), "series");
  assert.equal(await why(worker.faces.list(fields("off-in-hers", { series: hers }), ["animals"], dark)), "series");
  assert.equal(await why(worker.faces.list(fields("his-in-hers", { designer: BOB, series: hers }), ["animals"], dark)), "series");

  const now = await worker.faces.now();
  assert.deepEqual(now.series, [{ code: glass, designer: OFFICIAL, name: "海棠花玻璃" }, { code: hers, designer: ALICE, name: "夜晚" }].sort((a, b) => (a.code < b.code ? -1 : 1)));
  // The faces of one designer, and of one series: by the two fields, whatever the credit says.
  const codesOf = (of: (f: Face) => boolean): string[] => now.faces.filter(of).map((f) => f.code);
  assert.deepEqual(codesOf((f) => f.designer === ALICE), ["her-night", "her-two"]);
  assert.deepEqual(codesOf((f) => f.designer === BOB), ["his"]);
  assert.deepEqual(codesOf((f) => f.designer === OFFICIAL), ["glass-day", "glass-night", "solo"]);
  assert.deepEqual(codesOf((f) => f.series === glass), ["glass-day", "glass-night"]);
  assert.deepEqual(codesOf((f) => f.series === hers), ["her-night"]);
  assert.deepEqual(codesOf((f) => f.series === null), ["her-two", "his", "solo"]);
});

test("the public file has the designer and the series of each listing and a line for each name of a series; read from its first line it comes to the list", async () => {
  const lines = (await listFile()).split("\n").filter((l) => l !== "").map((l) => JSON.parse(l) as Record<string, unknown>);
  const now = await worker.faces.now();
  const glass = now.series.find((s) => s.name === "海棠花玻璃")!.code;
  assert.deepEqual(lines[0], { time: "2026-12-03T01:00:00Z", action: "series", code: glass, designer: OFFICIAL, name: "海棠花玻璃" });
  const listing = lines.find((l) => l.code === "her-night")!;
  assert.deepEqual([listing.action, listing.designer, listing.series], ["list", ALICE, now.series.find((s) => s.designer === ALICE)!.code]);
  assert.deepEqual(Object.keys(listing), ["time", "action", "code", "name", "credit", "credit_url", "ink", "shade", "sha256", "licence", "designer", "series"]);
  assert.equal(lines.find((l) => l.code === "solo")!.series, null);
  assert.deepEqual(facesOfLines(await listFile()), now.faces);
  assert.deepEqual(seriesOfLines(await listFile()), now.series);
});

test("a series is named again with a line; whose it is, its code and its faces stay, and no face's line is written again", async () => {
  const before = await worker.faces.now();
  const glass = before.series.find((s) => s.name === "海棠花玻璃")!;
  const linesBefore = (await listFile()).split("\n").length;
  await worker.setClock(new Date("2026-12-03T03:00:00Z"));
  assert.deepEqual(await worker.faces.nameSeries(glass.code, "海棠花玻璃窗"), { made: true, series: { ...glass, name: "海棠花玻璃窗" } });
  // The same name again is no change and no line.
  assert.deepEqual(await worker.faces.nameSeries(glass.code, "海棠花玻璃窗"), { made: true, series: { ...glass, name: "海棠花玻璃窗" } });
  assert.deepEqual(await worker.faces.nameSeries("s-nonesuch", "x"), { made: false, why: "unknown" });
  assert.deepEqual(await worker.faces.nameSeries(glass.code, ""), { made: false, why: "name" });
  const now = await worker.faces.now();
  assert.deepEqual(now.faces, before.faces);
  assert.deepEqual(now.series.find((s) => s.code === glass.code), { ...glass, name: "海棠花玻璃窗" });
  const text = await listFile();
  assert.equal(text.split("\n").length, linesBefore + 1);
  assert.deepEqual(JSON.parse(text.trimEnd().split("\n").at(-1)!), { time: "2026-12-03T03:00:00Z", action: "series", code: glass.code, designer: OFFICIAL, name: "海棠花玻璃窗" });
  assert.deepEqual(seriesOfLines(text), now.series);
  assert.deepEqual(facesOfLines(text), now.faces);
});

test("an unauthorized relisting leaves the face down with its original designer and series", async () => {
  const before = (await worker.faces.now()).faces.find((f) => f.code === "her-night")!;
  assert.equal(await worker.faces.takedown("her-night"), "done");
  assert.equal(await worker.faces.unban("her-night"), "authorization_required");
  const now = await worker.faces.now();
  const again = now.faces.find((f) => f.code === "her-night")!;
  assert.deepEqual([again.designer, again.series], [before.designer, before.series]);
  assert.deepEqual(facesOfLines(await listFile()), now.faces);
});

test("when the public file cannot be written, no series is made or named", async () => {
  const before = await worker.faces.now();
  const text = await listFile();
  await worker.faces.failWrites("before");
  try {
    assert.deepEqual(await worker.faces.makeSeries(ALICE, "寫不進去的"), { made: false, why: "not_written" });
    assert.deepEqual(await worker.faces.nameSeries(before.series[0]!.code, "寫不進去的"), { made: false, why: "not_written" });
  } finally {
    await worker.faces.failWrites(false);
  }
  assert.deepEqual(await worker.faces.now(), before);
  assert.equal(await listFile(), text);
});

test("a series whose line was written though the write seemed to fail is made by trying again, under that line's code; a designer's series of a name is made once", async () => {
  // As a write that was done only after the object had read the file again and given up (src/append-line.ts): the line, and no series.
  const phantom = { time: "2026-12-03T04:00:00Z", action: "series", code: "s-wr1tten0", designer: ALICE, name: "寫了卻不知道的" };
  await worker.putFile(FACES_KEY, `${await listFile()}${JSON.stringify(phantom)}\n`, FACES_CACHE, FACES_TYPE);
  const lines = (await listFile()).trimEnd().split("\n").length;
  const written = seriesOfLines(await listFile()).find((s) => s.name === "寫了卻不知道的")!;
  assert.equal(written.code, "s-wr1tten0");
  assert.equal((await worker.faces.now()).series.find((s) => s.code === written.code), undefined, "the line is in the file and the series is not made");
  // Another designer's series of the same name is not that line's.
  const official = await worker.faces.makeSeries(OFFICIAL, "寫了卻不知道的");
  assert.ok(official.made && official.series.code !== written.code);
  assert.deepEqual(await worker.faces.makeSeries(ALICE, "寫了卻不知道的"), { made: true, series: written });
  assert.deepEqual(await worker.faces.makeSeries(ALICE, "寫了卻不知道的"), { made: true, series: written }, "and once more: the one that is there");
  const text = await listFile();
  assert.equal(text.trimEnd().split("\n").length, lines + 1, "no second line for hers; one for the official one");
  assert.deepEqual(seriesOfLines(text), (await worker.faces.now()).series);
});

test("an object made before designers were written down: its faces have neither, and it lists with both from then on", async () => {
  const before = await worker.faces.now();
  await worker.faces.beforeDesigners();
  const now = await worker.faces.now();
  assert.deepEqual(now.faces, before.faces.map((f) => ({ ...f, designer: null, series: null })));
  assert.equal((await worker.faces.list(fields("after-old"), ["animals"], dark)).listed, true);
  assert.equal((await worker.faces.now()).faces.find((f) => f.code === "after-old")!.designer, OFFICIAL);
});

test("the lines written before designers were: a listing with neither key is a face with no designer and no series, and relisting writes the equivalent shade level", () => {
  const old = '{"time":"2026-12-02T03:04:05Z","action":"list","code":"black-bear","name":"台灣黑熊","credit":"島民證明提供","credit_url":"","ink":"light","shade":true,"sha256":"' + "0".repeat(64) + '","licence":"repository","political":true}';
  assert.equal(facesOfLines(old.replace('"shade":true', '"shade":false'))[0]!.shade, "none");
  const [face] = facesOfLines(`${old}\n`);
  assert.equal(face!.shade, "standard");
  assert.deepEqual([face!.designer, face!.series], [null, null]);
  // Listed again, its line has neither key, as the first. It omits the old political flag, and the two lines are one face.
  const again = JSON.stringify(listLine("2026-12-05T00:00:00Z", face!));
  assert.equal(again, old.replace("2026-12-02T03:04:05Z", "2026-12-05T00:00:00Z").replace('"shade":true', '"shade":"standard"').replace(',"political":true', ''));
  assert.deepEqual(facesOfLines(`${old}\n{"time":"2026-12-04T00:00:00Z","action":"unlist","code":"black-bear"}\n${again}\n`), [{ ...face!, listedAt: "2026-12-05T00:00:00Z" }]);
  // A relisting cannot give a legacy face a designer.
  const withDesigner = again.replace("}", ',"designer":"official","series":null}');
  assert.throws(() => facesOfLines(`${old}\n${withDesigner}\n`), /other fields than before/);
  assert.deepEqual(seriesOfLines(`${old}\n`), []);
});

test("the public file example keeps the latest name, series and attribution on relisting", () => {
  const spec = readFileSync(new URL("../../docs/api/card-proof/public-files.md", import.meta.url), "utf8");
  const sample = spec.split("#### Offline example")[1]!;
  const text = sample.match(/```jsonl\n([\s\S]*?)```/)![1]!;
  const [face, legacy] = facesOfLines(text);
  assert.deepEqual(face, {
    code: "d-7k2q9fm4", name: "乙", series: "s-x3p8d0qa", designer: ALICE,
    credit: "@alice", creditUrl: "https://www.threads.com/@alice",
    ink: "light", shade: "standard", sha256: "1".repeat(64), licence: "face-terms",
    listedAt: "2026-12-04T00:00:00Z", unlistedAt: null,
  });
  assert.deepEqual(seriesOfLines(text), [{ code: face!.series, designer: ALICE, name: "夏" }]);
  assert.deepEqual([legacy!.designer, legacy!.series, legacy!.shade], [null, null, "none"]);
  assert.equal(facesOfLines(text, false)[0]!.credit, "舊署名");
});

test("face and series names must be valid and membership requires a series already recorded for that designer", () => {
  const time = "2026-12-03T01:00:00Z";
  const code = "d-7k2q9fm4";
  const series = "s-x3p8d0qa";
  const spring = { time, action: "series", code: series, designer: ALICE, name: "春" };
  const list = { time, action: "list", code, designer: ALICE, name: "甲", series: null, ink: "light", shade: "standard", licence: "face-terms", sha256: "1".repeat(64) };
  const join = { time, action: "update", code, name: "乙", series };
  const jsonl = (...lines: object[]) => lines.map((line) => JSON.stringify(line)).join("\n");
  const replay = (...lines: object[]) => facesOfLines(jsonl(...lines));

  for (const name of [undefined, "", " 春", "春 ", "春\n夏", "春".repeat(41)]) {
    const rename = { ...spring, name };
    assert.throws(() => replay(spring, rename), /line 2.*series/);
    assert.throws(() => seriesOfLines(jsonl(spring, rename)), /line 2.*series/);
    assert.throws(() => replay({ ...list, name }), /line 1.*name/);
  }
  assert.throws(() => replay(join, list), /line 1.*never listed/);
  assert.throws(() => replay(list, join, spring), /line 2.*series/);
  assert.throws(() => replay({ ...spring, designer: BOB }, list, join), /line 3.*series/);
  assert.throws(() => replay(spring, { ...list, series, designer: BOB }), /line 2.*series/);
  assert.throws(() => replay(spring, list, join, { ...spring, designer: BOB }), /line 4.*another designer/);

  const unlist = { time: "2026-12-04T01:00:00Z", action: "unlist", code };
  const leave = { ...join, time: "2026-12-05T01:00:00Z", name: "丙", series: null };
  const [first] = replay(list);
  assert.deepEqual(replay(list, spring, join, unlist, leave), [{ ...first, name: "丙", unlistedAt: unlist.time }]);
  const relist = { ...list, time: "2026-12-06T01:00:00Z" };
  assert.deepEqual(replay(list, spring, join, unlist, leave, relist), [{ ...first, name: "丙", listedAt: relist.time }]);
  assert.throws(() => replay(list, spring, join, unlist, { ...relist, series }), /line 5.*other fields/);
  assert.deepEqual(replay(spring, { ...list, series }, leave, { ...relist, series }), [{ ...first, name: "丙", listedAt: relist.time }]);
});

test("a line of an action this does not know is passed over; a series is never given to another designer", () => {
  const series = '{"time":"2026-12-03T01:00:00Z","action":"series","code":"s-x3p8d0qa","designer":"official","name":"海棠花玻璃"}';
  assert.deepEqual(facesOfLines(`${series}\n{"time":"2026-12-03T01:00:00Z","action":"something-later","code":"x"}\n`), []);
  assert.deepEqual(seriesOfLines(`${series}\n{"time":"2026-12-03T01:00:00Z","action":"something-later","code":"s-x3p8d0qa"}\n`), [{ code: "s-x3p8d0qa", designer: "official", name: "海棠花玻璃" }]);
  assert.throws(() => seriesOfLines(`${series}\n${series.replace('"official"', '"ds-7k2q9fm4"')}\n`), /another designer/);
});
