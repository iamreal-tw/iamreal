import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { patrolQueue, resolveConcern, runPatrol } from "../src/admin/face-patrol.ts";
import type { PatrolService, Submission } from "../src/admin/patrol-service.ts";
import { faceKey } from "../src/face-list.ts";
import { darkPicture } from "./face-pictures.ts";
import { assertSameBytes } from "./same-bytes.ts";

const time = "2026-12-01T15:59:00Z";
const png = new Uint8Array(await darkPicture());
const sha256 = createHash("sha256").update(png).digest("hex");
const listing = { code: "bear", name: "黑熊", licence: "face-terms", terms: "accepted", version: "1", since: time, sha256 };

function fixture() {
  const works = [{ ...listing }];
  const sent: Submission[] = [];
  const reads = new Set<string>();
  const data = {
    listed: async () => [...works],
    async get(key: string) {
      reads.add(key);
      if (key === faceKey(sha256)) return new Response(png);
      throw new Error("unexpected read");
    },
  };
  const files = new Map<string, string>();
  const file = (key: string) => {
    reads.add(key);
    const text = files.get(key);
    return text === undefined ? null : { etag: createHash("sha256").update(text).digest("hex"), text: async () => text };
  };
  const store = {
    async get(key: string) { return file(key); },
    async put(key: string, text: string, options: { onlyIf: Headers | { etagMatches: string } }) {
      const before = file(key);
      const { onlyIf } = options;
      if (onlyIf instanceof Headers ? before || onlyIf.get("If-None-Match") !== "*" : before?.etag !== onlyIf.etagMatches) return null;
      files.set(key, text);
      return file(key);
    },
  };
  const service: PatrolService = {
    authorized: () => true,
    async inspect(input) {
      sent.push(input);
      return ["image"];
    },
  };
  let clock = Date.parse(time);
  const now = () => new Date(clock);
  const run = () => runPatrol(data, store, now, service);
  return { data, store, files, run, service, now, sent, works, reads, advance(ms: number) { clock += ms; } };
}

test("the service receives exactly the public PNG and work name; a completed version stays done", async () => {
  const f = fixture();
  await f.run();
  await f.run();
  f.advance(60_000);
  await f.run();
  assert.deepEqual(f.sent.map(({ image: _, ...names }) => names), [{ name: "黑熊" }]);
  assertSameBytes(f.sent[0]?.image, png, "exactly the public PNG");
  assert.deepEqual([...f.reads].sort(), ["admin/face-patrol.json", faceKey(sha256)].sort());
  assert.doesNotMatch([...f.files.values()].join(""), /alice|黑熊|山林/);
});

const day = 86_400_000;
const update = { ...listing, name: "月熊", version: "2" };

test("same-second rename and relisting change only the affected private version", async () => {
  const f = fixture();
  f.works.push({ ...listing, code: "deer", name: "水鹿" });
  await f.run();
  f.works[0] = update;
  f.advance(day);
  await f.run();
  f.works[0] = { ...update, version: "4" };
  f.advance(day);
  await f.run();
  assert.deepEqual(f.sent.map(w => w.name), ["黑熊", "水鹿", "月熊", "月熊"]);
});
test("a failed request waits for tomorrow in Taiwan, without losing another work's progress", async () => {
  const f = fixture();
  f.works.push({ ...listing, code: "deer", name: "水鹿" });
  const inspect = f.service.inspect;
  let calls = 0;
  f.service.inspect = async (input, signal) => {
    if (++calls === 1) throw new Error("offline");
    return inspect(input, signal);
  };
  await f.run();
  await f.run();
  assert.deepEqual(f.sent.map(w => w.name), ["水鹿"]);
  f.advance(60_000);
  await f.run();
  assert.deepEqual(f.sent.map(w => w.name), ["水鹿", "黑熊"]);
});

test("a legacy work with no applicable terms goes straight to a human; only flagged parts enter the queue", async () => {
  const f = fixture();
  f.works.push({ ...listing, code: "old", terms: "other" }, { ...listing, code: "sky", name: "晴空" });
  f.service.authorized = (_, terms) => terms === "accepted";
  const inspect = f.service.inspect;
  f.service.inspect = async (input, signal) => {
    await inspect(input, signal);
    return input.name === "晴空" ? [] : ["image", "name"];
  };
  await f.run();
  assert.deepEqual(f.sent.map(w => w.name), ["黑熊", "晴空"]);
  const queue = await patrolQueue(f.data, f.store, f.now);
  assert.deepEqual(queue.map(q => [q.code, q.parts, q.result]), [["bear", ["image", "name"], null], ["old", ["terms"], null]]);
});

test("withdrawal during picture read prevents sending; late replies cannot mark a different version", async () => {
  const f = fixture();
  const get = f.data.get;
  f.data.get = async key => {
    if (key === faceKey(sha256)) f.works.length = 0;
    return get(key);
  };
  await f.run();
  assert.equal(f.sent.length, 0);
  f.data.get = get;
  f.works[0] = listing;
  const inspect = f.service.inspect;
  f.service.inspect = async (input, signal) => {
    f.works[0] = update;
    return inspect(input, signal);
  };
  f.advance(day);
  await f.run();
  assert.deepEqual(await patrolQueue(f.data, f.store, f.now), []);
  assert.doesNotMatch([...f.files.values()].join(""), /image/);
  f.service.inspect = inspect;
  f.advance(day);
  await f.run();
  assert.deepEqual(f.sent.map(w => w.name), ["黑熊", "月熊"]);
  assert.deepEqual((await patrolQueue(f.data, f.store, f.now)).map(q => q.name), ["月熊"]);
});

test("pending and resolved cases are erased at 90 days from creation, with no new case for the same version", async () => {
  const f = fixture();
  f.works.push({ ...listing, code: "deer", name: "水鹿" });
  await f.run();
  const [bear] = await patrolQueue(f.data, f.store, f.now);
  assert.ok(bear);
  f.advance(90 * day - 1);
  const close = () => resolveConcern(f.data, f.store, f.now, bear.code, bear.version, "handled");
  assert.equal(await close(), "saved");
  assert.equal(await close(), "closed");
  assert.deepEqual((await patrolQueue(f.data, f.store, f.now)).map(q => q.result), ["handled", null]);
  await f.run();
  f.advance(1);
  await f.run();
  assert.doesNotMatch([...f.files.values()].join(""), /image|handled|created/);
  assert.deepEqual(await patrolQueue(f.data, f.store, f.now), []);
  assert.equal(await close(), "expired");
  f.advance(day);
  await f.run();
  assert.equal(f.sent.length, 2);
});

test("timeout aborts the request; malformed replies are never stored and retry the following day", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture();
  const inspect = f.service.inspect;
  let started!: () => void;
  const waiting = new Promise<void>(resolve => { started = resolve; });
  let aborted = false;
  f.service.inspect = async (_, signal) => {
    signal.addEventListener("abort", () => { aborted = true; });
    started();
    return new Promise(() => {});
  };
  const run = f.run();
  await waiting;
  t.mock.timers.tick(10_000);
  assert.ok(aborted);
  await run;
  f.advance(day);
  f.service.inspect = async () => JSON.parse('["unexpected text"]');
  await f.run();
  assert.deepEqual(await patrolQueue(f.data, f.store, f.now), []);
  assert.doesNotMatch([...f.files.values()].join(""), /unexpected/);
  f.advance(day);
  f.service.inspect = inspect;
  await f.run();
  assert.equal(f.sent.length, 1);
});

test("replaying an unchanged update does not reopen a decision or extend its life", async () => {
  const f = fixture();
  f.works[0] = update;
  await f.run();
  const [before] = await patrolQueue(f.data, f.store, f.now);
  assert.ok(before);
  assert.equal(await resolveConcern(f.data, f.store, f.now, before.code, before.version, "dismissed"), "saved");
  f.works[0] = update;
  f.advance(day);
  await f.run();
  assert.equal(f.sent.length, 1);
  const [after] = await patrolQueue(f.data, f.store, f.now);
  assert.equal(after?.result, "dismissed");
  assert.equal(after.expires, before.expires);
});

test("a wrong public image is retried without consulting private storage; disabled service never inspects", async () => {
  const f = fixture();
  await runPatrol(f.data, f.store, f.now);
  assert.deepEqual([...f.reads], ["admin/face-patrol.json"]);
  const get = f.data.get;
  f.data.get = async key => key === faceKey(sha256) ? new Response("wrong") : get(key);
  await f.run();
  assert.equal(f.sent.length, 0);
  f.data.get = get;
  f.advance(day);
  await f.run();
  assert.equal(f.sent.length, 1);
  assert.deepEqual([...f.reads].sort(), ["admin/face-patrol.json", faceKey(sha256)].sort());
});

test("a decision on an old version cannot close the replacement; release of a late reply after unlisting has no effect", async () => {
  const f = fixture();
  await f.run();
  const [old] = await patrolQueue(f.data, f.store, f.now);
  assert.ok(old);
  f.works[0] = update;
  const submit = () => resolveConcern(f.data, f.store, f.now, old.code, old.version, "handled");
  assert.equal(await submit(), "changed");
  f.advance(day);
  await f.run();
  assert.equal(await submit(), "changed");
  const [replacement] = await patrolQueue(f.data, f.store, f.now);
  assert.equal(replacement?.name, "月熊");
  assert.equal(replacement.result, null);
  f.works[0] = { ...update, version: "3", name: "山林" };
  f.advance(day);
  const before = [...f.files.values()].join("");
  f.service.inspect = async () => {
    f.works.length = 0;
    return ["name"];
  };
  await f.run();
  assert.deepEqual(await patrolQueue(f.data, f.store, f.now), []);
  assert.doesNotMatch([...f.files.values()].join(""), /"name"/);
  assert.ok(before.includes("image"));
});

test("an interrupted round resumes after the last saved version", async () => {
  const f = fixture();
  f.works.push({ ...listing, code: "deer", name: "水鹿" });
  const put = f.store.put.bind(f.store);
  let writes = 0;
  f.store.put = async (...args) => {
    if (++writes === 2) throw new Error("storage unavailable");
    return put(...args);
  };
  await assert.rejects(f.run(), /storage unavailable/);
  f.advance(day);
  await f.run();
  assert.deepEqual(f.sent.map(w => w.name), ["黑熊", "水鹿", "水鹿"]);
  assert.deepEqual((await patrolQueue(f.data, f.store, f.now)).map(q => q.code), ["bear", "deer"]);
});

test("the last hourly sweep before the deadline erases a case created between ticks", async () => {
  const f = fixture();
  await f.run();
  f.advance(90 * day - 59 * 60_000);
  await runPatrol(f.data, f.store, f.now);
  assert.doesNotMatch([...f.files.values()].join(""), /image|created/);
});

test("repeating a listing while it is still up keeps the original decision, but a relisting needs a new check", async () => {
  const f = fixture();
  await f.run();
  const [first] = await patrolQueue(f.data, f.store, f.now);
  assert.ok(first);
  assert.equal(await resolveConcern(f.data, f.store, f.now, first.code, first.version, "handled"), "saved");
  f.works[0] = listing;
  f.advance(day);
  await f.run();
  assert.equal(f.sent.length, 1);
  assert.equal((await patrolQueue(f.data, f.store, f.now))[0]?.result, "handled");
  f.works[0] = { ...listing, version: "3" };
  f.advance(day);
  await f.run();
  assert.equal(f.sent.length, 2);
});

test("a withdrawal while reading the decision record prevents saving a stale form", async () => {
  const f = fixture();
  await f.run();
  const [first] = await patrolQueue(f.data, f.store, f.now);
  assert.ok(first);
  const get = f.store.get;
  f.store.get = async key => {
    f.works.length = 0;
    return get(key);
  };
  assert.equal(await resolveConcern(f.data, f.store, f.now, first.code, first.version, "handled"), "changed");
  assert.doesNotMatch([...f.files.values()].join(""), /handled/);
});

test("after interruption later in the round, a failed request still waits until the next Taiwan day", async () => {
  const f = fixture();
  f.works.push({ ...listing, code: "deer", name: "水鹿" });
  const inspect = f.service.inspect;
  const attempts: string[] = [];
  f.service.inspect = async (input, signal) => {
    attempts.push(input.name);
    if (attempts.length === 1) throw new Error("offline");
    return inspect(input, signal);
  };
  const put = f.store.put.bind(f.store);
  f.store.put = async (...args) => {
    if (attempts.length === 2) throw new Error("lost write");
    return put(...args);
  };
  await assert.rejects(f.run(), /lost write/);
  f.store.put = put;
  await f.run();
  assert.deepEqual(attempts, ["黑熊", "水鹿", "水鹿"]);
  f.advance(day);
  await f.run();
  assert.deepEqual(attempts, ["黑熊", "水鹿", "水鹿", "黑熊"]);
});

test("a storage conflict rechecks the private version before retrying", async () => {
  const f = fixture();
  const put = f.store.put.bind(f.store);
  let conflict = true;
  f.store.put = async (...args) => {
    if (conflict) {
      conflict = false;
      f.works[0] = update;
      return null;
    }
    return put(...args);
  };
  await f.run();
  assert.equal(f.sent.length, 1);
  assert.doesNotMatch([...f.files.values()].join(""), /bear/);
});

test("a delayed hourly sweep retries after a competing write and leaves only progress", async () => {
  const f = fixture();
  await f.run();
  f.advance(90 * day - 90 * 60_000);
  const put = f.store.put.bind(f.store);
  let conflict = true;
  f.store.put = async (...args) => {
    if (conflict) {
      conflict = false;
      return null;
    }
    return put(...args);
  };
  await runPatrol(f.data, f.store, f.now);
  f.advance(91 * 60_000);
  assert.doesNotMatch([...f.files.values()].join(""), /image|created/);
  assert.equal(conflict, false);
});

test("concurrent decisions on different works both survive, without changing the original deadlines", async () => {
  const f = fixture();
  f.works.push({ ...listing, code: "deer", name: "水鹿" });
  await f.run();
  const cases = await patrolQueue(f.data, f.store, f.now);
  const saved = await Promise.all(cases.map(c => resolveConcern(f.data, f.store, f.now, c.code, c.version, "handled")));
  assert.deepEqual(saved, ["saved", "saved"]);
  assert.deepEqual((await patrolQueue(f.data, f.store, f.now)).map(c => c.result), ["handled", "handled"]);
});

test("closing a different work during a failed request preserves both the decision and tomorrow's retry", async () => {
  const f = fixture();
  await f.run();
  const [bear] = await patrolQueue(f.data, f.store, f.now);
  assert.ok(bear);
  f.works.push({ ...listing, code: "deer", name: "水鹿" });
  f.advance(day);
  const inspect = f.service.inspect;
  f.service.inspect = async () => {
    await resolveConcern(f.data, f.store, f.now, bear.code, bear.version, "handled");
    throw new Error("offline");
  };
  await f.run();
  f.service.inspect = inspect;
  await f.run();
  assert.deepEqual(f.sent.map(w => w.name), ["黑熊"]);
  f.advance(day);
  await f.run();
  assert.deepEqual(f.sent.map(w => w.name), ["黑熊", "水鹿"]);
  assert.deepEqual((await patrolQueue(f.data, f.store, f.now)).map(c => c.result), ["handled", null]);
});

test("a case says when its version went up: the listing, or a later rename of the work", async () => {
  const f = fixture();
  await f.run();
  assert.equal((await patrolQueue(f.data, f.store, f.now))[0]?.since, time);
  const later = "2026-12-03T01:00:00Z";
  f.works[0] = { ...update, since: later };
  f.advance(2 * day);
  await f.run();
  assert.equal((await patrolQueue(f.data, f.store, f.now))[0]?.since, later);
});
