// The format of a face ID (spec/scope.md, "Face ID") against `faces` of
// spec/vectors/scope.json.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { MAX_FACE_ID_LENGTH, isFaceId } from "../src/face-id.ts";
import { repoFile, vectors } from "./vectors.ts";

describe("scope.json: face IDs", () => {
  const s = vectors("scope.json");
  for (const c of s.faces) {
    test(`face ID ${JSON.stringify(c.face)}: ${c.valid ? "valid" : c.reason}`, () => {
      assert.equal(isFaceId(c.face), c.valid);
    });
  }
  test("the vectors have a face ID of the greatest length, and one a character longer that is not a face ID", () => {
    assert.equal(MAX_FACE_ID_LENGTH, 11);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const lengths = (valid: boolean) => s.faces.filter((c: any) => c.valid === valid).map((c: any) => c.face.length);
    assert.equal(Math.max(...lengths(true)), MAX_FACE_ID_LENGTH);
    assert.ok(lengths(false).includes(MAX_FACE_ID_LENGTH + 1));
  });
  test("the format spec/scope.md writes out is the one checked here", () => {
    const text = new TextDecoder().decode(repoFile("spec/scope.md"));
    const section = text.slice(text.indexOf("## Face ID"), text.indexOf("## Platforms"));
    assert.ok(section.includes(`face = 1 to ${MAX_FACE_ID_LENGTH} characters of a-z, 0-9, "-";\n       the first and the last character are a-z or 0-9\n`));
  });
});
