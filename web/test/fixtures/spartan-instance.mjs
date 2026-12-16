import assert from "node:assert/strict";

export const POINT_BYTES = 33;
const HYRAX_ROWS = 2048;

// The pinned bincode layout of U. Both card circuits use the same padded
// variable counts and Hyrax dimensions.
export function readCardProofInstance(proof) {
  let offset = 0;
  const take = (bytes, field) => {
    const start = offset;
    offset += bytes;
    assert.ok(offset <= proof.length, `U.${field} is truncated`);
    return proof.subarray(start, offset);
  };
  const absent = (field) => assert.equal(take(1, field)[0], 0, `U.${field} must be None`);
  const size = (field, expected) => assert.equal(take(8, field).readBigUInt64LE(), expected, `U.${field}`);

  absent("comm_W_shared");
  absent("comm_W_precommitted");
  size("comm_W_rest row count", BigInt(HYRAX_ROWS));
  const rows = take(HYRAX_ROWS * POINT_BYTES, "comm_W_rest");
  size("num_shared", 0n);
  size("num_precommitted", 0n);
  size("num_rest", 1n << 21n);
  absent("blind_vars");
  return { rows, offset };
}
