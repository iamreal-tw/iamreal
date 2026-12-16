// The append-only public redaction history (spec/record.md).
import { parseDay } from "./date.ts";
import type { PublishedAccount } from "./declaration-code.ts";
import { Sha256 } from "./sha256-stream.ts";
import { isPlatformId } from "./username-format.ts";

export type RedactionKind = "first" | "refresh" | "switch" | "blocked";
const KINDS: readonly RedactionKind[] = ["first", "refresh", "switch", "blocked"];

/** What `publicationPrefix` reads of a published account: its platform, and whether it is redacted (it has a commitment). */
export type PrefixAccount = Pick<PublishedAccount, "platform"> & { readonly commitment?: string };

/** One line's account and action, as `RedactionLog.accounts` gives them. */
export interface HistoryLine {
  readonly seq: number;
  readonly platform: string;
  readonly action: "redact" | "restore";
  readonly kind?: RedactionKind;
}

function mismatch(): never {
  throw new Error("redactions");
}

/*
 * The state of one account, by seq and platform, packed in a small integer: bit 0, whether its last line redacts
 * it; bits 1 and 2, the kind its first line names; bit 3, whether a later redact line names another kind; the bits
 * above, the platform's number in `#platforms`. A line is packed the same way, bit 0 for a redact line and bits 1
 * and 2 for its kind.
 */
const REDACTED = 1;
const KIND_BITS = 6;
const MIXED_KINDS = 8;
const PLATFORM = 16;

/**
 * The redaction history, read a line at a time. It keeps what each line says of an account and the state of each
 * account, not the lines: a history read from a stream is never held whole (#1728). The SHA-256 of a prefix is
 * computed as it is read, and kept for the whole history, for no line, and for the counts asked for before it is read.
 */
export class RedactionLog {
  readonly #platforms: string[] = [];
  readonly #platformNumbers = new Map<string, number>();
  readonly #states = new Map<number, number | number[]>();
  #seqs = new Float64Array(64);
  #lineStates = new Uint32Array(64);
  #count = 0;
  #bytes = 0;
  #lastDate = "";
  readonly #hash = new Sha256();
  readonly #kept = new Map<number, Sha256 | null>();
  #rest = "";

  /** The history of `content`, lines each ending with LF; with the hash of the first `count` lines kept for each of `hashAt`. */
  constructor(content = "", hashAt: Iterable<number> = []) {
    for (const count of hashAt) this.#kept.set(count, null);
    this.#keep();
    this.#feed(content);
    this.#end();
  }

  /** The history of the text that `chunks` gives in order, read as it comes. */
  static async read(chunks: AsyncIterable<string> | Iterable<string>, hashAt: Iterable<number> = []): Promise<RedactionLog> {
    const log = new RedactionLog("", hashAt);
    for await (const chunk of chunks) log.#feed(chunk);
    log.#end();
    return log;
  }

  #feed(chunk: string): void {
    // A whole history given as one text is read in place: joined to a rest, it would be copied once more.
    const text = this.#rest === "" ? chunk : this.#rest + chunk;
    let at = 0;
    for (let end = text.indexOf("\n"); end !== -1; end = text.indexOf("\n", at)) {
      this.add(text.slice(at, end));
      at = end + 1;
    }
    this.#rest = text.slice(at);
  }

  #end(): void {
    if (this.#rest !== "") mismatch();
  }

  #keep(): void {
    if (this.#kept.has(this.#count)) this.#kept.set(this.#count, this.#hash.copy());
  }

  /** Appends one line, without its LF, checked against every line before it. */
  add(line: string): void {
    let value;
    try {
      value = JSON.parse(line);
    } catch {
      mismatch();
    }
    if (typeof value !== "object" || value === null) mismatch();
    const { date, action, seq, platform, reason, kind } = value;
    if (typeof date !== "string" || parseDay(date) === null || date < this.#lastDate) mismatch();
    if (!Number.isSafeInteger(seq) || seq < 1 || typeof platform !== "string" || !isPlatformId(platform)) mismatch();
    if (action !== "redact" && action !== "restore") mismatch();
    if (reason !== "law" && !(reason === "error" && action === "restore")) mismatch();
    const canonical = { date, action, seq, platform, reason };
    if (action === "redact" && !KINDS.includes(kind)) mismatch();
    if (JSON.stringify(action === "redact" ? { ...canonical, kind } : canonical) !== line) mismatch();
    let number = this.#platformNumbers.get(platform);
    if (number === undefined) {
      number = this.#platforms.push(platform) - 1;
      this.#platformNumbers.set(platform, number);
    }
    const before = this.#state(seq, number);
    const redact = action === "redact";
    if ((before !== undefined && (before & REDACTED) !== 0) !== !redact) mismatch();
    const kindBits = redact ? KINDS.indexOf(kind) << 1 : 0;
    let state = number * PLATFORM | (redact ? REDACTED : 0);
    if (before === undefined) state |= kindBits;
    else state |= before & (KIND_BITS | MIXED_KINDS) | (redact && (before & KIND_BITS) !== kindBits ? MIXED_KINDS : 0);
    this.#setState(seq, number, state);
    if (this.#count === this.#seqs.length) {
      const seqs = new Float64Array(this.#count * 2);
      seqs.set(this.#seqs);
      this.#seqs = seqs;
      const lineStates = new Uint32Array(this.#count * 2);
      lineStates.set(this.#lineStates);
      this.#lineStates = lineStates;
    }
    this.#seqs[this.#count] = seq;
    this.#lineStates[this.#count] = number * PLATFORM | (redact ? REDACTED | kindBits : 0);
    this.#count++;
    this.#bytes += line.length + 1;
    this.#lastDate = date;
    this.#hash.update(line);
    this.#hash.update("\n");
    this.#keep();
  }

  #state(seq: number, platform: number): number | undefined {
    const states = this.#states.get(seq);
    if (states === undefined) return undefined;
    for (const state of typeof states === "number" ? [states] : states) if (Math.floor(state / PLATFORM) === platform) return state;
    return undefined;
  }

  #setState(seq: number, platform: number, state: number): void {
    const states = this.#states.get(seq);
    if (states === undefined || (typeof states === "number" && Math.floor(states / PLATFORM) === platform)) this.#states.set(seq, state);
    else if (typeof states === "number") this.#states.set(seq, [states, state]);
    else {
      const i = states.findIndex(s => Math.floor(s / PLATFORM) === platform);
      if (i === -1) states.push(state);
      else states[i] = state;
    }
  }

  /** The states of the accounts of `seq` that lines name, by platform. */
  #statesOf(seq: number): Map<string, number> {
    const states = this.#states.get(seq);
    const out = new Map<string, number>();
    for (const state of states === undefined ? [] : typeof states === "number" ? [states] : states) out.set(this.#platforms[Math.floor(state / PLATFORM)]!, state);
    return out;
  }

  get count(): number {
    return this.#count;
  }

  /** The number of bytes of the history: lines are ASCII, each with its LF. */
  get bytes(): number {
    return this.#bytes;
  }

  /** The date of the last line, or "" for no line. */
  get lastDate(): string {
    return this.#lastDate;
  }

  /** The account and action of each line, in the order of the lines. */
  *accounts(): Generator<HistoryLine> {
    for (let i = 0; i < this.#count; i++) yield this.#line(i);
  }

  #line(i: number): HistoryLine {
    const state = this.#lineStates[i]!;
    const seq = this.#seqs[i]!;
    const platform = this.#platforms[Math.floor(state / PLATFORM)]!;
    return state & REDACTED ? { seq, platform, action: "redact", kind: KINDS[(state & KIND_BITS) >> 1]! } : { seq, platform, action: "restore" };
  }

  /** The SHA-256 of the first `count` lines, in lowercase hex: for the whole history, or a count asked for when it was read. */
  prefixHash(count: number): string {
    return this.#prefix(count).hex();
  }

  /** The SHA-256 of the first `count` lines (as `prefixHash`) followed by `lines`, each with an LF. */
  hashAfter(count: number, lines: readonly string[]): string {
    const hash = this.#prefix(count).copy();
    for (const line of lines) hash.update(line + "\n");
    return hash.hex();
  }

  #prefix(count: number): Sha256 {
    if (!Number.isSafeInteger(count) || count < 0 || count > this.#count) mismatch();
    if (count === this.#count) return this.#hash;
    if (count === 0) return new Sha256();
    const kept = this.#kept.get(count);
    if (!kept) throw new Error(`the hash of the first ${count} redaction lines was not kept`);
    return kept;
  }

  /** Returns the number of lines after the first `fixed`. */
  checkPublication(records: number, fixed: number, digest: string): number {
    if (this.prefixHash(fixed) !== digest) mismatch();
    let pending = 0;
    for (let index = 0; index < this.#count; index++) {
      if (this.#seqs[index]! <= records) continue;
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
    if (previous === this.#count) return previous;
    const targets = new Map<number, Map<string, boolean>>();
    const mismatches = new Set<string>();
    for await (const [seq, accounts] of records) {
      const referenced = this.#statesOf(seq);
      const slots = new Map<string, boolean>();
      for (const account of accounts) {
        const hidden = "commitment" in account;
        if (hidden) mismatches.add(`${seq}:${account.platform}`);
        if (referenced.has(account.platform)) slots.set(account.platform, hidden);
      }
      if (slots.size) targets.set(seq, slots);
    }
    let longest = previous;
    for (let i = 0; i < this.#count; i++) {
      const { seq, platform, action, kind } = this.#line(i);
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
    for (const seq of this.#states.keys()) if (seq > records) mismatch();
  }

  kinds(seq: number, accounts: readonly PublishedAccount[]): ReadonlyMap<string, RedactionKind> {
    const states = this.#statesOf(seq);
    for (const platform of states.keys()) {
      if (!accounts.some(a => a.platform === platform)) mismatch();
    }
    const result = new Map<string, RedactionKind>();
    for (const account of accounts) {
      const state = states.get(account.platform);
      if (("commitment" in account) !== (state !== undefined && (state & REDACTED) !== 0)) mismatch();
      if (state !== undefined) {
        if (state & MIXED_KINDS) mismatch();
        result.set(account.platform, KINDS[(state & KIND_BITS) >> 1]!);
      }
    }
    return result;
  }
}
