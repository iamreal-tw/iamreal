import assert from "node:assert/strict";
import { ORIGIN, type TestStudio } from "./harness.ts";

export function registrationCode(home: string): string {
  const code = /我申請成為島民證明設計師，代碼：([A-HJ-NP-Z2-9]{6})/.exec(home)?.[1];
  assert.ok(code, "the designer's page has a Threads code");
  return code;
}

/** The form of the displayed request or account. An unconfirmed name is the empty string. */
function reviewFields(list: string, name: "code" | "email", value: string): Record<string, string> {
  const rows = [...list.matchAll(/<form\b[^>]*\bmethod="post"[^>]*>([\s\S]*?)<\/form>/g)];
  const entry = rows.map(m => Object.fromEntries(
    [...m[1]!.matchAll(/<input type="hidden" name="(\w+)" value="([^"]*)"/g)].map(f => [f[1], f[2]]),
  )).find(row => row[name] === value);
  assert.ok(entry, "the matching row is on the review list");
  return entry;
}

export const registrationFields = (list: string, code: string) => reviewFields(list, "code", code);

export async function confirmRegistration(studio: TestStudio, cookie: string, reviewer: Record<string, string>, origin = ORIGIN): Promise<void> {
  const home = await studio.fetch(`${origin}/`, { headers: { Cookie: cookie } });
  const code = registrationCode(await home.text());
  const list = await studio.fetch(`${origin}/admin/registrations`, { headers: reviewer });
  const fields = registrationFields(await list.text(), code);
  const result = await studio.fetch(`${origin}/admin/registrations/confirm`, {
    method: "POST",
    headers: { ...reviewer, "Content-Type": "application/x-www-form-urlencoded", "Sec-Fetch-Site": "same-origin", Origin: origin },
    body: new URLSearchParams(fields).toString(),
  });
  assert.equal(result.status, 303, await result.text());
}

/** Submit the identity displayed by the review list, including an unconfirmed name. */
export async function disableFields(studio: TestStudio, reviewer: Record<string, string>, email = "alice@example.com") {
  const page = await (await studio.fetch("/admin/designers", { headers: reviewer })).text();
  const fields = reviewFields(page, "email", email);
  assert.ok(fields.designer && fields.threads !== undefined);
  return { email, designer: fields.designer, threads: fields.threads, confirm: "yes" };
}
