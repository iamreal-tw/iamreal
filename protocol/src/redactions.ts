// The append-only public redaction history (spec/record.md).
import { sha256Hex } from "./bytes.ts";
import { parseDay } from "./date.ts";
import type { PublishedAccount } from "./declaration-code.ts";
import { isPlatformId } from "./username-format.ts";

export type RedactionKind = "first" | "refresh" | "switch" | "blocked";
type Action = "redact" | "restore";
interface History {
  action: Action;
  kinds: RedactionKind[];
}

function mismatch(): never {
  throw new Error("redactions");
}

export class RedactionLog {
  private readonly entries = new Map<number, Map<string, History>>();
  private readonly lines: string[];
  private readonly references: number[] = [];

  constructor(content: string) {
    this.lines = content.split("\n");
    if (this.lines.pop() !== "") mismatch();
    let previousDate = "";
    for (const line of this.lines) {
      let value;
      try {
        value = JSON.parse(line);
      } catch {
        mismatch();
      }
      if (typeof value !== "object" || value === null) mismatch();
      const { date, action, seq, platform, reason, kind } = value;
      if (typeof date !== "string" || parseDay(date) === null || date < previousDate) mismatch();
      if (!Number.isSafeInteger(seq) || seq < 1 || typeof platform !== "string" || !isPlatformId(platform)) mismatch();
      if (action !== "redact" && action !== "restore") mismatch();
      if (reason !== "law" && !(reason === "error" && action === "restore")) mismatch();
      const canonical = { date, action, seq, platform, reason };
      if (action === "redact" && !["first", "refresh", "switch", "blocked"].includes(kind)) mismatch();
      if (JSON.stringify(action === "redact" ? { ...canonical, kind } : canonical) !== line) mismatch();
      let platforms = this.entries.get(seq);
      if (!platforms) this.entries.set(seq, platforms = new Map());
      const before = platforms.get(platform);
      if ((before?.action === "redact") !== (action === "restore")) mismatch();
      const kinds = before?.kinds ?? [];
      if (action === "redact") kinds.push(kind);
      platforms.set(platform, { action, kinds });
      this.references.push(seq);
      previousDate = date;
    }
  }

  get count(): number {
    return this.lines.length;
  }

  async prefixHash(count: number): Promise<string> {
    if (!Number.isSafeInteger(count) || count < 0 || count > this.count) mismatch();
    const prefix = count ? this.lines.slice(0, count).join("\n") + "\n" : "";
    return sha256Hex(new TextEncoder().encode(prefix));
  }

  async checkPublication(records: number, fixed: number, digest: string): Promise<number> {
    if (await this.prefixHash(fixed) !== digest) mismatch();
    let pending = 0;
    for (const [index, seq] of this.references.entries()) {
      if (seq <= records) continue;
      if (index < fixed) mismatch();
      pending++;
    }
    return pending;
  }

  checkCount(records: number): void {
    for (const seq of this.entries.keys()) if (seq > records) mismatch();
  }

  kinds(seq: number, accounts: readonly PublishedAccount[]): ReadonlyMap<string, RedactionKind> {
    const entries = this.entries.get(seq);
    for (const platform of entries?.keys() ?? []) {
      if (!accounts.some(a => a.platform === platform)) mismatch();
    }
    const result = new Map<string, RedactionKind>();
    for (const account of accounts) {
      const history = entries?.get(account.platform);
      if (("commitment" in account) !== (history?.action === "redact")) mismatch();
      if (history) {
        const kind = history.kinds[0]!;
        if (!history.kinds.every(previous => previous === kind)) mismatch();
        result.set(account.platform, kind);
      }
    }
    return result;
  }
}
