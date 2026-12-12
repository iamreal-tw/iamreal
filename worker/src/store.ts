// ADR for paid faces (#1445). No card or account information crosses this boundary.
import { apple } from "./apple.ts";
import { googlePlay } from "./google-play.ts";

export const stores = new Map<string, (env: Env) => Store | null | Promise<Store | null>>([["google", googlePlay], ["apple", apple]]);

export type Purchase = { store: string; tx: string; product: string };
export type Refusal = "purchase_invalid" | "product_mismatch" | "purchase_pending" | "purchase_revoked" | "busy";
export type Verification =
  | { state: "invalid" | "pending" | "busy" | "product_mismatch" }
  | { state: "revoked" | "active"; purchase: Purchase }
  | { state: "unacknowledged"; purchase: Purchase; deadline: number };
export type Window = { start: number; end: number };
export interface Store {
  readonly name: string;
  // Play charges on entry. Apple admits a lookup only after local validation.
  readonly limits: { perMinute: number; perDay: number } | "atLookup";
  readonly retryKey?: () => Promise<CryptoKey>;

  verify(credential: string, product: string, deadline?: number): Promise<Verification>;
  acknowledge?(credential: string, product: string, deadline: number): Promise<"ok" | "temporary" | "unavailable">;
  paused?(): Promise<boolean>;
  revoked?(purchase: Purchase, timeout?: number): Promise<boolean>;
  revocations?(window: Window, cursor: string | null): Promise<{ revoked: string[]; next: string | null }>;
}
