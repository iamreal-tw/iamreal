// The code of a face (src/face-list.ts): the face ID of spec/scope.md, "Face
// ID", which is where its format is written, and the code the server makes
// for a face that is listed with none. Without the Worker; listing a face
// through it is test/faces.test.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { isFaceId } from "iamreal-protocol/face-id.ts";
import { generatedCode, isCode, unusedCode, wrongField } from "../src/face-list.ts";

const fields = (code: unknown): Record<string, unknown> => ({ code, name: "測試的卡面", credit: "島民證明提供", creditUrl: "", ink: "light", shade: "standard", licence: "repository", political: false, designer: "official", series: null });
const faces = (JSON.parse(readFileSync(join(import.meta.dirname, "../../spec/vectors/scope.json"), "utf8")) as { faces: { face: string; valid: boolean; reason?: string }[] }).faces;

describe("the code of a face", () => {
  test("is a face ID of the specification: every one of spec/vectors/scope.json that is valid is taken, and none that is not", () => {
    assert.ok(faces.some((f) => f.valid) && faces.some((f) => !f.valid));
    for (const f of faces) assert.equal(wrongField(fields(f.face)), f.valid ? null : "code", `${JSON.stringify(f.face)}: ${f.reason ?? "valid"}`);
  });

  test("11 characters are taken, 12 are not, and neither is a hyphen at either end", () => {
    assert.equal(wrongField(fields("leopard-cat")), null);
    assert.equal(wrongField(fields("a".repeat(11))), null);
    for (const code of ["a".repeat(12), "leopard-cats", "-cat", "cat-", "-", "", undefined, 7]) assert.equal(wrongField(fields(code)), "code", JSON.stringify(code));
  });

  test("`island`, the name of the face the Worker draws, is no face's code", () => {
    assert.ok(isFaceId("island"));
    assert.equal(wrongField(fields("island")), "code");
  });

  test("a category's code is not held to that length", () => {
    assert.ok(isCode("x".repeat(40)) && !isCode("x".repeat(41)) && !isCode("-x") && !isCode("X"));
  });
});

describe("the code the server makes", () => {
  test("is `d-` and 8 lowercase letters or digits, a face ID, and not the same twice", () => {
    const made = Array.from({ length: 200 }, () => generatedCode());
    for (const code of made) {
      assert.match(code, /^d-[a-z0-9]{8}$/);
      assert.equal(wrongField(fields(code)), null);
    }
    assert.equal(new Set(made).size, made.length);
  });

  test("every letter and digit comes of the random bytes evenly: a byte past the last whole run of 36 is not used", () => {
    // 252 = 7 × 36: the bytes 252 to 255 would make the first four letters likelier.
    const bytes = [252, 255, 0, 25, 26, 35, 36, 251, 253, 1, 2];
    assert.equal(generatedCode((n) => new Uint8Array(n).map(() => bytes.shift() ?? 0)), "d-az09a9bc");
  });

  test("is one no face of the list has: a code that is taken is made again", () => {
    const made = ["d-aaaaaaaa", "d-bbbbbbbb", "d-cccccccc"];
    const taken = new Set(["d-aaaaaaaa", "d-bbbbbbbb"]);
    assert.equal(unusedCode((code) => taken.has(code), () => made.shift()!), "d-cccccccc");
  });
});
