import assert from "node:assert/strict";
import { ADMIN } from "./access.ts";
import type { TestWorker } from "./harness.ts";

/** Submit a maintainer's redaction or restoration, using the confirmation from the preview. */
export function redactionForms(worker: TestWorker, jwt: string, scoped_id: string, username: string) {
  const origin = "https://" + ADMIN.host;
  const post = async (step: string, extra: Record<string, string> = {}) => {
    const response = await worker.fetch(origin + "/admin/redactions/" + step, {
      method: "POST", headers: { Origin: origin, "Cf-Access-Jwt-Assertion": jwt, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ scoped_id, username, reason: "law", ...extra }).toString(),
    });
    const body = await response.text();
    assert.equal(response.status, 200, body);
    return body;
  };
  const redact = async () => {
    const preview = await post("preview");
    const match = /name="confirmation" value="([a-f0-9]{64})"/.exec(preview);
    assert.ok(match);
    await post("confirm", { confirmation: match[1]! });
    return preview;
  };
  const restore = (openings: { seq: number; history: number; salt: string }[]) =>
    post("restore", { reason: "error", openings: JSON.stringify(openings) });
  return { redact, restore };
}
