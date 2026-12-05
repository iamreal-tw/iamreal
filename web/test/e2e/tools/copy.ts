// The sentences of design/copy/ the checks compare with, and the counts in them.

import { handle } from "../../../src/platforms.ts";
import { COPY, fill } from "../../../src/ui/copy.ts";
import { THREADS } from "./run.ts";

export const C = COPY;

export const K = C.kinds;
export const A = C.accounts;
export const at = (u: string) => handle(THREADS, u);
export const count = (used: number) =>
  used === 0
    ? fill(A.row_no_switches_yet, { switches_left: 5 })
    : used < 5
      ? fill(A.row_switches, { switches_used: used, switches_left: 5 - used })
      : fill(A.row_used_up, { switches_used: used });
