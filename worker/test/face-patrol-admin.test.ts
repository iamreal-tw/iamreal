import assert from "node:assert/strict";
import { test } from "node:test";
import { FACES_KEY } from "../src/face-list.ts";
import { runPatrol } from "../src/admin/face-patrol.ts";
import { taiwanTimeWithZone } from "../src/admin/time.ts";
import { ADMIN, accessJwt, certsOf, maintainerClaims, serviceTokenClaims, signingKey } from "./access.ts";
import { block } from "./copy.ts";
import { darkPicture } from "./face-pictures.ts";
import { startWorker } from "./harness.ts";
import { START } from "./records.ts";
import { assertSameBytes } from "./same-bytes.ts";

const origin = `https://${ADMIN.host}`;
const path = "/admin/patrol";

test("a failed check cannot stop publication; a maintainer can inspect and resolve the current public version only", async t => {
  const worker = await startWorker();
  t.after(() => worker.close());
  const key = await signingKey("patrol-test-key");
  await worker.setAccessCerts(certsOf(key));
  await worker.setClock(START);
  const jwt = await accessJwt(key, maintainerClaims(START));
  const ai = await accessJwt(key, serviceTokenClaims(START));
  const admin = (url: string, body?: string, token = jwt) => worker.fetch(origin + url, {
    redirect: "manual",
    headers: { "Cf-Access-Jwt-Assertion": token, Origin: origin, "Content-Type": "application/x-www-form-urlencoded" },
    ...(body !== undefined && { method: "POST", body }),
  });
  assert.equal((await admin(path, undefined, ai)).status, 403);
  assert.equal((await worker.fetch(path)).status, 404);
  const copy = block("admin.md", "作品巡查");
  assert.ok((await (await admin(path)).text()).includes(copy[2]!));
  const picture = await darkPicture();
  await worker.faces.setCategory("animals", "動物", 1, []);
  const list = (code: string, bytes = picture) => worker.faces.list({
    code, name: "黑熊 <山林>", credit: "@alice", creditUrl: "", ink: "light", shade: "standard",
    licence: "repository", designer: "official", series: null,
  }, ["animals"], bytes);
  assert.ok((await list("bear")).listed);

  // Feed the real published files to the job with a fake service, then give
  // the local Worker's admin the private file written by that job.
  let files = await worker.files();
  const data = { async get(key: string) {
    const file = files.find(f => f.key === key);
    return file ? new Response(new Uint8Array(file.bytes)) : null;
  } };
  const store = {
    async get(key: string) {
      const file = (await worker.connectionLog()).find(f => f.key === key);
      return file ? { etag: file.etag, text: async () => file.text } : null;
    },
    async put(key: string, text: string) { await worker.putInConnectionLogBucket(key, text); },
  };
  await runPatrol(data, store, () => START, { authorized: () => true, inspect: async () => { throw new Error("offline"); } });
  assert.ok((await list("deer", await darkPicture())).listed);
  files = await worker.files();
  const next = new Date(START.getTime() + 86_400_000);
  await worker.setClock(next);
  await runPatrol(data, store, () => next, { authorized: () => true, inspect: async () => ["image", "name"] });
  const checkPending = async (n: number, token = jwt) => {
    const response = await admin("/admin/", undefined, token);
    assert.equal(response.status, 200);
    const overview = await response.text();
    const tasks = block("admin.md", "總覽與待辦數");
    assert.ok(overview.includes(`${tasks[5]}</span> <strong>${tasks[11]!.replace("{N}", String(n))}</strong>`));
    assert.match(overview, new RegExp(`href="/admin/patrol"[^>]*>[^<]*<span[^>]*>[^<]*</span> <span[^>]*>${n}</span>`));
  };
  await checkPending(2);
  const page = await (await admin(path)).text();
  assert.ok(page.includes('href="/admin/faces#face-bear"'));
  assert.match(page, /黑熊 &lt;山林&gt;/);
  for (const i of [0, 1, 4, 5, 6, 9, 10, 11, 13, 14]) assert.ok(page.includes(copy[i]!), copy[i]);
  const deadline = new Date(next.getTime() + 90 * 86_400_000);
  const retention = `${copy[12]}　${taiwanTimeWithZone(deadline.toISOString())}`;
  assert.ok(page.includes(retention), retention);
  assert.doesNotMatch(page, /@alice/);
  const version = /name="version" value="([^"]+)"/.exec(page)![1]!;
  const body = `code=bear&version=${version}&result=dismissed`;
  const url = `${path}/image?code=bear&version=${version}`;
  assertSameBytes(await (await admin(url)).arrayBuffer(), picture);
  assert.equal((await admin(path, body, ai)).status, 403);
  await worker.setClock(new Date(next.getTime() + 86_400_000));
  const saved = await admin(path, body);
  assert.equal(saved.status, 303, await saved.text());
  assert.equal(saved.headers.get("location"), path + "#bear");
  const stale = await admin(path, body);
  assert.equal(stale.status, 409);
  const notice = await stale.text();
  assert.ok(notice.includes(copy[15]!) && notice.includes(copy[16]!));
  await checkPending(1);
  const resolved = await (await admin(path)).text();
  assert.ok(resolved.includes(copy[3]!));
  assert.ok(resolved.slice(resolved.indexOf('id="bear"')).includes(retention), retention);
  assert.deepEqual((await worker.files()).find(f => f.key === FACES_KEY), files.find(f => f.key === FACES_KEY));
  assert.equal(await worker.faces.ban("bear"), "done");
  assert.equal((await admin(url)).status, 404);
  assert.doesNotMatch(await (await admin(path)).text(), /id="bear"/);

  // Even with the provider turned off, the deployed hourly entry must clean
  // both pending and resolved cases without a visit to the admin.
  await worker.setClock(deadline);
  await checkPending(0, await accessJwt(key, maintainerClaims(deadline)));
  await worker.runSchedule();
  const progress = (await worker.connectionLog()).find(f => f.key === "admin/face-patrol.json");
  assert.ok(progress);
  assert.doesNotMatch(progress.text, /dismissed|image|created/);
});
