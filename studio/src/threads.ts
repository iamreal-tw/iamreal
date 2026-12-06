import { isThreadsUsername } from "../../worker/src/face-list.ts";
import type { AskedByStudio } from "../../worker/src/studio-listing.ts";

export function threadsOf(typed: string | null): string | null {
  const username = (typed ?? "").trim().replace(/^@/, "").toLowerCase();
  return isThreadsUsername(username) ? username : null;
}

export type ThreadsProblem = "threads" | "no_proof" | "threads_taken" | "proof_unavailable";

export async function confirmThreads(env: Env, username: string): Promise<"no_proof" | "proof_unavailable" | null> {
  try {
    const valid = await (env.BACK_END as unknown as AskedByStudio).hasValidThreadsProof(username);
    return valid === true ? null : "no_proof";
  } catch {
    return "proof_unavailable";
  }
}
