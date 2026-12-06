import { now } from "#target";
import { byBytes } from "iamreal-protocol/bytes.ts";
import { parseDay } from "iamreal-protocol/date.ts";
import { readShortIdInUrl } from "iamreal-protocol/scoped-id.ts";
import { displayStopsOf, type OwnerReply } from "./display-stops.ts";
import { isThreadsUsername } from "./face-list.ts";
import { proofLogOf } from "./proof-log.ts";
import { proofLogSettingsOf } from "./settings.ts";

const DENY = "不同意任何島民證明";
const PROOF_LINK = /^https:\/\/([a-z.]+)\/p\/([A-Za-z0-9]+)\/?$/;
const CLEAR = "取消設定";

export function readOwnerReply(username: string, text: string, id: string, time: string): OwnerReply | null {
  const account = username.trim().replace(/^@/, "").toLowerCase();
  if (!isThreadsUsername(account) || !/^\d{1,32}$/.test(id) || text.length === 0 || text.length > 500 ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:?\d{2})$/.test(time)) return null;
  const at = Date.parse(time);
  if (parseDay(time.slice(0, 10)) === null || !Number.isFinite(at) || at > now().getTime()) return null;
  return { username: account, text, id, time: new Date(at).toISOString() };
}

/** Threads sends decimal IDs as strings, possibly larger than a JavaScript Number. */
export function compareReplyIds(a: string, b: string): number {
  const first = BigInt(a);
  const second = BigInt(b);
  return first < second ? -1 : first > second ? 1 : byBytes(a, b);
}

export async function ownerCard(env: Env, username: string, shortId: string): Promise<string | null> {
  const { cards } = await proofLogOf(env).pageCards(shortId);
  const matches = cards.filter((card) => card.history.some((row) => row.platform === "threads" && row.after === username));
  return matches.length === 1 ? matches[0]!.scopedId : null;
}

/** Call with replies to the official post, in time order, using the author's account from Threads. */
export async function applyOwnerReply(env: Env, account: string, text: string, id: string, time: string) {
  const reply = readOwnerReply(account, text, id, time);
  if (reply === null) return "invalid";
  const store = displayStopsOf(env);
  const words = text.trim();
  if (words === CLEAR) return store.change({ action: "apply_reply", choice: "clear", reply });
  if (words === DENY) return store.change({ action: "apply_reply", choice: "set", reply, only: null });
  const link = PROOF_LINK.exec(words);
  if (link === null || link[1] !== proofLogSettingsOf(env).siteHost) return "invalid";
  const number = readShortIdInUrl(link[2]!);
  if (number === null) return "invalid";
  const only = await ownerCard(env, reply.username, number);
  if (only === null) return "missing";
  return store.change({ action: "apply_reply", choice: "set", reply, only });
}
