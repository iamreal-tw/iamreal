// ADR for paid faces (#1445). No card or account information crosses this boundary.
import { googlePlay } from "./google-play.ts";

export const stores = new Map<string, (env: Env) => Store | null>([["google", googlePlay]]);

export type Purchase = { store: string; tx: string; product: string };
export type Refusal = "purchase_invalid" | "product_mismatch" | "purchase_pending" | "purchase_revoked" | "busy";
export type Verification =
  | { state: "invalid" | "pending" }
  | { state: "revoked" | "active"; purchase: Purchase }
  | { state: "unacknowledged"; purchase: Purchase; deadline: number };
export type Window = { start: number; end: number };
export interface Store {
  readonly name: string;
  readonly limits: { perMinute: number; perDay: number };
  readonly retryKey?: () => Promise<CryptoKey>;

  verify(credential: string, product: string, deadline?: number): Promise<Verification>;
  acknowledge?(credential: string, product: string, deadline: number): Promise<"ok" | "temporary" | "unavailable">;
  revocations(window: Window, cursor: string | null, knownKeys: () => Promise<string[]>): Promise<{ revoked: string[]; next: string | null }>;
}
