import type { TreeResult } from "./tree.ts";

export interface TreeBuilder {
  /** Builds the tree of `count` keys and the path of `serial`. */
  build(keys: Uint32Array, count: number, serial: bigint): Promise<TreeResult>;
  close(): void;
}
