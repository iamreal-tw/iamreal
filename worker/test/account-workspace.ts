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
