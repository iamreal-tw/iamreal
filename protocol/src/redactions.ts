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

/** What `publicationPrefix` reads of a published account: its platform, and whether it is redacted (it has a commitment). */
export type PrefixAccount = Pick<PublishedAccount, "platform"> & { readonly commitment?: string };

function mismatch(): never {
  throw new Error("redactions");
}

export class RedactionLog {
  private readonly entries = new Map<number, Map<string, History>>();
  private readonly lines: string[];
  private readonly references: { seq: number; platform: string; action: Action; kind?: RedactionKind }[] = [];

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
      this.references.push({ seq, platform, action, kind });
      previousDate = date;
    }
  }

  get count(): number {
    return this.lines.length;
  }

  /** The account each line names, in the order of the lines. */
  get accounts(): readonly { readonly seq: number; readonly platform: string }[] {
    return this.references;
  }

  async prefixHash(count: number): Promise<string> {
    if (!Number.isSafeInteger(count) || count < 0 || count > this.count) mismatch();
    const prefix = count ? this.lines.slice(0, count).join("\n") + "\n" : "";
    return sha256Hex(new TextEncoder().encode(prefix));
  }

  async checkPublication(records: number, fixed: number, digest: string): Promise<number> {
    if (await this.prefixHash(fixed) !== digest) mismatch();
    let pending = 0;
    for (const [index, { seq }] of this.references.entries()) {
      if (seq <= records) continue;
      if (index < fixed) mismatch();
      pending++;
    }
    return pending;
  }

  /**
   * Choose the longest eligible prefix, checking the final spelling for every published account.
   * A record may leave out every account that is neither redacted nor named by a line: none of those can change the answer.
   */
  async publicationPrefix(records: AsyncIterable<readonly [number, readonly PrefixAccount[]]> | Iterable<readonly [number, readonly PrefixAccount[]]>, previous: number, matchesKind: (seq: number, platform: string, kind: RedactionKind) => boolean): Promise<number> {
    if (previous === this.count) return previous;
    const targets = new Map<number, Map<string, boolean>>();
    const mismatches = new Set<string>();
    for await (const [seq, accounts] of records) {
      const referenced = this.entries.get(seq);
      const slots = new Map<string, boolean>();
      for (const account of accounts) {
        const hidden = "commitment" in account;
        if (hidden) mismatches.add(`${seq}:${account.platform}`);
        if (referenced?.has(account.platform)) slots.set(account.platform, hidden);
      }
      if (slots.size) targets.set(seq, slots);
    }
    let longest = previous;
    for (const [i, { seq, platform, action, kind }] of this.references.entries()) {
      const hidden = targets.get(seq)?.get(platform);
      if (hidden === undefined) break;
      if (i >= previous && kind !== undefined && !matchesKind(seq, platform, kind)) break;
      const target = `${seq}:${platform}`;
      if (hidden === (action === "redact")) mismatches.delete(target);
      else mismatches.add(target);
      if (mismatches.size === 0 && i + 1 > longest) longest = i + 1;
    }
    return longest;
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
