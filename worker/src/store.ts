// ADR for paid faces (#1445). No card or account information crosses this boundary.
export type Purchase = { store: string; tx: string; product: string };
export type Refusal = "purchase_invalid" | "product_mismatch" | "purchase_pending" | "purchase_revoked" | "busy";
export type Verification =
  | { state: "invalid" | "pending" }
  | { state: "revoked" | "active"; purchase: Purchase }
  | { state: "unacknowledged"; purchase: Purchase; deadline: number };
export type Window = { start: number; end: number };
export interface Store {
  readonly name: string;
  verify(credential: string, product: string): Promise<Verification>;
  acknowledge(credential: string, product: string): Promise<"ok" | "temporary" | "invalid">;
  revocations(window: Window, cursor: string | null, knownKeys: () => Promise<string[]>): Promise<{ revoked: string[]; next: string | null }>;
}
