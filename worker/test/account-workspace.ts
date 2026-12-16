import type { Review } from "../src/admin/account-lookup.ts";
import type { TestWorker } from "./harness.ts";

export const displayFields = (only: string, username = "@Alice"): Record<string, string> =>
  only ? { username, choice: "only", only } : { username, choice: "none" };

/** Submit through the maintainer interface, using exactly the version returned by preview. */
export function workspace(worker: TestWorker, origin: string, headers: Record<string, string>) {
  const post = (fields: Record<string, string>) => worker.fetch(origin + "/admin/accounts/data", {
    method: "POST", headers, body: new URLSearchParams(fields),
  });
  const preview = (fields: Record<string, string>) => post({ phase: "preview", ...fields });
  const confirm = (fields: Record<string, string>, version: string) =>
    post({ ...fields, phase: "apply", version, verified_reply: "yes" });
  const change = async (fields: Record<string, string>) => {
    const check = await preview(fields);
    if (!check.ok) return check;
    return confirm(fields, (await check.json() as Review).version);
  };
  return { post, preview, confirm, change };
}

/** The fields of 公文處置's form to stop display, as a maintainer types them; `proof` is a link or a short ID. */
export const documentFields = (proof: string, more: Record<string, string> = {}): Record<string, string> =>
  ({ proof, username: "alice", authority: "測試機關", reference: "測字第001號", ...more });

/** 公文處置's forms (src/admin/display-stops.ts, display-stops-page.tsx): a preview, and its confirmation with the version it showed and the box ticked. */
export function officialStops(worker: TestWorker, origin: string, headers: Record<string, string>) {
  const post = (action: "stop" | "resume", fields: Record<string, string>) => worker.fetch(`${origin}/admin/display-stops/${action}`, {
    method: "POST", redirect: "manual", headers, body: new URLSearchParams(fields),
  });
  const versionOf = (page: string): string => /name="version" value="([a-f0-9]{64})"/.exec(page)?.[1] ?? "";
  /** The hidden fields of a preview's confirmation, as the browser sends them. */
  const confirmationOf = (page: string): Record<string, string> =>
    Object.fromEntries([...page.matchAll(/<input type="hidden" name="([a-z_]+)" value="([^"]*)"/g)].map(m => [m[1]!, m[2]!.replaceAll("&amp;", "&")]));
  const preview = (action: "stop" | "resume", fields: Record<string, string>) => post(action, fields);
  /** Previews, then confirms what the preview showed. */
  const make = async (action: "stop" | "resume", fields: Record<string, string>): Promise<Response> => {
    const shown = await preview(action, fields);
    if (shown.status !== 200) return shown;
    return post(action, { ...confirmationOf(await shown.text()), checked: "yes" });
  };
  /** The stop IDs of the list in effect, in its order. */
  const stopIds = async (): Promise<string[]> => {
    const page = await (await worker.fetch(`${origin}/admin/display-stops`, { headers })).text();
    return [...page.matchAll(/name="stop_id" value="([^"]+)"/g)].map(m => m[1]!);
  };
  return { post, preview, make, versionOf, confirmationOf, stopIds, stop: (fields: Record<string, string>) => make("stop", fields), resume: async (stopId?: string) => make("resume", { stop_id: stopId ?? (await stopIds())[0] ?? "" }) };
}
