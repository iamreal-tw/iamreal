// What the pages of works send, for the tests: a file, as a browser's form
// sends it, and a work all the way into review.
import assert from "node:assert/strict";
import { TERMS_SHA256 } from "../src/terms.ts";
import type { TestStudio } from "./harness.ts";

/** A form with a file, as a browser sends one; with no file chosen for null. */
export async function uploadFile(studio: TestStudio, path: string, file: Uint8Array | null, headers: Record<string, string>, fields: Record<string, string> = {}): Promise<Response> {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  form.set("picture", new File(file === null ? [] : [file as Uint8Array<ArrayBuffer>], file === null ? "" : "face.png", { type: "image/png" }));
  const sent = new Response(form);
  return studio.fetch(path, { method: "POST", headers: { ...headers, "Content-Type": sent.headers.get("Content-Type")! }, body: new Uint8Array(await sent.arrayBuffer()) });
}

/** What the form sends with both boxes checked, apart from its `revision`. */
export const AGREED = { terms: TERMS_SHA256, rights: "yes", agree: "yes" };
export type WorkSettings = Partial<Record<"shade" | "crop", string>>;

/** Uploads `file`, gives it a name and a subject and submits it, with the headers of its designer's pages; its ID. */
export async function workInReview(studio: TestStudio, file: Uint8Array, headers: Record<string, string>, fields: WorkSettings = {}): Promise<string> {
  const added = await uploadFile(studio, "/works", file, headers);
  assert.equal(added.status, 303, await added.text());
  const path = added.headers.get("Location")!;
  const { crop, ...words } = fields;
  if (crop !== undefined) {
    const response = await studio.fetch(path, { method: "POST", headers: { ...headers, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ step: "canvas", appearance: "standard", revision: "1", crop }).toString() });
    assert.equal(response.status, 303);
  }
  for (const [to, body] of [[path, { name: "海棠花玻璃・夜晚", ink: "light", shade: "standard", subject: "plants", ...words }], [`${path}/submit`, { ...AGREED, revision: crop === undefined ? "2" : "3" }]] as const) {
    const res = await studio.fetch(to, { method: "POST", headers: { ...headers, "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body).toString() });
    assert.equal(res.status, 303, await res.text());
  }
  return path.slice("/works/".length);
}
