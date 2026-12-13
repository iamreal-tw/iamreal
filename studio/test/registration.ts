import assert from "node:assert/strict";
import { ORIGIN, type TestStudio } from "./harness.ts";

export function registrationCode(home: string): string {
  const code = /我申請成為島民證明設計師，代碼：([A-HJ-NP-Z2-9]{6})/.exec(home)?.[1];
  assert.ok(code, "the designer's page has a Threads code");
  return code;
}

export function registrationFields(list: string, code: string): Record<string, string> {
  const entry = [...list.matchAll(/<form method="post">([\s\S]*?)<\/form>/g)]
    .map((match) => Object.fromEntries([...match[1]!.matchAll(/name="(designer|threads|code|requested)" value="([^"]*)"/g)].map((field) => [field[1], field[2]])))
    .find((fields) => fields.code === code);
  assert.ok(entry, "the reviewer sees the request for the designer's code");
  return entry;
}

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
  const forms = [...page.matchAll(/<form method="post" action="\/admin\/designers\/disable">([\s\S]*?)<\/form>/g)];
  const fields = forms.map(m => Object.fromEntries([...m[1]!.matchAll(/name="(email|designer|threads)" value="([^"]*)"/g)].map(f => [f[1], f[2]])))
    .find(row => row.email === email);
  assert.ok(fields, "the designer is on the list");
  return { email, designer: String(fields.designer), threads: String(fields.threads), confirm: "yes" };
}
