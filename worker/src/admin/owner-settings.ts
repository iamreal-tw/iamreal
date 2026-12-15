import { readShortIdInUrl } from "iamreal-protocol/scoped-id.ts";
import { applyOwnerReply } from "../owner-replies.ts";
import { SITE_HOSTS } from "../site-hosts.ts";

export const DISPLAY_STOPS_PATH = "/admin/display-stops";

const replyFields = new Set(["reply_id", "reply_username", "reply_text", "reply_time", "verified_reply"]);

function hasFields(form: URLSearchParams, allowed: ReadonlySet<string>): boolean {
  return [...form.keys()].every((name) => allowed.has(name) && form.getAll(name).length === 1);
}

/** A proof link from either of our sites, or the short ID on its own. This reads text only. */
export function proofId(text: string): string | null {
  if (text.length > 256 || /[\s\\]/.test(text)) return null;
  const direct = readShortIdInUrl(text);
  if (direct !== null) return direct;
  if (!/^https:\/\/[^/]/i.test(text)) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "" ||
        !Object.values(SITE_HOSTS).includes(url.hostname)) return null;
    const path = /^\/p\/([^/]+)\/?$/.exec(url.pathname);
    return path === null ? null : readShortIdInUrl(path[1]!);
  } catch {
    return null;
  }
}

/** The existing entry point for a verified reply, without an operator form. */
export function changeFromReply(env: Env, form: URLSearchParams) {
  if (form.get("verified_reply") !== "yes" || !hasFields(form, replyFields)) return "invalid";
  return applyOwnerReply(env, form.get("reply_username") ?? "", form.get("reply_text") ?? "", form.get("reply_id") ?? "", form.get("reply_time") ?? "");
}
