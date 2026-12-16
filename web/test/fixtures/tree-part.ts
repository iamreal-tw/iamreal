import { bytesOfBigint } from "iamreal-protocol/bytes.ts";
import { KEY_WORDS, keyAt } from "../../src/crl/crl.ts";
import type { TreeRequest } from "../../src/crl/tree-worker.ts";
import { TREE_DEPTH, TREE_PART_BYTES } from "../../src/crl/tree.ts";

/** A structurally valid subtree reply for tests that do not run the reactor. */
export function fakeTreePart({ keys, serial }: Extract<TreeRequest, { kind: "part" }>): ArrayBuffer {
  const bytes = new Uint8Array(TREE_PART_BYTES);
  const count = keys.length / KEY_WORDS;
  const metadata = TREE_PART_BYTES - 32;
  new DataView(bytes.buffer).setUint32(metadata, count, true);
  if (count > 0) bytes[31] = 1;
  if (count === 1) {
    const key = keyAt(keys, 0);
    bytes.set(bytesOfBigint(key, 32), metadata - 32);
    if (serial !== undefined && serial !== key) {
      bytes.set(bytesOfBigint(key, 32), (TREE_DEPTH + 1) * 32);
      bytes[TREE_PART_BYTES - 1] = 3;
      return bytes.buffer;
    }
  }
  bytes[TREE_PART_BYTES - 1] = serial === undefined ? 0 : count === 0 ? 1 : 2;
  return bytes.buffer;
}
