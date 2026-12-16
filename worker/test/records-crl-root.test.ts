// What publishCrl (test/records.ts) says when the index has no line for the CRL it published (#1744).
import assert from "node:assert/strict";
import { test } from "node:test";
import { noIndexLine } from "./records.ts";

const crl = { issuer: "G3", number: 1 } as const;

test("without the tree builder, the error names iamreal-crl-root and how to build it", () => {
  const message = noIndexLine(crl, "/nonexistent/iamreal-crl-root").message;
  assert.match(message, /the index has no line for G3 1/);
  assert.match(message, /\/nonexistent\/iamreal-crl-root does not exist/);
  assert.match(message, /cargo \S+ build .* --bin iamreal-crl-root/);
  assert.match(message, /IAMREAL_CRL_ROOT/);
});

test("with the tree builder there, the error says only which line is missing", () => {
  // Any file that exists stands in for the builder.
  assert.equal(noIndexLine(crl, process.execPath).message, "the index has no line for G3 1");
});

test("what the round wrote to the log comes after, one line each", () => {
  assert.equal(noIndexLine(crl, process.execPath, ["the schedule's outcome: exception", '{"event":"crl_mirror"}']).message, 'the index has no line for G3 1\nthe schedule\'s outcome: exception\n{"event":"crl_mirror"}');
});
