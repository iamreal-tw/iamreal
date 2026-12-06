// UltraHonk's noir-recursive transcript (#993). Ranges are zero-based and
// end-exclusive. Fields outside the exceptions and named groups must each change.
import assert from "node:assert/strict";
import layout from "../../../spec/vectors/proof-randomness.json" with { type: "json" };

const { field_bytes: width, field_count: count, may_repeat: exceptions, must_change_as_group: grouped } = layout;
const groups = Object.entries(grouped);
const contains = ([from, to], field) => from <= field && field < to;

/** @param {Buffer} first @param {Buffer} second */
export function assertProofRandomness(first, second) {
  const size = width * count;
  for (const proof of [first, second]) assert.equal(proof.length, size, `expected a proof of ${size} bytes`);
  const equal = (from, to) => first.subarray(from * width, to * width).equals(second.subarray(from * width, to * width));
  const repeated = groups.filter(([, [from, to]]) => equal(from, to)).map(([name]) => name);
  for (let field = 0; field < count; field++) {
    if (exceptions.some((range) => contains(range, field)) || groups.some(([, range]) => contains(range, field))) continue;
    if (equal(field, field + 1)) repeated.push(`field ${field}`);
  }
  assert.ok(repeated.length === 0, `unchanged proof fields: ${repeated.join(", ")}`);
}
