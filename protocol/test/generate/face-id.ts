// Writes `faces` of spec/vectors/scope.json: face IDs in the format and not
// (spec/scope.md, "Face ID"). Run in protocol/:
//   node --experimental-strip-types test/generate/face-id.ts
// Whether a face ID is in the format, and why not, is written here by hand.
// Before writing, every answer is compared with what src/face-id.ts gives;
// if one differs, nothing is written. The rest of scope.json is written back
// as it was read.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { isFaceId } from "../../src/face-id.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
const file = new URL("../../../spec/vectors/scope.json", import.meta.url);

const faces: Json[] = [
  { face: "blue-magpie", valid: true, note: "11 characters, the longest" },
  { face: "leopard-cat", valid: true },
  { face: "a", valid: true },
  { face: "0", valid: true },
  { face: "face-2", valid: true },
  { face: "2-face", valid: true },
  { face: "a--b", valid: true, note: "two `-` in a row, not at an end" },
  { face: "01234567890", valid: true },
  { face: "", valid: false, reason: "empty" },
  { face: "blue-magpies", valid: false, reason: "12 characters" },
  { face: "-", valid: false, reason: "`-` alone: the first and the last character are a letter or a digit" },
  { face: "-magpie", valid: false, reason: "starts with `-`" },
  { face: "magpie-", valid: false, reason: "ends with `-`" },
  { face: "Blue-magpie", valid: false, reason: "uppercase" },
  { face: "blue_magpie", valid: false, reason: "`_`" },
  { face: "blue.magpie", valid: false, reason: "`.`" },
  { face: "blue magpie", valid: false, reason: "space" },
  { face: "magpie\n", valid: false, reason: "trailing line feed" },
  { face: "like:blue", valid: false, reason: "`:`" },
  { face: "藍鵲", valid: false, reason: "not ASCII" },
];
for (const f of faces) assert.equal(isFaceId(f.face), f.valid, JSON.stringify(f.face));
assert.equal(new Set(faces.map((f) => f.face)).size, faces.length);

const before = readFileSync(file, "utf8");
const scope: Json = JSON.parse(before);
const NOTE = "`platforms`: the platform IDs each proof log accepts, each with its display name and its `username` format as the table writes them, and IDs it does not. `usernames`: each against the format of its platform (spec/scope.md, \"The `username` format\"); test-example is a platform of test logs only. `faces`: face IDs in the format and not (spec/scope.md, \"Face ID\").";
const { spec, status, scopes, platforms, usernames } = scope;
const rewritten = { spec, status, note: NOTE, scopes, faces, platforms, usernames };
assert.deepEqual(Object.keys(scope).sort(), ["faces", "note", "platforms", "scopes", "spec", "status", "usernames"]);
const after = `${JSON.stringify(rewritten, null, 2)}\n`;
writeFileSync(file, after);
console.log(`wrote faces of scope.json (${faces.length} face IDs); scope.json ${before === after ? "unchanged" : "changed"}`);
